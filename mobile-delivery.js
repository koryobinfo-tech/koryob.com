// Точка доставки доступна владельцу заказа, администратору и назначенному курьеру в пути.
const {rateLimit}=require('express-rate-limit');
const err=(status,message)=>Object.assign(new Error(message),{status});
const MAX_LOCATION_AGE=2*60*1000; // Срок актуальности координат старых APK.
const validId=id=>/^[a-f0-9-]{36}$/.test(String(id||''));
const validPoint=p=>p && typeof p.latitude==='number' && Number.isFinite(p.latitude) && Math.abs(p.latitude)<=90 &&
  typeof p.longitude==='number' && Number.isFinite(p.longitude) && Math.abs(p.longitude)<=180 &&
  typeof p.accuracy==='number' && Number.isFinite(p.accuracy) && p.accuracy>=0 && p.accuracy<=5000;
async function initializeMobileDeliverySchema(db,pool){
  const sql='CREATE TABLE IF NOT EXISTS mobile_order_locations('+
    'order_id '+(pool?'UUID':'TEXT')+' PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,'+
    'customer_id TEXT NOT NULL, latitude DOUBLE PRECISION NOT NULL,'+
    'longitude DOUBLE PRECISION NOT NULL, accuracy DOUBLE PRECISION NOT NULL, updated_at TEXT NOT NULL)';
  if(pool){
    await pool.query(sql);
    await pool.query('ALTER TABLE mobile_order_locations ADD COLUMN IF NOT EXISTS fixed BOOLEAN NOT NULL DEFAULT FALSE');
  }else{
    db.exec(sql);
    if(!db.prepare('PRAGMA table_info(mobile_order_locations)').all().some(column=>column.name==='fixed'))
      db.exec('ALTER TABLE mobile_order_locations ADD COLUMN fixed INTEGER NOT NULL DEFAULT 0');
  }
}
function createMobileDelivery(context){
  const pool=()=>context.pool();
  const orderOf=(customer,id)=>context.orders.find(o=>String(o.id)===String(id)&&String(o.customerId)===String(customer.id));
  async function clearLocation(id){
    if(pool()) await pool().query('DELETE FROM mobile_order_locations WHERE order_id=$1',[id]);
    else context.db.prepare('DELETE FROM mobile_order_locations WHERE order_id=?').run(id);
  }
  function visiblePoint(row){
    if(!row || (!row.fixed && Date.parse(row.updated_at)<=Date.now()-MAX_LOCATION_AGE))return null;
    return {latitude:Number(row.latitude),longitude:Number(row.longitude),
      accuracy:Number(row.accuracy),updatedAt:row.updated_at};
  }
  async function deliveryPoint(id,customerId){
    const pg=pool();
    const sql="SELECT p.* FROM mobile_order_locations p JOIN orders o ON o.id=p.order_id "+
      "WHERE NOT COALESCE(o.received,FALSE) AND o.status NOT IN ('Бекор шуд','Расонида шуд') AND ";
    const row=pg?(await pg.query(sql+'p.order_id=$1 AND p.customer_id=$2',[id,String(customerId)])).rows[0]:
      context.db.prepare(sql+'p.order_id=? AND p.customer_id=?').get(id,String(customerId));
    return visiblePoint(row);
  }
  async function adminLocationMap(){
    const pg=pool();
    const query="SELECT p.* FROM mobile_order_locations p JOIN orders o ON o.id=p.order_id "+
      "WHERE NOT COALESCE(o.received,FALSE) AND o.status NOT IN ('Бекор шуд','Расонида шуд')";
    const rows=pg?(await pg.query(query)).rows:context.db.prepare(query).all();
    return new Map(rows.map(row=>[String(row.order_id),visiblePoint(row)]).filter(([,point])=>point));
  }
  const auth=async(req,res,next)=>{
    try{
      const token=(req.get('Authorization')||'').replace(/^Bearer /,'');
      const customer=await context.mobileAuth.findByToken(token);
      if(!customer)return res.status(401).json({message:'Барои идома ба ҳисоб ворид шавед.'});
      req.mobileCustomer=customer; next();
    }catch(e){next(e);}
  };
  const limiter=rateLimit({windowMs:60000,limit:60,standardHeaders:true,legacyHeaders:false,
    message:{message:'Дархостҳо зиёданд. Баъдтар кӯшиш кунед.'}});
  function registerRoutes(app){
    const find=req=>validId(req.params.id)?orderOf(req.mobileCustomer,req.params.id):null;
    app.get('/api/mobile/orders/:id',auth,async(req,res)=>{
      const order=find(req);
      if(!order)return res.status(404).json({message:'Фармоиш ёфт нашуд.'});
      res.set('Cache-Control','private, no-store');
      const point=order.received||['Бекор шуд','Расонида шуд'].includes(order.status)
        ?null:await deliveryPoint(order.id,req.mobileCustomer.id);
      res.json({deliveryPoint:point,order:{
        id:order.id,orderNumber:order.orderNumber,status:order.status,
        totalPrice:order.totalPrice,received:Boolean(order.received),
        review:order.review||null,createdAt:order.createdAt,
        customer:{name:order.customer?.name||req.mobileCustomer.name,
          address:order.customer?.address||req.mobileCustomer.address},
        items:(Array.isArray(order.items)?order.items:[]).map(item=>({
          name:item.name||'Маҳсулот',quantity:Number(item.quantity)||1,
          price:Number(item.price)||0
        })),
        deliveryFee:Number(order.deliveryFee||0),
        paymentMethod:order.paymentMethod||'cash',
        paymentStatus:order.paymentStatus||null,
        cancelTime:order.cancelTime||null,
        cancellationReason:order.cancellationReason||null,
        customerNote:order.customerNote||''
      }});
    });
    // Customer cancellation is restricted to the pre-preparation window.
    // The owner is resolved from the Bearer token; request bodies cannot choose an owner.
    app.post('/api/mobile/orders/:id/cancel',auth,limiter,async(req,res,next)=>{
      try{
        const order=find(req);
        if(!order)throw err(404,'Фармоиш ёфт нашуд.');
        if(order.status==='Бекор шуд')
          return res.json({success:true,alreadyCancelled:true,order:{
            id:order.id,orderNumber:order.orderNumber,status:order.status,
            cancelTime:order.cancelTime||null,cancellationReason:order.cancellationReason||null
          }});
        const reasons=['Дигар намехоҳам','Хато фармоиш додам','Суроға нодуруст аст','Сабаби дигар'];
        const reason=req.body?.reason===undefined?reasons[0]:req.body.reason;
        if(typeof reason!=='string'||!reasons.includes(reason))
          throw err(400,'Сабаби бекоркуниро интихоб кунед.');
        if(order.received||!['Нав','Қабул шуд'].includes(order.status))
          throw err(409,'Фармоиш аллакай дар тайёркунӣ ё расонидан аст. Ба админ муроҷиат кунед.');
        if(order.paymentMethod!=='cash'||/^(PAID|SUCCEEDED|COMPLETED|REFUNDED)$/i.test(String(order.paymentStatus||'')))
          throw err(409,'Барои фармоиши пардохтшуда ё ғайринақдӣ ба админ муроҷиат кунед.');
        const previous={status:order.status,cancelTime:order.cancelTime,
          cancellationReason:order.cancellationReason};
        order.status='Бекор шуд';
        order.cancelTime=new Date().toISOString();
        order.cancellationReason=reason+' (муштарӣ)';
        try{await context.saveOrders();}
        catch(error){
          Object.assign(order,previous);
          throw error;
        }
        try{await clearLocation(order.id);}
        catch(error){console.error('Cancel order location cleanup failed:',error.message);}
        res.json({success:true,order:{
          id:order.id,orderNumber:order.orderNumber,status:order.status,
          cancelTime:order.cancelTime,cancellationReason:order.cancellationReason,
          received:false
        }});
      }catch(error){next(error);}
    });
    app.post('/api/mobile/orders/:id/location',auth,limiter,async(req,res,next)=>{
      try{
        const order=find(req);
        if(!order)throw err(404,'Фармоиш ёфт нашуд.');
        if(order.received||['Бекор шуд','Расонида шуд'].includes(order.status))
          throw err(409,'Фармоиш анҷом ёфтааст.');
        if(!validPoint(req.body))throw err(400,'Ҷойгиршавӣ нодуруст аст.');
        const {latitude,longitude,accuracy}=req.body, now=new Date().toISOString();
        const fixed=req.body.kind==='delivery';
        const params=[order.id,String(req.mobileCustomer.id),latitude,longitude,accuracy,now];
        const columns='(order_id,customer_id,latitude,longitude,accuracy,updated_at,fixed)';
        const upsert=' ON CONFLICT(order_id) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,'+
          'accuracy=excluded.accuracy,updated_at=excluded.updated_at,fixed=excluded.fixed '+
          'WHERE NOT mobile_order_locations.fixed OR excluded.fixed';
        const allowed=" AND NOT COALESCE(received,FALSE) AND status NOT IN ('Бекор шуд','Расонида шуд')";
        const pg=pool();
        const saved=pg?(await pg.query('INSERT INTO mobile_order_locations'+columns+
          ' SELECT id,$2::text,$3,$4,$5,$6,$7 FROM orders WHERE id=$1 AND customer_id=$2'+allowed+' FOR SHARE'+upsert,
          [...params,fixed])).rowCount:
          context.db.prepare('INSERT INTO mobile_order_locations'+columns+
          ' SELECT id,?,?,?,?,?,? FROM orders WHERE id=? AND customer_id=?'+allowed+upsert)
          .run(...params.slice(1),Number(fixed),order.id,params[1]).changes;
        if(!saved&&fixed)throw err(409,'Фармоиш анҷом ёфтааст.');
        res.json({success:true,updatedAt:now});
      }catch(e){next(e);}
    });
    app.delete('/api/mobile/orders/:id/location',auth,limiter,async(req,res,next)=>{
      try{const order=find(req);if(!order)throw err(404,'Фармоиш ёфт нашуд.');
        await clearLocation(order.id);res.json({success:true});}catch(e){next(e);}
    });
    app.patch('/api/mobile/orders/:id/received',auth,limiter,async(req,res,next)=>{
      try{
        const order=find(req);
        if(!order)throw err(404,'Фармоиш ёфт нашуд.');
        if(order.status!=='Расонида шуд'&&!order.received)throw err(409,'Аввал курьер расонидани фармоишро тасдиқ кунад.');
        if(!order.received){
          order.received=true;order.receivedAt=new Date().toISOString();order.archivedAt=order.receivedAt;
          try{await context.saveOrders();}catch(e){order.received=false;order.receivedAt=null;order.archivedAt=null;throw e;}
        }
        await clearLocation(order.id);
        res.json({success:true,order:{id:order.id,orderNumber:order.orderNumber,status:order.status,
          received:true,totalPrice:order.totalPrice,review:order.review||null}});
      }catch(e){next(e);}
    });
    app.post('/api/mobile/orders/:id/review',auth,limiter,async(req,res,next)=>{
      try{
        const order=find(req);if(!order)throw err(404,'Фармоиш ёфт нашуд.');
        if(!order.received||order.status!=='Расонида шуд')throw err(409,'Аввал гирифтани фармоишро тасдиқ кунед.');
        if(order.review)throw err(409,'Барои ин фармоиш отзыв аллакай сабт шудааст.');
        const {rating,recommended,comment}=req.body||{};
        if(!Number.isInteger(rating)||rating<1||rating>5||typeof recommended!=='boolean'||
          typeof comment!=='string'||comment.trim().length<3||comment.trim().length>1000||/[<>\x00-\x1f]/.test(comment))
          throw err(400,'Аз 1 то 5 ситора, тавсия ва матни отзывро дуруст пур кунед.');
        const review={rating,recommended,comment:comment.trim(),createdAt:new Date().toISOString()};
        order.review=review;
        try{await context.saveOrders();}catch(e){order.review=null;throw e;}
        res.status(201).json({success:true,review});
      }catch(e){next(e);}
    });
    app.use('/api/mobile/orders',(e,req,res,next)=>{
      if(!e.status)console.error('Mobile delivery error:',e.message);
      res.status(e.status||503).json({message:e.status?e.message:'Хатои сервер. Баъдтар кӯшиш кунед.'});
    });
  }
  return {registerRoutes,adminLocationMap,deliveryPoint,clearLocation};
}
module.exports={createMobileDelivery,initializeMobileDeliverySchema};
