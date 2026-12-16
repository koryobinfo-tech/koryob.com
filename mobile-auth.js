// Persistent opaque sessions for the native BURGER customer app.
// Existing web-admin and web-customer cookie sessions remain unchanged.
const crypto = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const telegramLink = require('./customer-telegram-link');

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const normalizePhone = value => String(value ?? '').trim().replace(/[\s()-]/g, '');
const cleanText = (value, max) => typeof value === 'string' && value.length <= max && !/[<>\x00-\x1f]/.test(value) ? value.trim() : '';
const publicCustomer = customer => ({
  id: customer.id, name: customer.name, phone: customer.phone,
  address: customer.address || ''
});

async function initializeMobileAuthSchema(db, pool) {
  const sql = `CREATE TABLE IF NOT EXISTS mobile_customer_sessions (
    token_hash TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`;
  if (pool) { await pool.query(sql); if (process.env.VERIFY_GATEWAY_MODE === 'central') await telegramLink.initialize(pool); }
  else db.exec(sql);
}

function createMobileAuth(context) {
  const getPool = context.pool;
  async function query(sqlPg, argsPg, sqlSqlite, argsSqlite = argsPg) {
    const pool = getPool();
    if (pool) return pool.query(sqlPg, argsPg);
    return context.db.prepare(sqlSqlite).all(...argsSqlite);
  }
  async function findByToken(raw) {
    if (typeof raw !== 'string' || !/^[a-f0-9]{64}$/.test(raw)) return null;
    const hash = sha256(raw);
    const rows = await query(
      'SELECT customer_id, expires_at FROM mobile_customer_sessions WHERE token_hash = $1',
      [hash], 'SELECT customer_id, expires_at FROM mobile_customer_sessions WHERE token_hash = ?', [hash]
    );
    const session = Array.isArray(rows) ? rows[0] : rows.rows[0];
    if (!session) return null;
    if (!Number.isFinite(Date.parse(session.expires_at)) || Date.parse(session.expires_at) <= Date.now()) return null;
    return context.customers.find(c => String(c.id) === String(session.customer_id)) || null;
  }
  async function newToken(customerId, expectedPassword) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiry = new Date(Date.now() + SESSION_MS).toISOString();
    const tokenHash = sha256(token);
    const pool = getPool();
    if (pool) {
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const current=(await client.query('SELECT password FROM customers WHERE id=$1 FOR UPDATE',[String(customerId)])).rows[0];
        if(!current||current.password!==expectedPassword){await client.query('ROLLBACK');return null;}
        await client.query('INSERT INTO mobile_customer_sessions(token_hash, customer_id, expires_at) VALUES($1,$2,$3)', [tokenHash, String(customerId), expiry]);
        await client.query('COMMIT');
      } catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;} finally{client.release();}
    } else {
      context.db.prepare('INSERT INTO mobile_customer_sessions(token_hash, customer_id, expires_at) VALUES(?,?,?)')
        .run(tokenHash, String(customerId), expiry);
    }
    return { token, expiresAt: expiry };
  }
  const auth = async (req, res, next) => {
    try {
      const token = (req.get('Authorization') || '').replace(/^Bearer /, '');
      const customer = await findByToken(token);
      if (!customer) return res.status(401).json({ message: 'Муҳлати воридшавӣ гузашт. Аз нав ворид шавед.' });
      req.mobileCustomer = customer;
      req.mobileToken = token;
      next();
    } catch (error) { next(error); }
  };
  function registerRoutes(app) {
    const limiter = rateLimit({
      limit: 8, windowMs: 60 * 1000, standardHeaders: true, legacyHeaders: false,
      message: { message: 'Кӯшишҳо зиёданд. Пас аз як дақиқа кӯшиш кунед.' }
    });
    app.use('/api/mobile', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
    telegramLink.register(app,{context,auth,limiter});
    app.post('/api/mobile/auth/register', limiter, async (req, res, next) => {
      try {
        const body = req.body || {};
        const name = cleanText(body.name, 80);
        const phone = normalizePhone(body.phone);
        const address = cleanText(body.address, 300);
        const password = typeof body.password === 'string' ? body.password : '';
        if (name.length < 2 || address.length < 5 || !/^\+?[0-9]{9,15}$/.test(phone) ||
            password.length < 12 || password.length > 128)
          return res.status(400).json({ message: 'Ном, рақам, суроға ва пароли на кам аз 12 аломатро дуруст ворид кунед.' });
        if (context.customers.some(c => normalizePhone(c.phone) === phone))
          return res.status(409).json({ message: 'Ин рақам аллакай сабт шудааст. Ворид шавед.' });
        const customer = { id: crypto.randomUUID(), name, phone, address, password: context.hashPassword(password), registeredAt: new Date().toISOString() };
        context.customers.push(customer);
        try { await context.saveCustomers(customer); }
        catch (err) {
          context.customers.splice(context.customers.indexOf(customer), 1);
          throw err;
        }
        const auth = await newToken(customer.id,customer.password);
        if(!auth)return res.status(401).json({message:'Аз нав ворид шавед.'});
        res.status(201).json({ customer: publicCustomer(customer), ...auth });
      } catch (error) { next(error); }
    });
    app.post('/api/mobile/auth/login', limiter, async (req, res, next) => {
      try {
        const phone = normalizePhone(req.body?.phone);
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        if (!/^\+?[0-9]{9,15}$/.test(phone) || password.length > 128) 
          return res.status(401).json({ message: 'Рақам ё парол нодуруст аст.' });
        const customer = context.customers.find(c => normalizePhone(c.phone) === phone);
        const persisted=customer&&getPool()?(await getPool().query('SELECT phone,password FROM customers WHERE id=$1',[String(customer.id)])).rows[0]:customer;
        if (!customer || !persisted || normalizePhone(persisted.phone)!==phone || !context.passwordMatches(password, persisted.password))
          return res.status(401).json({ message: 'Рақам ё парол нодуруст аст.' });
        const auth = await newToken(customer.id,persisted.password);
        if(!auth)return res.status(401).json({message:'Аз нав ворид шавед.'});
        res.json({ customer: publicCustomer(customer), ...auth });
      } catch (error) { next(error); }
    });
    app.get('/api/mobile/auth/me', auth, (req, res) => res.json({ customer: publicCustomer(req.mobileCustomer) }));
    // Profile changes are authenticated and persisted to the same customers table
    // as the web customer interface. New orders use these values by default.
    app.patch('/api/mobile/auth/profile', auth, limiter, async(req,res,next)=>{
      try{
        const body=req.body||{};
        const name=cleanText(body.name,80);
        const phone=normalizePhone(body.phone);
        const address=cleanText(body.address,300);
        if(name.length<2||!/^\+?[0-9]{9,15}$/.test(phone)||address.length<5)
          return res.status(400).json({message:'Ном, телефон ва суроғаи дурустро ворид кунед.'});
        if(context.customers.some(c=>c.id!==req.mobileCustomer.id&&normalizePhone(c.phone)===phone))
          return res.status(409).json({message:'Ин рақами телефон аллакай ба ҳисоби дигар тааллуқ дорад.'});
        const customer=req.mobileCustomer;
        const before={name:customer.name,phone:customer.phone,address:customer.address,updatedAt:customer.updatedAt};
        Object.assign(customer,{name,phone,address,updatedAt:new Date().toISOString()});
        try{await context.saveCustomers(customer);}
        catch(e){Object.assign(customer,before);throw e;}
        res.json({customer:publicCustomer(customer)});
      }catch(e){next(e);}
    });
    app.post('/api/mobile/auth/logout', auth, async (req, res, next) => {
      try {
        const hash = sha256(req.mobileToken);
        if (getPool()) await getPool().query('DELETE FROM mobile_customer_sessions WHERE token_hash = $1', [hash]);
        else context.db.prepare('DELETE FROM mobile_customer_sessions WHERE token_hash = ?').run(hash);
        res.json({ success: true });
      } catch (error) { next(error); }
    });
    app.get('/api/mobile/orders', auth, async (req, res) => {
      res.set('Cache-Control','private, no-store');
      if (req.query.limit !== undefined) {
        const limit=Number(req.query.limit), offset=Number(req.query.offset??0);
        if(!Number.isInteger(limit)||limit<1||limit>50||!Number.isSafeInteger(offset)||offset<0)
          return res.status(400).json({message:'Саҳифаи фармоишҳо нодуруст аст.'});
        const columns='SELECT id,order_number,total_price,status,created_at,payment_method,received,review FROM orders ';
        const params=[String(req.mobileCustomer.id),limit+1,offset];
        const result=await query(columns+'WHERE customer_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3',params,
          columns+'WHERE customer_id=? ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?',params);
        const rows=Array.isArray(result)?result:result.rows;
        return res.json({orders:rows.slice(0,limit).map(order=>({
          id:order.id,orderNumber:Number(order.order_number),totalPrice:Number(order.total_price),currency:'TJS',
          status:order.status,createdAt:order.created_at,paymentMethod:order.payment_method,
          received:Boolean(order.received),review:typeof order.review==='string'?JSON.parse(order.review):order.review
        })),nextOffset:rows.length>limit?offset+limit:null});
      }
      const list = context.orders.filter(o => String(o.customerId) === String(req.mobileCustomer.id))
        .sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .slice(0, 100).map(o => ({
          id: o.id, orderNumber: o.orderNumber, totalPrice: o.totalPrice,
          currency: o.currency || 'TJS', status: o.status,
          createdAt: o.createdAt, paymentMethod: o.paymentMethod,
          received: Boolean(o.received), review: o.review || null
        }));
      res.json({ orders: list });
    });
    app.use('/api/mobile', (error, req, res, next) => {
      console.error('Mobile auth error:', error.message);
      res.status(503).json({ message: 'Сервер муваққатан дастнорас аст. Баъдтар кӯшиш кунед.' });
    });
  }
  return { registerRoutes, findByToken, requireCustomer: auth };
}
module.exports = { createMobileAuth, initializeMobileAuthSchema };
