// BURGER Courier: separate Android accounts, job assignments and delivery status.
// Authenticated routes share existing orders but never grant web admin access.
const crypto=require('node:crypto');
const {rateLimit}=require('express-rate-limit');

const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
const SESSION_MS=30*86400000;
const MAX_LOCATION_AGE=2*60000; // Do not expose stale courier positions as live.
const goodId=value=>/^[a-f0-9-]{36}$/i.test(String(value||''));
const cleanPhone=value=>String(value||'').trim().replace(/[\s()-]/g,'').replace(/^00/,'+');
const safePerson=value=>typeof value==='string'&&value.trim().length>=2&&value.trim().length<=80&&!/[<>\x00-\x1f]/.test(value)?value.trim():'';
const bad=(code,message)=>Object.assign(new Error(message),{status:code});
const publicCourier=c=>({id:c.id,name:c.name,phone:c.phone,active:Boolean(c.active),ready:c.ready!==false&&c.ready!==0,createdAt:c.created_at});
const money=value=>Number.isFinite(Number(value))?Number(value):0;
const validCoordinates=p=>p&&typeof p.latitude==='number'&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=90&&
  typeof p.longitude==='number'&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180&&
  typeof p.accuracy==='number'&&Number.isFinite(p.accuracy)&&p.accuracy>=0&&p.accuracy<=5000;

async function initializeCourierSchema(db,pool){
  if(pool){
    await pool.query('CREATE TABLE IF NOT EXISTS burger_couriers('+
      'id TEXT PRIMARY KEY,name TEXT NOT NULL,phone TEXT NOT NULL UNIQUE,'+
      'password_hash TEXT NOT NULL,active BOOLEAN NOT NULL DEFAULT TRUE,ready BOOLEAN NOT NULL DEFAULT TRUE,created_at TEXT NOT NULL)');
    await pool.query('ALTER TABLE burger_couriers ADD COLUMN IF NOT EXISTS ready BOOLEAN NOT NULL DEFAULT TRUE');
    await pool.query('CREATE TABLE IF NOT EXISTS burger_courier_sessions('+
      'token_hash TEXT PRIMARY KEY,courier_id TEXT NOT NULL REFERENCES burger_couriers(id) ON DELETE CASCADE,'+
      'expires_at TEXT NOT NULL)');
    await pool.query('CREATE TABLE IF NOT EXISTS burger_courier_assignments('+
      'order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,'+
      'courier_id TEXT NOT NULL REFERENCES burger_couriers(id),'+
      'assigned_at TEXT NOT NULL,accepted_at TEXT,delivered_at TEXT)');
    await pool.query('CREATE INDEX IF NOT EXISTS burger_courier_assignments_courier_idx '+
      'ON burger_courier_assignments(courier_id)');
    await pool.query('CREATE TABLE IF NOT EXISTS burger_courier_locations('+
      'order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,'+
      'courier_id TEXT NOT NULL REFERENCES burger_couriers(id),latitude DOUBLE PRECISION NOT NULL,'+
      'longitude DOUBLE PRECISION NOT NULL,accuracy DOUBLE PRECISION NOT NULL,updated_at TEXT NOT NULL)');
  }else{
    db.exec('CREATE TABLE IF NOT EXISTS burger_couriers('+
      'id TEXT PRIMARY KEY,name TEXT NOT NULL,phone TEXT NOT NULL UNIQUE,'+
      'password_hash TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,ready INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS burger_courier_sessions('+
      'token_hash TEXT PRIMARY KEY,courier_id TEXT NOT NULL REFERENCES burger_couriers(id) ON DELETE CASCADE,'+
      'expires_at TEXT NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS burger_courier_assignments('+
      'order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,'+
      'courier_id TEXT NOT NULL REFERENCES burger_couriers(id),assigned_at TEXT NOT NULL,'+
      'accepted_at TEXT,delivered_at TEXT);'+
      'CREATE INDEX IF NOT EXISTS burger_courier_assignments_courier_idx '+
      'ON burger_courier_assignments(courier_id);'+
      'CREATE TABLE IF NOT EXISTS burger_courier_locations('+
      'order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,'+
      'courier_id TEXT NOT NULL REFERENCES burger_couriers(id),latitude REAL NOT NULL,'+
      'longitude REAL NOT NULL,accuracy REAL NOT NULL,updated_at TEXT NOT NULL);');
    if(!db.prepare('PRAGMA table_info(burger_couriers)').all().some(x=>x.name==='ready'))
      db.exec('ALTER TABLE burger_couriers ADD COLUMN ready INTEGER NOT NULL DEFAULT 1');
  }
}

