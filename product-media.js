'use strict';
// Admin-only image upload for product catalog. Stored in PostgreSQL so it
// survives Render's ephemeral filesystem. Never accepts SVG or HTML uploads.
const crypto=require('node:crypto');
const multer=require('multer');
const MAX_IMAGE_SIZE=8*1024*1024;
const types={
  'image/jpeg':{extension:'jpg',valid:b=>b.length>3&&b[0]===255&&b[1]===216&&b[2]===255},
  'image/png':{extension:'png',valid:b=>b.length>8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))},
  'image/webp':{extension:'webp',valid:b=>b.length>12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'},
  'image/gif':{extension:'gif',valid:b=>b.length>6&&/^GIF8[79]a$/.test(b.toString('ascii',0,6))}
};
function verifyImage(file){
  if(!file||!Buffer.isBuffer(file.buffer)||file.size>MAX_IMAGE_SIZE||file.size<12)return null;
  const type=types[file.mimetype];
  if(!type||!type.valid(file.buffer))return null;
  return {extension:type.extension,mimeType:file.mimetype};
}
function normalizeMediaUrl(input,{allowHttp=false}={}){
  if(typeof input!=='string')return '';
  const value=input.trim();
  if(!value||value.length>2048)return '';
  if(/^\/media\/products\/[a-f0-9-]{36}\.(?:jpe?g|png|webp|gif)$/i.test(value))
    return value;
  try{
    const u=new URL(value);
    if((u.protocol!=='https:'&&!(allowHttp&&u.protocol==='http:'))||
      !u.hostname||u.username||u.password)return '';
    // Convert common public share links to direct images when possible.
    if(u.hostname==='drive.google.com'){
      const match=/^\/file\/d\/([\w-]+)/.exec(u.pathname);
      const id=match?.[1]||u.searchParams.get('id');
      if(id&&/^[\w-]{10,}$/.test(id))return 'https://drive.google.com/uc?export=view&id='+id;
    }
    if(u.hostname==='www.dropbox.com'||u.hostname==='dropbox.com'){
      u.searchParams.delete('dl');u.searchParams.set('raw','1');
      return u.toString();
    }
    return u.toString();
  }catch{return '';}
}
async function initializeProductMediaSchema(db,pool){
  const ddl='CREATE TABLE IF NOT EXISTS burger_product_media('+
    'filename TEXT PRIMARY KEY,mime_type TEXT NOT NULL,data BYTEA NOT NULL,'+
    'created_at TEXT NOT NULL)';
  if(pool)await pool.query(ddl);
  else db.exec(ddl.replace('BYTEA','BLOB'));
}
function createProductMedia({db,pool,requireAdmin}){
  const uploader=multer({storage:multer.memoryStorage(),
    limits:{fileSize:MAX_IMAGE_SIZE,files:1,parts:3},
    fileFilter(req,file,callback){
      if(!types[file.mimetype])return callback(new Error('Танҳо JPG, PNG, WebP ё GIF иҷозат аст.'));
      callback(null,true);
    }
  }).single('image');
  const fail=(res,err)=>res.status(400).json({success:false,message:err.code==='LIMIT_FILE_SIZE'
    ?'Акс бояд аз 8 МБ хурд бошад.':err.message});
  function register(app){
    app.post('/api/admin/products/image',requireAdmin,(req,res,next)=>{
      uploader(req,res,err=>err?fail(res,err):next());
    },async(req,res)=>{
      const accepted=verifyImage(req.file);
      if(!accepted)return res.status(400).json({success:false,message:'Файл ё имзои JPG/PNG/WebP/GIF нодуруст аст.'});
      const filename=crypto.randomUUID()+'.'+accepted.extension;
      const stamp=new Date().toISOString();
      try{
        const p=pool();
        if(p)await p.query('INSERT INTO burger_product_media(filename,mime_type,data,created_at) VALUES($1,$2,$3,$4)',
          [filename,accepted.mimeType,req.file.buffer,stamp]);
        else db.prepare('INSERT INTO burger_product_media(filename,mime_type,data,created_at) VALUES(?,?,?,?)')
          .run(filename,accepted.mimeType,req.file.buffer,stamp);
        res.set('Cache-Control','no-store');
        return res.status(201).json({success:true,url:'/media/products/'+filename});
      }catch(error){
        console.error('Product image upload failed:',error.message);
        return res.status(503).json({success:false,message:'Акс дар база сабт нашуд.'});
      }
    });
    app.get('/media/products/:filename',async(req,res)=>{
      const filename=String(req.params.filename||'');
      if(!/^[a-f0-9-]{36}\.(?:jpg|png|webp|gif)$/i.test(filename))return res.status(404).end();
      try{
        const p=pool();
        const row=p?(await p.query('SELECT mime_type,data FROM burger_product_media WHERE filename=$1',[filename])).rows[0]:
          db.prepare('SELECT mime_type,data FROM burger_product_media WHERE filename=?').get(filename);
        if(!row)return res.status(404).end();
        res.set({'Content-Type':row.mime_type,'Cache-Control':'public, max-age=86400, immutable',
          'X-Content-Type-Options':'nosniff'});
        return res.send(row.data);
      }catch(error){
        console.error('Product media read failed:',error.message);
        return res.status(503).end();
      }
    });
  }
  return {register};
}
module.exports={MAX_IMAGE_SIZE,verifyImage,normalizeMediaUrl,initializeProductMediaSchema,createProductMedia};
