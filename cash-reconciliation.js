// BURGER cash-on-delivery reconciliation.
// An admin acknowledgement is NOT a bank/payment-provider receipt.
'use strict';
const {rateLimit}=require('express-rate-limit');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

async function initializeCashReconciliation(db,pool) {
  const sql='CREATE TABLE IF NOT EXISTS cash_reconciliations ('+
    'order_id '+(pool?'UUID':'TEXT')+' PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,'+
    'amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),'+
    'confirmed_by TEXT NOT NULL, confirmed_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT \'\')';
  if(pool)await pool.query(sql);
  else db.exec(sql);
}
function createCashReconciliation({db,pool,orders,requireAdmin}) {
  const limiter=rateLimit({windowMs:60000,limit:20,standardHeaders:true,legacyHeaders:false,
    message:{success:false,message:'Кӯшишҳо зиёданд. Баъдтар такрор кунед.'}});
  const moneyCents=n=>{
    const value=Number(n);
    return Number.isFinite(value)&&value>=0&&value<=1000000
      ?Math.round(value*100):null;
  };
  const normalized=row=>row?{
    orderId:String(row.order_id),amount:Number(row.amount_cents)/100,
    confirmedBy:row.confirmed_by,confirmedAt:row.confirmed_at,note:row.note||''
  }:null;
  async function read(id) {
    const p=pool();
    const row=p?(await p.query('SELECT * FROM cash_reconciliations WHERE order_id=$1',[id])).rows[0]:
      db.prepare('SELECT * FROM cash_reconciliations WHERE order_id=?').get(id);
    return normalized(row);
  }
  function register(app) {
    app.get('/api/admin/cash-reconciliation',requireAdmin,async(req,res)=>{
      try{
        const cashOrders=orders.filter(order=>order.paymentMethod==='cash'&&
          ['Расонида шуд'].includes(order.status)).sort((a,b)=>
            Date.parse(b.createdAt||0)-Date.parse(a.createdAt||0)).slice(0,200);
        let confirmations=[];
        const ids=cashOrders.map(order=>String(order.id));
        if(ids.length) {
          if(pool()) {
            confirmations=(await pool().query('SELECT * FROM cash_reconciliations WHERE order_id=ANY($1::uuid[])',[ids])).rows;
          }else {
            const get=db.prepare('SELECT * FROM cash_reconciliations WHERE order_id=?');
            confirmations=ids.map(id=>get.get(id)).filter(Boolean);
          }
        }
        const map=new Map(confirmations.map(row=>[String(row.order_id),normalized(row)]));
        const rows=cashOrders.map(order=>({
          id:order.id,orderNumber:order.orderNumber,createdAt:order.createdAt,
          amount:Number(order.totalPrice||0),
          customerName:order.customer?.name||'Муштарӣ',
          received:Boolean(order.received),
          confirmation:map.get(String(order.id))||null
        }));
        const confirmed=rows.filter(row=>row.confirmation);
        res.set('Cache-Control','no-store');
        res.json({orders:rows,summary:{
          confirmed:confirmed.length,awaiting:rows.length-confirmed.length,
          confirmedAmount:confirmed.reduce((n,row)=>n+row.amount,0),
          awaitingAmount:rows.filter(row=>!row.confirmation).reduce((n,row)=>n+row.amount,0)
        }});
      }catch(error){
        console.error('Cash reconciliation list failed:',error.message);
        res.status(503).json({message:'Маълумоти касса ҳоло дастрас нест.'});
      }
    });
    app.post('/api/admin/cash-reconciliation/:id/confirm',requireAdmin,limiter,async(req,res)=>{
      try{
        const id=String(req.params.id||'');
        if(!UUID.test(id))return res.status(404).json({message:'Фармоиш ёфт нашуд.'});
        const order=orders.find(o=>String(o.id)===id);
        if(!order)return res.status(404).json({message:'Фармоиш ёфт нашуд.'});
        if(order.paymentMethod!=='cash'||order.status!=='Расонида шуд'||!order.received)
          return res.status(409).json({message:'Танҳо фармоиши нақдии расонидашуда ва аз муштарӣ тасдиқшударо ҳисоб кунед.'});
        if(req.body?.confirmed!==true)
          return res.status(400).json({message:'Қабули пули нақдро возеҳ тасдиқ кунед.'});
        const note=req.body?.note??'';
        if(typeof note!=='string'||note.length>200||/[<>\x00-\x1f]/.test(note))
          return res.status(400).json({message:'Эзоҳи касса нодуруст аст.'});
        const amount=moneyCents(order.totalPrice);
        if(amount===null)return res.status(503).json({message:'Маблағи фармоиш дуруст нест.'});
        const actor=String(req.admin?.username||'админ').slice(0,80);
        const timestamp=new Date().toISOString();
        if(pool())await pool().query(
          'INSERT INTO cash_reconciliations(order_id,amount_cents,confirmed_by,confirmed_at,note) '+
          'VALUES($1,$2,$3,$4,$5) ON CONFLICT(order_id) DO NOTHING',
          [id,amount,actor,timestamp,note.trim()]);
        else db.prepare('INSERT OR IGNORE INTO cash_reconciliations(order_id,amount_cents,confirmed_by,confirmed_at,note) VALUES(?,?,?,?,?)')
          .run(id,amount,actor,timestamp,note.trim());
        res.set('Cache-Control','no-store');
        res.json({success:true,confirmation:await read(id)});
      }catch(error){
        console.error('Cash confirmation failed:',error.message);
        res.status(503).json({message:'Тасдиқи касса сабт нашуд.'});
      }
    });
  }
  return {register};
}
module.exports={createCashReconciliation,initializeCashReconciliation};
