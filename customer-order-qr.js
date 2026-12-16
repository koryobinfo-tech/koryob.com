// Authenticated one-time customer delivery QR. The QR never carries customer PII.
const crypto=require('node:crypto');
const {rateLimit}=require('express-rate-limit');
const sha=value=>crypto.createHash('sha256').update(String(value)).digest('hex');
async function initializeCustomerOrderQr(db,pool){
  if(pool){
    await pool.query('CREATE TABLE IF NOT EXISTS customer_order_qr('+
      'order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,'+
      'token_hash TEXT NOT NULL,backup_hash TEXT NOT NULL,expires_at TEXT NOT NULL,'+
      'consumed_at TEXT,updated_at TEXT NOT NULL)');
  }else{
    db.exec('CREATE TABLE IF NOT EXISTS customer_order_qr('+
      'order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,'+
      'token_hash TEXT NOT NULL,backup_hash TEXT NOT NULL,expires_at TEXT NOT NULL,'+
      'consumed_at TEXT,updated_at TEXT NOT NULL)');
  }
}
function createCustomerOrderQr({db,pool,orders,mobileAuth}){
  const limiter=rateLimit({windowMs:60000,limit:10,standardHeaders:true,legacyHeaders:false,
    message:{message:'Кӯшишҳо зиёданд. Баъдтар такрор кунед.'}});
  async function auth(req,res,next){
    try{
      const token=(req.get('authorization')||'').replace(/^Bearer /,'');
      const customer=await mobileAuth.findByToken(token);
      if(!customer)return res.status(401).json({message:'Аввал ба ҳисоб ворид шавед.'});
      req.customer=customer;next();
    }catch(e){next(e);}
  }
  function route(app){
    app.post('/api/mobile/orders/:id/qr',auth,limiter,async(req,res)=>{
      const id=String(req.params.id||'');
      const order=orders.find(o=>String(o.id)===id&&String(o.customerId)===String(req.customer.id));
      if(!/^[a-f0-9-]{36}$/i.test(id)||!order)
        return res.status(404).json({message:'Фармоиш ёфт нашуд.'});
      if(order.received||['Бекор шуд','Расонида шуд'].includes(order.status))
        return res.status(409).json({message:'Фармоиш анҷом ёфтааст. QR барои тасдиқи нав лозим нест.'});
      const token=crypto.randomBytes(32).toString('hex');
      const backupCode=String(crypto.randomInt(100000,1000000));
      const expiresAt=new Date(Date.now()+15*60*1000).toISOString();
      const now=new Date().toISOString();
      try{
        if(pool())await pool().query(
          'INSERT INTO customer_order_qr(order_id,token_hash,backup_hash,expires_at,consumed_at,updated_at)'+
          ' VALUES($1,$2,$3,$4,NULL,$5) ON CONFLICT(order_id) DO UPDATE SET '+
          'token_hash=EXCLUDED.token_hash,backup_hash=EXCLUDED.backup_hash,'+
          'expires_at=EXCLUDED.expires_at,consumed_at=NULL,updated_at=EXCLUDED.updated_at',
          [id,sha(token),sha(id+':'+backupCode),expiresAt,now]);
        else db.prepare(
          'INSERT INTO customer_order_qr(order_id,token_hash,backup_hash,expires_at,consumed_at,updated_at)'+
          ' VALUES(?,?,?,?,NULL,?) ON CONFLICT(order_id) DO UPDATE SET '+
          'token_hash=excluded.token_hash,backup_hash=excluded.backup_hash,'+
          'expires_at=excluded.expires_at,consumed_at=NULL,updated_at=excluded.updated_at'
        ).run(id,sha(token),sha(id+':'+backupCode),expiresAt,now);
        res.set('Cache-Control','no-store');
        res.json({orderNumber:order.orderNumber,payload:'burger-delivery:v1:'+id+':'+token,
          backupCode,expiresAt,ttlSeconds:900});
      }catch(e){
        console.error('Customer QR issue failed:',e.message);
        res.status(503).json({message:'QR ҳоло дастрас нест. Аз нав кӯшиш кунед.'});
      }
    });
  }
  return {registerRoutes:route};
}
module.exports={initializeCustomerOrderQr,createCustomerOrderQr};
