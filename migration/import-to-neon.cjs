#!/usr/bin/env node
// Local-only, rollback-safe Neon import. NEVER copy DATABASE_URL into GitHub.
const fs=require('node:fs');
const crypto=require('node:crypto');
const {Pool}=require('pg');
const {migratePostgresSchema}=require('../database-schema');
const path=process.argv[2],mode=process.argv[3]||'--dry-run';
if(!path||!['--dry-run','--import'].includes(mode)){
  console.error('Usage: node migration/import-to-neon.cjs BACKUP.json --dry-run|--import');
  process.exit(2);
}
const data=JSON.parse(fs.readFileSync(path,'utf8'));
const uuid=x=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(x||''));
function validate(){
  if(data.format!=='burger-admin-api-backup-v1'||data.origin!=='https://burger-app-919c.onrender.com')
    throw Error('Backup source or format mismatch');
  for(const key of ['products','customers','orders','advertisements','adMedia'])
    if(!Array.isArray(data[key]))throw Error('Missing '+key);
  for(const key of ['products','customers','orders','advertisements']){
    if(data[key].length!==data.counts?.[key])throw Error('Count mismatch '+key);
    const ids=data[key].map(x=>String(x.id||''));
    if(ids.some(id=>!id)||new Set(ids).size!==ids.length)throw Error('Invalid/duplicate '+key+' ID');
  }
  if(Number(data.counts?.paymentsTotal||0)>0)
    throw Error('PAYMENT LEDGER NOT FULLY EXPORTED: exact SQLite backup required before importing.');
  const phones=data.customers.map(c=>c.phone);
  if(new Set(phones).size!==phones.length)throw Error('Duplicate customers.phone');
  for(const c of data.customers)
    if(!uuid(c.id)||typeof c.password!=='string'||!c.password.startsWith('scrypt:'))
      throw Error('Customer password hash is missing; cannot preserve sign-in');
  for(const o of data.orders)
    if(!uuid(o.id)||!Array.isArray(o.items)||!Number.isFinite(Number(o.totalPrice)))
      throw Error('Invalid order id/items/total');
  const nums=data.orders.map(o=>Number(o.orderNumber)).filter(x=>x>0);
  if(new Set(nums).size!==nums.length)throw Error('Duplicate order number');
  for(const ad of data.advertisements){
    const file=String(ad.mediaUrl||'').split('/').pop();
    if(!uuid(ad.id)||!data.adMedia.some(m=>m.filename===file))
      throw Error('Advertisement media missing '+ad.id);
  }
  for(const m of data.adMedia)
    if(!/^[a-f0-9-]{36}\.(jpg|png|webp|gif|mp4|webm)$/i.test(m.filename||'')||
       !/^[a-zA-Z0-9+/]+={0,2}$/.test(m.base64||'')||
       Buffer.from(m.base64,'base64').length>21*1024*1024)
      throw Error('Invalid media');
}
async function main(){
  validate();
  console.log('Verified export counts:',data.counts);
  if(mode==='--dry-run'){
    console.log('DRY RUN PASSED. No database connection or changes made.');
    return;
  }
  if(!process.env.DATABASE_URL)throw Error('Enter DATABASE_URL in local PowerShell, never in repository.');
  const url=new URL(process.env.DATABASE_URL);
  if(!url.hostname.endsWith('.neon.tech')||!url.protocol.startsWith('postgres'))
    throw Error('The connection string must belong to Neon');
  const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:true,max:2,connectionTimeoutMillis:15000});
  try{
    await migratePostgresSchema(pool);
    const db=await pool.connect();
    try{
      await db.query('BEGIN');
      const before=await db.query('SELECT (SELECT count(*) FROM orders) AS orders,'+
        '(SELECT count(*) FROM customers) AS customers,(SELECT count(*) FROM products) AS products,'+
        '(SELECT count(*) FROM advertisements) AS advertisements,(SELECT count(*) FROM payments) AS payments,'+
        '(SELECT count(*) FROM admin_credentials) AS admins,(SELECT count(*) FROM settings) AS settings');
      if(Object.values(before.rows[0]).some(x=>Number(x)>0))
        throw Error('Target Neon database already contains records. Import must target an EMPTY BURGER database.');
      const st=data.settings||{};
      const settings={siteName:st.site?.siteName||'BURGER',logoUrl:st.site?.logoUrl||'',
        instagram:st.social?.instagram||'',whatsapp:st.social?.whatsapp||'',
        telegram:st.social?.telegram||'',payments:st.payments||{},
        sale:st.sale||{active:false,percent:0},delivery:st.delivery||{fee:0,freeDeliveryThreshold:100}};
      await db.query('INSERT INTO settings(key,value) VALUES($1,$2::jsonb)',['app',JSON.stringify(settings)]);
      for(const p of data.products)await db.query(
        'INSERT INTO products(id,name,image,price,category,description,tag) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [p.id,p.name,p.image||'',Number(p.price),p.category||'burgers',p.description||'',p.tag||'']);
      for(const c of data.customers)await db.query(
        'INSERT INTO customers(id,name,phone,address,password,registered_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [c.id,c.name,c.phone,c.address||'',c.password,c.registeredAt||new Date().toISOString(),c.updatedAt||c.registeredAt||new Date().toISOString()]);
      const orderSql='INSERT INTO orders(id,order_number,items,total_price,time,created_at,customer,customer_id,'+
        'payment_method,payment_status,status,received,received_at,archived_at,accepted_at,review,'+
        'payment_id,delivery_fee,discount_amount,cancel_time,cancellation_reason,customer_note) VALUES('+
        '$1,$2,$3::jsonb,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21,$22)';
      for(const o of data.orders){
        const customer=o.customer&&typeof o.customer==='object'?{...o.customer}:null;
        if(customer&&!o.customerId&&o.customerNote&&typeof customer.address==='string'){
          const suffix='\nКомментарий: '+o.customerNote;
          if(customer.address.endsWith(suffix))customer.address=customer.address.slice(0,-suffix.length);
        }
        await db.query(orderSql,[
          o.id,o.orderNumber||null,JSON.stringify(o.items),Number(o.totalPrice),o.time||'',
          o.createdAt||new Date().toISOString(),JSON.stringify(customer),o.customerId||null,
          o.paymentMethod||'cash',o.paymentStatus||'PENDING',o.status||'Нав',
          Boolean(o.received),o.receivedAt||null,o.archivedAt||null,o.acceptedAt||null,
          o.review?JSON.stringify(o.review):null,o.paymentId||null,Number(o.deliveryFee||0),
          Number(o.discountAmount||0),o.cancelTime||null,o.cancellationReason||null,o.customerNote||null
        ]);
        for(const [n,item] of o.items.entries()){
          const qty=Math.max(1,Number(item.quantity)||1),unit=Math.max(0,Number(item.price)||0);
          await db.query('INSERT INTO order_items(id,order_id,line_number,product_id,product_name,quantity,unit_price,line_total) '+
            'VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
            [crypto.randomUUID(),o.id,n,item.id?String(item.id):null,String(item.name||'Маҳсулот'),qty,unit,qty*unit]);
        }
      }
      for(const ad of data.advertisements){
        await db.query('INSERT INTO advertisements(id,title,description,media_filename,media_type,link_url,'+
          'button_text,active,starts_at,expires_at,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
          [ad.id,ad.title,ad.description,ad.mediaUrl.split('/').pop(),ad.mediaType,
           ad.linkUrl||'',ad.buttonText||'Бештар фаҳм',Boolean(ad.active),
           ad.startsAt,ad.expiresAt,ad.createdAt,ad.updatedAt]);
      }
      for(const m of data.adMedia)await db.query(
        'INSERT INTO advertisement_media_blobs(filename,media_type,data) VALUES($1,$2,$3)',
        [m.filename,m.mediaType,Buffer.from(m.base64,'base64')]);
      await db.query("SELECT setval('order_number_seq', GREATEST(COALESCE((SELECT MAX(order_number) FROM orders),1000),1000), true)");
      const verified=await db.query('SELECT (SELECT count(*) FROM customers) AS customers,'+
        '(SELECT count(*) FROM products) AS products,(SELECT count(*) FROM orders) AS orders,'+
        '(SELECT count(*) FROM advertisements) AS advertisements');
      for(const key of ['customers','products','orders','advertisements'])
        if(Number(verified.rows[0][key])!==data.counts[key])throw Error('Post-import check failed for '+key);
      await db.query('COMMIT');
      console.log('Neon import verified:',verified.rows[0]);
      console.log('Recreate your admin login after connecting the updated Render backend.');
      console.log('KEEP the sensitive local backup file until all customer orders are verified.');
    }catch(e){await db.query('ROLLBACK');throw e;}
    finally{db.release();}
  }finally{await pool.end();}
}
main().catch(e=>{console.error('SAFE MIGRATION STOPPED:',e.message);process.exitCode=1;});