function createCourierSystem({db,pool,orders,saveOrders,hashPassword,passwordMatches,
  requireAdmin,customerDeliveryPoint,clearCustomerLocation,mobileAuth,restaurantPoint}){
  const getPool=()=>pool();
  const getOne=async(pg,params,sqlite,args=params)=>{
    const p=getPool();
    return p?(await p.query(pg,params)).rows[0]||null:db.prepare(sqlite).get(...args)||null;
  };
  const getAll=async(pg,params,sqlite,args=params)=>{
    const p=getPool();
    return p?(await p.query(pg,params)).rows:db.prepare(sqlite).all(...args);
  };
  const change=async(pg,params,sqlite,args=params)=>{
    const p=getPool();
    return p?(await p.query(pg,params)).rowCount:db.prepare(sqlite).run(...args).changes;
  };
  const failed=(res,e)=>{
    if(!e.status)console.error('Courier API error:',e.message);
    res.status(e.status||503).json({success:false,message:e.status?e.message:'Сервер муваққатан дастнорас аст.'});
  };
  function failedGps(res,error,phase){
    if(error.status)return failed(res,error);
    console.error('courier-gps',phase,/^[0-9A-Z]{5}$/.test(error.code||'')?error.code:'internal');
    res.status(503).json({code:'gps-unavailable',message:'GPS муваққатан дастнорас аст.'});
  }
  const readCourier=async id=>getOne(
    'SELECT * FROM burger_couriers WHERE id=$1',[id],
    'SELECT * FROM burger_couriers WHERE id=?');
  const assignment=async orderId=>getOne(
    'SELECT * FROM burger_courier_assignments WHERE order_id=$1',[orderId],
    'SELECT * FROM burger_courier_assignments WHERE order_id=?');
  const auth=async(req,res,next)=>{
    try{
      const header=req.get('authorization')||'';
      const match=/^Bearer ([a-f0-9]{64})$/i.exec(header);
      if(!match)return res.status(401).json({success:false,message:'Ба ҳисоби доставчик ворид шавед.'});
      const session=await getOne(
        'SELECT * FROM burger_courier_sessions WHERE token_hash=$1',[sha256(match[1])],
        'SELECT * FROM burger_courier_sessions WHERE token_hash=?');
      if(!session||Date.parse(session.expires_at)<=Date.now())
        return res.status(401).json({success:false,message:'Сеанс ба охир расид. Боз ворид шавед.'});
      const courier=await readCourier(session.courier_id);
      if(!courier||!courier.active)return res.status(403).json({success:false,message:'Ҳисоби доставчик ғайрифаъол аст.'});
      req.courier=courier;req.courierToken=sha256(match[1]);next();
    }catch(e){next(e);}
  };
  const qrLimit=rateLimit({windowMs:60000,limit:8,standardHeaders:true,legacyHeaders:false,
    message:{success:false,message:'Кӯшиши скан зиёд аст. Баъдтар такрор кунед.'}});
  // QR from customer app: opaque 256-bit secret; backup 6 digits. Neither contains PII.
  async function verifyDeliveryCode(orderId,body){
    const payload=String(body?.qrPayload||'');
    const backup=String(body?.backupCode||'');
    let comparison;
    if(payload){
      const match=/^burger-delivery:v1:([a-f0-9-]{36}):([a-f0-9]{64})$/i.exec(payload);
      if(!match||match[1].toLowerCase()!==orderId.toLowerCase())
        throw bad(403,'Ин QR-код ба ҳамин фармоиш тааллуқ надорад.');
      comparison=crypto.createHash('sha256').update(match[2].toLowerCase()).digest('hex');
    }else if(/^[0-9]{6}$/.test(backup)){
      comparison=crypto.createHash('sha256').update(orderId+':'+backup).digest('hex');
    }else throw bad(400,'QR ё рамзи эҳтиётии 6-рақамаро ворид кунед.');
    const row=await getOne(
      'SELECT * FROM customer_order_qr WHERE order_id=$1',[orderId],
      'SELECT * FROM customer_order_qr WHERE order_id=?');
    if(!row||row.consumed_at||Date.parse(row.expires_at)<=Date.now())
      throw bad(409,'QR-код эътибор надорад ё муҳлаташ гузаштааст. Аз муштарӣ QR-и нав талаб кунед.');
    const expected=payload?row.token_hash:row.backup_hash;
    if(!/^[a-f0-9]{64}$/i.test(String(expected)) ||
      !crypto.timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(comparison,'hex')))
      throw bad(403,'QR ё рамз мувофиқат намекунад.');
    return row;
  }
  const loginLimit=rateLimit({windowMs:60000,limit:6,standardHeaders:true,legacyHeaders:false,
    message:{success:false,message:'Кӯшишҳо зиёданд. Баъдтар ворид шавед.'}});
  const actionLimit=rateLimit({windowMs:60000,limit:45,standardHeaders:true,legacyHeaders:false,
    message:{success:false,message:'Дархостҳо зиёданд. Баъдтар кӯшиш кунед.'}});
  const gpsLimit=rateLimit({windowMs:60000,limit:20,standardHeaders:true,legacyHeaders:false,
    keyGenerator:req=>String(req.courier.id),message:{code:'gps-rate-limit',message:'Дархостҳои GPS зиёданд.'}});
  async function courierOrder(req){
    const id=req.params.id;
    if(!goodId(id))throw bad(404,'Фармоиш ёфт нашуд.');
    const link=await assignment(id);
    if(!link||String(link.courier_id)!==String(req.courier.id))
      throw bad(404,'Фармоиш ба шумо таъин нашудааст.');
    const order=orders.find(o=>String(o.id)===id);
    if(!order)throw bad(404,'Фармоиш ёфт нашуд.');
    return {order,link};
  }
  const selectedOrder=async(order,link)=>{
    // A historical assignment must not become permanent access to a customer's
    // phone/address or delivery instructions after the job is finished.
    const ended=Boolean(order.received)||['Бекор шуд','Расонида шуд'].includes(order.status);
    const out={
      id:order.id,orderNumber:order.orderNumber,status:order.status,
      customer:ended?{name:'Муштарӣ',phone:'',address:''}:{
        name:String(order.customer?.name||'Муштарӣ'),
        phone:String(order.customer?.phone||''),address:String(order.customer?.address||'')},
      customerNote:ended?'':String(order.customerNote||''),
      items:(Array.isArray(order.items)?order.items:[]).map(item=>({
        name:String(item.name||item.title||'Маҳсулот'),quantity:Math.max(1,Number(item.quantity)||1)
      })),
      totalPrice:money(order.totalPrice),paymentMethod:order.paymentMethod||'cash',
      paymentStatus:order.paymentStatus||'',createdAt:order.createdAt,
      assignedAt:link.assigned_at,acceptedAt:link.accepted_at,deliveredAt:link.delivered_at,
      received:Boolean(order.received)
    };
    if(!ended&&link.accepted_at&&order.status==='Дар роҳ'&&customerDeliveryPoint){
      const point=await customerDeliveryPoint(order.id,order.customerId);
      if(point)out.customerLocation=point;
    }
    return out;
  };
  // A courier is busy while ANY assigned order is still active.
  // Terminal orders release capacity automatically; one courier delivers one order at a time.
  const activeOrder=order=>order&&!order.received&&!['Расонида шуд','Бекор шуд'].includes(order.status);
  async function courierAvailability(courierId,excludeOrderId=null){
    const rows=await getAll(
      'SELECT a.order_id FROM burger_courier_assignments a JOIN orders o ON o.id=a.order_id '+
      "WHERE a.courier_id=$1 AND o.received=FALSE AND COALESCE(o.status,'Нав') NOT IN ('Расонида шуд','Бекор шуд')",
      [courierId],
      'SELECT a.order_id FROM burger_courier_assignments a JOIN orders o ON o.id=a.order_id '+
      "WHERE a.courier_id=? AND o.received=0 AND COALESCE(o.status,'Нав') NOT IN ('Расонида шуд','Бекор шуд')"
    );
    const active=rows.map(link=>orders.find(o=>String(o.id)===String(link.order_id)))
      .filter(activeOrder);
    const current=active.find(order=>String(order.id)!==String(excludeOrderId))||null;
    return {busy:Boolean(current),busyOrderNumber:current?.orderNumber||null,activeCount:active.length};
  }
  async function dispatchOrder(orderId,courierId){
    const p=getPool();
    // Transaction-level lock serializes competing dispatches from multiple admin sessions.
    if(p){
      const client=await p.connect();
      let tx=false;
      try{
        await client.query('BEGIN');tx=true;
        await client.query("SELECT pg_advisory_xact_lock(hashtext('burger:courier:dispatch'))");
        const customerOrder=(await client.query('SELECT id,status,received FROM orders WHERE id=$1 FOR UPDATE',[orderId])).rows[0];
        if(!customerOrder)throw bad(404,'Фармоиш ёфт нашуд.');
        if(customerOrder.received||['Расонида шуд','Бекор шуд'].includes(customerOrder.status))
          throw bad(409,'Ин фармоиш аллакай анҷом ёфтааст.');
        if(customerOrder.status!=='Омода барои гирифтан')
          throw bad(409,'Ошхона бояд пеш аз таъин кардани доставчик хӯрокро омода кунад.');
        const courier=(await client.query('SELECT id,active,ready FROM burger_couriers WHERE id=$1',[courierId])).rows[0];
        if(!courier||!courier.active)throw bad(409,'Ин доставчик фаъол нест.');
        if(!courier.ready)throw bad(409,'Ин доставчик дастрас нест (Банд).');
        const current=(await client.query('SELECT courier_id FROM burger_courier_assignments WHERE order_id=$1',[orderId])).rows[0];
        if(current&&current.courier_id!==courierId&&customerOrder.status==='Дар роҳ')
          throw bad(409,'Фармоиши дар роҳ бударо ба дигар доставчик фиристодан мумкин нест.');
        const busy=(await client.query(
          'SELECT a.order_id FROM burger_courier_assignments a JOIN orders o ON o.id=a.order_id '+
          "WHERE a.courier_id=$1 AND a.order_id<>$2 AND o.received=FALSE AND COALESCE(o.status,'Нав') NOT IN ('Расонида шуд','Бекор шуд') LIMIT 1",
          [courierId,orderId])).rows[0];
        if(busy)throw bad(409,'Ин доставчик банд аст. Доставчики холиро интихоб кунед.');
        if(current?.courier_id!==courierId){
          await client.query(
            'INSERT INTO burger_courier_assignments(order_id,courier_id,assigned_at,accepted_at,delivered_at) '+
            'VALUES($1,$2,$3,NULL,NULL) ON CONFLICT(order_id) DO UPDATE SET courier_id=EXCLUDED.courier_id,'+
            'assigned_at=EXCLUDED.assigned_at,accepted_at=NULL,delivered_at=NULL',
            [orderId,courierId,new Date().toISOString()]);
          await client.query('DELETE FROM burger_courier_locations WHERE order_id=$1',[orderId]);
        }
        await client.query('COMMIT');tx=false;
        return {success:true,orderId,courierId,unchanged:current?.courier_id===courierId};
      }catch(e){if(tx)await client.query('ROLLBACK');throw e;}
      finally{client.release();}
    }
    // SQLite writes are synchronous and protected by BEGIN IMMEDIATE.
    db.exec('BEGIN IMMEDIATE');
    try{
      const target=db.prepare('SELECT id,status,received FROM orders WHERE id=?').get(orderId);
      if(!target)throw bad(404,'Фармоиш ёфт нашуд.');
      if(target.received||['Расонида шуд','Бекор шуд'].includes(target.status))
        throw bad(409,'Ин фармоиш аллакай анҷом ёфтааст.');
      if(target.status!=='Омода барои гирифтан')
        throw bad(409,'Ошхона бояд пеш аз таъин кардани доставчик хӯрокро омода кунад.');
      const courier=db.prepare('SELECT active,ready FROM burger_couriers WHERE id=?').get(courierId);
      if(!courier?.active)throw bad(409,'Ин доставчик фаъол нест.');
      if(!courier.ready)throw bad(409,'Ин доставчик дастрас нест (Банд).');
      const current=db.prepare('SELECT courier_id FROM burger_courier_assignments WHERE order_id=?').get(orderId);
      if(current&&current.courier_id!==courierId&&target.status==='Дар роҳ')
        throw bad(409,'Фармоиши дар роҳ бударо ба дигар доставчик фиристодан мумкин нест.');
      const busy=db.prepare('SELECT a.order_id FROM burger_courier_assignments a JOIN orders o ON o.id=a.order_id '+
        "WHERE a.courier_id=? AND a.order_id<>? AND o.received=0 AND COALESCE(o.status,'Нав') NOT IN ('Расонида шуд','Бекор шуд') LIMIT 1")
        .get(courierId,orderId);
      if(busy)throw bad(409,'Ин доставчик банд аст. Доставчики холиро интихоб кунед.');
      if(current?.courier_id!==courierId){
        db.prepare('INSERT INTO burger_courier_assignments(order_id,courier_id,assigned_at,accepted_at,delivered_at) '+
          'VALUES(?,?,?,NULL,NULL) ON CONFLICT(order_id) DO UPDATE SET courier_id=excluded.courier_id,'+
          'assigned_at=excluded.assigned_at,accepted_at=NULL,delivered_at=NULL')
          .run(orderId,courierId,new Date().toISOString());
        db.prepare('DELETE FROM burger_courier_locations WHERE order_id=?').run(orderId);
      }
      db.exec('COMMIT');
      return {success:true,orderId,courierId,unchanged:current?.courier_id===courierId};
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  const adminCourierList=async()=>getAll(
    'SELECT id,name,phone,active,ready,created_at FROM burger_couriers ORDER BY created_at DESC',[],
    'SELECT id,name,phone,active,ready,created_at FROM burger_couriers ORDER BY created_at DESC');
  const adminAssignmentList=async()=>{
    const links=await getAll(
      'SELECT * FROM burger_courier_assignments ORDER BY assigned_at DESC',[],
      'SELECT * FROM burger_courier_assignments ORDER BY assigned_at DESC');
    const couriers=await adminCourierList();
    const names=new Map(couriers.map(c=>[c.id,c.name]));
    return links.map(link=>{
      const o=orders.find(x=>String(x.id)===String(link.order_id));
      return {
        orderId:link.order_id,orderNumber:o?.orderNumber||null,
        courierId:link.courier_id,courierName:names.get(link.courier_id)||'Доставчик',
        assignedAt:link.assigned_at,acceptedAt:link.accepted_at,
        deliveredAt:link.delivered_at,status:o?.status||'номаълум'
      };
    });
  };
  function registerRoutes(app){
    // Authenticated customer-only courier tracking. No order UUID or QR token
    // gives access by itself: the bearer token must belong to the order owner.
    if(mobileAuth)app.get('/api/mobile/orders/:id/courier-location',async(req,res)=>{
      res.set('Cache-Control','private, no-store');
      res.set('Vary','Authorization');
      try{
        const match=/^Bearer ([a-f0-9]{64})$/i.exec(req.get('authorization')||'');
        const customer=match?await mobileAuth.findByToken(match[1]):null;
        if(!customer)return res.status(401).json({message:'Ба ҳисоби худ ворид шавед.'});
        const id=String(req.params.id||'');
        const lookup='SELECT o.status,o.received,a.accepted_at,c.active,c.name,p.latitude,p.longitude,p.accuracy,p.updated_at '+
          'FROM orders o LEFT JOIN burger_courier_assignments a ON a.order_id=o.id '+
          'LEFT JOIN burger_couriers c ON c.id=a.courier_id LEFT JOIN burger_courier_locations p '+
          'ON p.order_id=o.id AND p.courier_id=a.courier_id WHERE ';
        const point=goodId(id)?await getOne(lookup+'o.id=$1 AND o.customer_id=$2',[id,String(customer.id)],
          lookup+'o.id=? AND o.customer_id=?'):null;
        if(!point)return res.status(404).json({message:'Фармоиш ёфт нашуд.'});
        if(!activeOrder(point))return res.json({tracking:'ended',courier:null,location:null});
        const publicName=point.active?{name:String(point.name||'Доставчик')}:null;
        if(!point.accepted_at||point.status!=='Дар роҳ'||!point.active)
          return res.json({tracking:'waiting',courier:publicName,location:null});
        const age=Date.now()-Date.parse(point.updated_at);
        if(!Number.isFinite(age)||age>MAX_LOCATION_AGE)
          return res.json({tracking:'offline',courier:publicName,location:null,reason:point.updated_at?'stale':'awaiting-fix'});
        return res.json({tracking:'live',courier:publicName,location:{
          latitude:Number(point.latitude),longitude:Number(point.longitude),
          accuracy:Number(point.accuracy),updatedAt:point.updated_at
        }});
      }catch(e){failedGps(res,e,'read');}
    });
    app.post('/api/courier/auth/login',loginLimit,async(req,res)=>{
      try{
        const phone=cleanPhone(req.body?.phone);
        const password=String(req.body?.password||'');
        if(!/^\+?[0-9]{7,16}$/.test(phone)||password.length>128)
          throw bad(400,'Телефон ё парол нодуруст аст.');
        const courier=await getOne(
          'SELECT * FROM burger_couriers WHERE phone=$1',[phone],
          'SELECT * FROM burger_couriers WHERE phone=?');
        if(!courier||!courier.active||!passwordMatches(password,courier.password_hash))
          throw bad(401,'Телефон ё парол нодуруст аст.');
        const token=crypto.randomBytes(32).toString('hex');
        const expiresAt=new Date(Date.now()+SESSION_MS).toISOString();
        await change('INSERT INTO burger_courier_sessions(token_hash,courier_id,expires_at) VALUES($1,$2,$3)',
          [sha256(token),courier.id,expiresAt],
          'INSERT INTO burger_courier_sessions(token_hash,courier_id,expires_at) VALUES(?,?,?)');
        res.set('Cache-Control','no-store');
        res.json({success:true,token,expiresAt,courier:publicCourier(courier)});
      }catch(e){failed(res,e);}
    });
    app.use('/api/courier', (req,res,next)=>{res.set('Cache-Control','no-store');next();});
    app.get('/api/courier/me',auth,(req,res)=>res.json({courier:publicCourier(req.courier)}));
    app.post('/api/courier/auth/logout',auth,async(req,res)=>{
      try{
        await change('DELETE FROM burger_courier_sessions WHERE token_hash=$1',[req.courierToken],
          'DELETE FROM burger_courier_sessions WHERE token_hash=?');
        res.json({success:true});
      }catch(e){failed(res,e);}
    });
    app.get('/api/courier/orders',auth,async(req,res)=>{
      try{
        let links,historyTotal;
        const recent=Number(req.query.recent);
        if(Number.isInteger(recent)&&recent>=1&&recent<=50){
          const join=' FROM burger_courier_assignments a JOIN orders o ON o.id=a.order_id WHERE a.courier_id=';
          const ended="(COALESCE(o.received,FALSE) OR COALESCE(o.status,'') IN ('Расонида шуд','Бекор шуд'))";
          const sort=' ORDER BY a.assigned_at DESC,a.order_id DESC';
          const [active,history]=await Promise.all([
            getAll('SELECT a.*'+join+'$1 AND NOT '+ended+sort,[req.courier.id],
              'SELECT a.*'+join+'? AND NOT '+ended+sort),
            getAll('SELECT a.*,COUNT(*) OVER() AS total'+join+'$1 AND '+ended+sort+' LIMIT $2',[req.courier.id,recent],
              'SELECT a.*,COUNT(*) OVER() AS total'+join+'? AND '+ended+sort+' LIMIT ?'),
          ]);
          historyTotal=Number(history[0]?.total||0);
          links=[...active,...history];
        }else{
          links=await getAll(
            'SELECT * FROM burger_courier_assignments WHERE courier_id=$1 ORDER BY assigned_at DESC',[req.courier.id],
            'SELECT * FROM burger_courier_assignments WHERE courier_id=? ORDER BY assigned_at DESC');
        }
        const results=[];
        for(const link of links){
          const order=orders.find(o=>String(o.id)===String(link.order_id));
          if(order)results.push(await selectedOrder(order,link));
        }
        res.json({orders:results,historyTotal,...(restaurantPoint?{restaurant:restaurantPoint}:{})});
      }catch(e){failed(res,e);}
    });
    app.get('/api/courier/orders/:id',auth,async(req,res)=>{
      try{
        const {order,link}=await courierOrder(req);
        res.json({order:await selectedOrder(order,link)});
      }catch(e){failed(res,e);}
    });
    app.post('/api/courier/orders/:id/accept',auth,actionLimit,async(req,res)=>{
      try{
        const {order,link}=await courierOrder(req);
        if(['Бекор шуд','Расонида шуд'].includes(order.status)||order.received)
          throw bad(409,'Фармоиш аллакай анҷом ёфтааст.');
        if(!link.accepted_at)await change(
          'UPDATE burger_courier_assignments SET accepted_at=$1 WHERE order_id=$2 AND courier_id=$3',
          [new Date().toISOString(),order.id,req.courier.id],
          'UPDATE burger_courier_assignments SET accepted_at=? WHERE order_id=? AND courier_id=?');
        res.json({success:true});
      }catch(e){failed(res,e);}
    });
    app.post('/api/courier/orders/:id/pickup',auth,actionLimit,async(req,res)=>{
      try{
        const {order,link}=await courierOrder(req);
        if(!link.accepted_at)throw bad(409,'Аввал фармоишро қабул кунед.');
        if(order.status==='Дар роҳ')return res.json({success:true,status:order.status});
        if(order.status!=='Омода барои гирифтан')
          throw bad(409,'Ошхона бояд аввал омода будани фармоишро тасдиқ кунад.');
        const previous=order.status;
        order.status='Дар роҳ';
        try{await saveOrders();}catch(e){order.status=previous;throw e;}
        res.json({success:true,status:order.status});
      }catch(e){failed(res,e);}
    });
    app.post('/api/courier/orders/:id/verify-qr',auth,qrLimit,async(req,res)=>{
      try{
        const {order,link}=await courierOrder(req);
        if(!link.accepted_at||order.status!=='Дар роҳ'||order.received)
          throw bad(409,'Скан танҳо барои фармоиши дар роҳ аст.');
        await verifyDeliveryCode(String(order.id),req.body||{});
        res.set('Cache-Control','no-store');
        res.json({success:true,match:true,orderId:order.id,orderNumber:order.orderNumber,
          message:'QR дуруст аст! Ин фармоиш ба шумо тааллуқ дорад.'});
      }catch(e){failed(res,e);}
    });
    app.post('/api/courier/availability',auth,actionLimit,async(req,res)=>{
      try{
        if(typeof req.body?.ready!=='boolean')throw bad(400,'Ҳолатро интихоб кунед.');
        if(req.body.ready){
          const availability=await courierAvailability(req.courier.id);
          if(availability.busy)throw bad(409,'То анҷоми фармоиши фаъол «Холӣ» шуда наметавонед.');
        }
        await change('UPDATE burger_couriers SET ready=$1 WHERE id=$2',
          [req.body.ready,req.courier.id],
          'UPDATE burger_couriers SET ready=? WHERE id=?',
          [req.body.ready?1:0,req.courier.id]);
        res.json({success:true,ready:req.body.ready});
      }catch(e){failed(res,e);}
    });
    app.post('/api/courier/orders/:id/delivered',auth,actionLimit,async(req,res)=>{
      try{
        const {order,link}=await courierOrder(req);
        if(!link.accepted_at)throw bad(409,'Аввал фармоишро қабул кунед.');
        if(order.status==='Расонида шуд')return res.json({success:true,status:order.status,needsCustomerConfirmation:!order.received});
        if(order.status!=='Дар роҳ')throw bad(409,'Аввал фармоишро аз ошхона гиред.');
        await verifyDeliveryCode(String(order.id),req.body||{});
        order.status='Расонида шуд';
        try{await saveOrders();}catch(e){order.status='Дар роҳ';throw e;}
        await change('UPDATE customer_order_qr SET consumed_at=$1 WHERE order_id=$2 AND consumed_at IS NULL',
          [new Date().toISOString(),order.id],
          'UPDATE customer_order_qr SET consumed_at=? WHERE order_id=? AND consumed_at IS NULL');
        // After successful delivery, courier explicitly chooses FREE or BUSY.
        await change('UPDATE burger_couriers SET ready=$1 WHERE id=$2',
          [false,req.courier.id],
          'UPDATE burger_couriers SET ready=? WHERE id=?',
          [0,req.courier.id]);
        await change('UPDATE burger_courier_assignments SET delivered_at=$1 WHERE order_id=$2',
          [new Date().toISOString(),order.id],
          'UPDATE burger_courier_assignments SET delivered_at=? WHERE order_id=?');
        await change('DELETE FROM burger_courier_locations WHERE order_id=$1',[order.id],
          'DELETE FROM burger_courier_locations WHERE order_id=?');
        // Customer GPS should not survive delivery even when the customer has
        // not yet pressed "Received". This does not affect their receipt flow.
        if(clearCustomerLocation) {
          try{await clearCustomerLocation(order.id);}
          catch(error){console.error('Delivered order customer GPS cleanup failed:',error.message);}
        }
        res.json({success:true,status:order.status,needsCustomerConfirmation:!order.received});
      }catch(e){failed(res,e);}
    });
    app.post('/api/courier/orders/:id/location',auth,gpsLimit,async(req,res)=>{
      try{
        const id=req.params.id;
        if(!goodId(id))throw bad(404,'Фармоиш ёфт нашуд.');
        if(!validCoordinates(req.body))throw bad(400,'Маълумоти GPS нодуруст аст.');
        const {latitude,longitude,accuracy,capturedAt,fixAgeMs}=req.body;
        const now=Date.now();
        // Нативный сервис передаёт возраст по монотонным часам телефона.
        const invalidAge=fixAgeMs!==undefined&&(!Number.isSafeInteger(fixAgeMs)||fixAgeMs<0||fixAgeMs>90000);
        const measured=fixAgeMs===undefined?(capturedAt??now):now-fixAgeMs;
        if(invalidAge||!Number.isSafeInteger(measured)||measured<now-90000||measured>now+15000)
          return res.status(422).json({code:'stale-fix',message:'Мавқеъ кӯҳна аст. GPS-ро нав кунед.'});
        const updatedAt=new Date(Math.min(measured,now)).toISOString();
        const join=' FROM burger_courier_assignments a JOIN orders o ON o.id=a.order_id WHERE ';
        const active=" AND a.accepted_at IS NOT NULL AND o.status='Дар роҳ' AND NOT COALESCE(o.received,FALSE)";
        const insert='INSERT INTO burger_courier_locations(order_id,courier_id,latitude,longitude,accuracy,updated_at)';
        const update=' ON CONFLICT(order_id) DO UPDATE SET courier_id=excluded.courier_id,latitude=excluded.latitude,'+
          'longitude=excluded.longitude,accuracy=excluded.accuracy,updated_at=excluded.updated_at '+
          'WHERE burger_courier_locations.courier_id<>excluded.courier_id OR burger_courier_locations.updated_at<excluded.updated_at';
        // Блокировка связанных строк не даёт позднему POST вернуть точку после изменения заказа.
        const written=await change(insert+' SELECT a.order_id,a.courier_id,$3,$4,$5,$6'+join+
          'a.order_id=$1 AND a.courier_id=$2'+active+' FOR SHARE OF a,o'+update,
          [id,req.courier.id,latitude,longitude,accuracy,updatedAt],
          insert+' SELECT a.order_id,a.courier_id,?,?,?,?'+join+'a.order_id=? AND a.courier_id=?'+active+update,
          [latitude,longitude,accuracy,updatedAt,id,req.courier.id]);
        if(!written){
          const link=await getOne('SELECT o.status,o.received,a.accepted_at'+join+'a.order_id=$1 AND a.courier_id=$2',
            [id,req.courier.id],'SELECT o.status,o.received,a.accepted_at'+join+'a.order_id=? AND a.courier_id=?');
          if(!link)throw bad(404,'Фармоиш ба шумо таъин нашудааст.');
          if(!link.accepted_at||link.status!=='Дар роҳ'||link.received)
            throw bad(409,'GPS танҳо барои фармоиши дар роҳ ва қабулшуда фаъол аст.');
        }
        res.json({success:true,accepted:Boolean(written),...(written?{updatedAt}:{})});
      }catch(e){failedGps(res,e,'write');}
    });
    app.delete('/api/courier/orders/:id/location',auth,async(req,res)=>{
      try{
        const id=req.params.id;
        if(!goodId(id))throw bad(404,'Фармоиш ёфт нашуд.');
        const link=await assignment(id);
        if(!link||link.courier_id!==req.courier.id)throw bad(404,'Фармоиш ба шумо таъин нашудааст.');
        await change('DELETE FROM burger_courier_locations WHERE order_id=$1 AND courier_id=$2',[id,req.courier.id],
          'DELETE FROM burger_courier_locations WHERE order_id=? AND courier_id=?');
        res.json({success:true});
      }catch(e){failedGps(res,e,'delete');}
    });
    // Admin routes — all protected by the existing admin cookie, never courier bearer.
    app.get('/api/admin/couriers',requireAdmin,async(req,res)=>{
      try{
        const all=await adminCourierList();
        const couriers=await Promise.all(all.map(async c=>{
          const availability=await courierAvailability(c.id);
          return {...publicCourier(c),...availability,
            busy:availability.busy||!Boolean(c.ready),
            busyReason:!c.ready?'Худи доставчик банд гузоштааст':availability.busy?'Фармоиши фаъол':'Холӣ'};
        }));
        res.json({couriers});
      }catch(e){failed(res,e);}
    });
    app.post('/api/admin/couriers',requireAdmin,actionLimit,async(req,res)=>{
      try{
        const name=safePerson(req.body?.name),phone=cleanPhone(req.body?.phone);
        const password=String(req.body?.password||'');
        if(!name||!/^\+?[0-9]{7,16}$/.test(phone)||password.length<12||password.length>128)
          throw bad(400,'Ном (2–80), телефон ва парол (12–128 аломат) ҳатмӣ аст.');
        const courier={id:crypto.randomUUID(),name,phone,active:true,created_at:new Date().toISOString()};
        try{
          await change('INSERT INTO burger_couriers(id,name,phone,password_hash,active,created_at) VALUES($1,$2,$3,$4,$5,$6)',
            [courier.id,name,phone,hashPassword(password),true,courier.created_at],
            'INSERT INTO burger_couriers(id,name,phone,password_hash,active,created_at) VALUES(?,?,?,?,?,?)',
            [courier.id,name,phone,hashPassword(password),1,courier.created_at]);
        }catch(e){
          if(e.code==='23505'||e.code==='SQLITE_CONSTRAINT_UNIQUE'||/UNIQUE constraint failed/.test(e.message))throw bad(409,'Ин телефон аллакай сабт шудааст.');
          throw e;
        }
        res.status(201).json({success:true,courier:publicCourier(courier)});
      }catch(e){failed(res,e);}
    });
    app.patch('/api/admin/couriers/:id',requireAdmin,actionLimit,async(req,res)=>{
      try{
        const courier=await readCourier(req.params.id);
        if(!courier)throw bad(404,'Доставчик ёфт нашуд.');
        if(typeof req.body?.active!=='boolean'&&req.body?.password===undefined)
          throw bad(400,'Ҳолати фаъол ё пароли навро ворид кунед.');
        const active=typeof req.body?.active==='boolean'?req.body.active:Boolean(courier.active);
        const pass=req.body?.password;
        if(pass!==undefined&&(typeof pass!=='string'||pass.length<12||pass.length>128))
          throw bad(400,'Пароли нав бояд 12–128 аломат бошад.');
        if(!active){
          const assigned=await getAll(
            'SELECT order_id FROM burger_courier_assignments WHERE courier_id=$1',[courier.id],
            'SELECT order_id FROM burger_courier_assignments WHERE courier_id=?');
          if(assigned.some(a=>{
            const order=orders.find(o=>String(o.id)===String(a.order_id));
            return order&&!order.received&&!['Расонида шуд','Бекор шуд'].includes(order.status);
          }))throw bad(409,'Аввал фармоишҳои фаъоли ин доставчикро ба дигар шахс гузаронед.');
        }
        await change('UPDATE burger_couriers SET active=$1,password_hash=$2 WHERE id=$3',
          [active,pass===undefined?courier.password_hash:hashPassword(pass),courier.id],
          'UPDATE burger_couriers SET active=?,password_hash=? WHERE id=?',
          [active?1:0,pass===undefined?courier.password_hash:hashPassword(pass),courier.id]);
        if(!active||pass!==undefined)await change(
          'DELETE FROM burger_courier_sessions WHERE courier_id=$1',[courier.id],
          'DELETE FROM burger_courier_sessions WHERE courier_id=?');
        res.json({success:true,courier:publicCourier({...courier,active})});
      }catch(e){failed(res,e);}
    });
    app.get('/api/admin/courier-assignments',requireAdmin,async(req,res)=>{
      try{
        const assignments=await adminAssignmentList();
        const cutoff=Date.now()-MAX_LOCATION_AGE;
        const locations=await getAll(
          'SELECT * FROM burger_courier_locations',[],
          'SELECT * FROM burger_courier_locations');
        const points=new Map(locations.filter(p=>Date.parse(p.updated_at)>cutoff)
          .map(p=>[String(p.order_id),{latitude:Number(p.latitude),longitude:Number(p.longitude),accuracy:Number(p.accuracy),updatedAt:p.updated_at}]));
        res.json({assignments:assignments.map(a=>({...a,location:points.get(String(a.orderId))||null}))});
      }catch(e){failed(res,e);}
    });
    app.post('/api/admin/courier-assignments',requireAdmin,actionLimit,async(req,res)=>{
      try{
        const id=String(req.body?.orderId||''),courierId=String(req.body?.courierId||'');
        if(!goodId(id)||!goodId(courierId))throw bad(400,'Фармоиш ё доставчик нодуруст аст.');
        res.json(await dispatchOrder(id,courierId));
      }catch(e){failed(res,e);}
    });
    app.delete('/api/admin/courier-assignments/:id',requireAdmin,actionLimit,async(req,res)=>{
      try{
        const id=req.params.id;
        if(!goodId(id))throw bad(404,'Фармоиш ёфт нашуд.');
        const order=orders.find(o=>String(o.id)===id);
        if(order?.status==='Дар роҳ')throw bad(409,'Фармоиши дар роҳ бударо аз доставчик гирифтан мумкин нест.');
        await change('DELETE FROM burger_courier_assignments WHERE order_id=$1',[id],
          'DELETE FROM burger_courier_assignments WHERE order_id=?');
        await change('DELETE FROM burger_courier_locations WHERE order_id=$1',[id],
          'DELETE FROM burger_courier_locations WHERE order_id=?');
        res.json({success:true});
      }catch(e){failed(res,e);}
    });
  }
  return {registerRoutes};
}
module.exports={initializeCourierSchema,createCourierSystem,cleanPhone};
