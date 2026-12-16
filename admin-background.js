// Admin-only media. Neon persists the background across Render redeploys.
const multer=require('multer');
const {rateLimit}=require('express-rate-limit');
const MAX_IMAGE=8*1024*1024,MAX_VIDEO=18*1024*1024,DEFAULT_OVERLAY=0,DEFAULT_BLUR=0,DEFAULT_FIT='cover';
const formats={
  'image/jpeg':{kind:'image',valid:b=>b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255},
  'image/png':{kind:'image',valid:b=>b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))},
  'image/webp':{kind:'image',valid:b=>b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'},
  'video/mp4':{kind:'video',valid:b=>b.length>=12&&b.toString('ascii',4,8)==='ftyp'},
  'video/webm':{kind:'video',valid:b=>b.length>=4&&b.subarray(0,4).equals(Buffer.from([26,69,223,163]))}
};
function validateFile(file){
  if(!file||!Buffer.isBuffer(file.buffer)||!file.buffer.length)
    return {error:'Акс ё видеоро интихоб кунед.'};
  const format=formats[file.mimetype];
  if(!format||!format.valid(file.buffer))
    return {error:'Формати файл дуруст нест. JPG, PNG, WebP, MP4 ё WebM иҷозат аст.'};
  const limit=format.kind==='image'?MAX_IMAGE:MAX_VIDEO;
  if(file.size>limit||file.buffer.length>limit)
    return {error:format.kind==='image'?'Акс бояд то 8 МБ бошад.':'Видео бояд то 18 МБ бошад.'};
  return {kind:format.kind,mime:file.mimetype};
}
async function initializeAdminBackground(db,pool){
  if(pool){
    await pool.query(
      'CREATE TABLE IF NOT EXISTS admin_background_media ('+
      'id INTEGER PRIMARY KEY CHECK(id=1),'+
      "mime_type TEXT NOT NULL CHECK(mime_type IN ('image/jpeg','image/png','image/webp','video/mp4','video/webm')),"+
      'content BYTEA NOT NULL,'+
      'overlay DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK(overlay BETWEEN 0 AND 0.85),'+
      'blur_px INTEGER NOT NULL DEFAULT 0 CHECK(blur_px BETWEEN 0 AND 24),'+
      "fit_mode TEXT NOT NULL DEFAULT 'cover' CHECK(fit_mode IN ('cover','contain')),"+
      'updated_at TEXT NOT NULL)');
    await pool.query('ALTER TABLE admin_background_media ADD COLUMN IF NOT EXISTS blur_px INTEGER NOT NULL DEFAULT 0');
    await pool.query("ALTER TABLE admin_background_media ADD COLUMN IF NOT EXISTS fit_mode TEXT NOT NULL DEFAULT 'cover'");
    // Previous releases constrained darkness to 25–85%; allow a completely clear 0% background.
    await pool.query('ALTER TABLE admin_background_media DROP CONSTRAINT IF EXISTS admin_background_media_overlay_check');
    await pool.query('ALTER TABLE admin_background_media ADD CONSTRAINT admin_background_media_overlay_check CHECK(overlay BETWEEN 0 AND 0.85)');
  }else{
    db.exec('CREATE TABLE IF NOT EXISTS admin_background_media ('+
      'id INTEGER PRIMARY KEY CHECK(id=1),mime_type TEXT NOT NULL,'+
      'content BLOB NOT NULL,overlay REAL NOT NULL DEFAULT 0,updated_at TEXT NOT NULL)');
    const existing=db.prepare('PRAGMA table_info(admin_background_media)').all().map(c=>c.name);
    if(!existing.includes('blur_px'))db.exec('ALTER TABLE admin_background_media ADD COLUMN blur_px INTEGER NOT NULL DEFAULT 0');
    if(!existing.includes('fit_mode'))db.exec("ALTER TABLE admin_background_media ADD COLUMN fit_mode TEXT NOT NULL DEFAULT 'cover'");
  }
}
function createAdminBackground({db,pool,requireAdmin}){
  const uploader=multer({
    storage:multer.memoryStorage(),
    limits:{fileSize:MAX_VIDEO,files:1,fields:3,parts:4},
    fileFilter(req,file,cb){cb(null,Boolean(formats[file.mimetype]));}
  }).single('background');
  const limiter=rateLimit({windowMs:600000,limit:10,standardHeaders:true,legacyHeaders:false,
    message:{success:false,message:'Дархост зиёд аст. Баъдтар кӯшиш кунед.'}});
  async function row(includeBytes=false){
    const columns=includeBytes?'mime_type,content,overlay,blur_px,fit_mode,updated_at':'mime_type,overlay,blur_px,fit_mode,updated_at',p=pool();
    return p?(await p.query('SELECT '+columns+' FROM admin_background_media WHERE id=1')).rows[0]||null
      :db.prepare('SELECT '+columns+' FROM admin_background_media WHERE id=1').get()||null;
  }
  function fault(res,error){
    console.error('Admin background error:',error.message);
    return res.status(503).json({success:false,message:'Сабти фон муваққатан дастнорас аст.'});
  }
  function getOpacity(value){
    const n=Number(value);
    return Number.isFinite(n)&&n>=0&&n<=.85?n:null;
  }
  function getBlur(value){
    const n=Number(value);
    return Number.isInteger(n)&&n>=0&&n<=24?n:null;
  }
  function getFit(value){
    return value==='cover'||value==='contain'?value:null;
  }
  function register(app){
    app.get('/api/admin/background',requireAdmin,async(req,res)=>{
      try{
        const b=await row();
        res.set('Cache-Control','private, no-store');
        res.json({success:true,enabled:!!b,
          kind:b?formats[b.mime_type].kind:null,
          overlay:b?Number(b.overlay):DEFAULT_OVERLAY,
          blurPx:b?Number(b.blur_px):DEFAULT_BLUR,
          fitMode:b?b.fit_mode:DEFAULT_FIT,
          url:b?'/api/admin/background/media?v='+encodeURIComponent(b.updated_at):null});
      }catch(e){fault(res,e);}
    });
    app.get('/api/admin/background/media',requireAdmin,async(req,res)=>{
      try{
        const b=await row(true);
        if(!b)return res.status(404).end();
        const bytes=Buffer.from(b.content),length=bytes.length;
        res.set({'Content-Type':b.mime_type,'X-Content-Type-Options':'nosniff',
          'Cache-Control':'private, no-store','Accept-Ranges':'bytes',
          'Content-Disposition':'inline'});
        const range=req.get('range');
        if(range){
          const match=/^bytes=(\d*)-(\d*)$/.exec(range);
          if(!match||(match[1]===''&&match[2]==='')){
            res.set('Content-Range','bytes */'+length);return res.status(416).end();
          }
          let start=match[1]===''?0:Number(match[1]);
          let end=match[2]===''?length-1:Number(match[2]);
          if(match[1]===''){
            const suffix=Number(match[2]);
            start=Math.max(0,length-suffix);end=length-1;
          }
          if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||start>=length){
            res.set('Content-Range','bytes */'+length);return res.status(416).end();
          }
          end=Math.min(end,length-1);
          res.set('Content-Range','bytes '+start+'-'+end+'/'+length);
          res.set('Content-Length',String(end-start+1));
          return res.status(206).send(bytes.subarray(start,end+1));
        }
        res.set('Content-Length',String(length));
        return res.status(200).send(bytes);
      }catch(e){console.error('Admin background media error:',e.message);res.status(503).end();}
    });
    app.post('/api/admin/background',requireAdmin,limiter,(req,res)=>{
      uploader(req,res,async uploadError=>{
        if(uploadError){
          const tooLarge=uploadError.code==='LIMIT_FILE_SIZE';
          return res.status(tooLarge?413:400).json({success:false,
            message:tooLarge?'Файл аз 18 МБ калон аст. Видеоро фишурда кунед.':'Файлро интихоб ё тафтиш кунед.'});
        }
        const check=validateFile(req.file);
        if(check.error)return res.status(400).json({success:false,message:check.error});
        const opacity=getOpacity(req.body.overlay);
        const blur=getBlur(req.body.blurPx===undefined?0:req.body.blurPx);
        const fit=getFit(req.body.fitMode===undefined?DEFAULT_FIT:req.body.fitMode);
        if(opacity===null||blur===null||!fit)return res.status(400).json({success:false,message:'Танзимоти фон нодуруст аст.'});
        const now=new Date().toISOString(),p=pool();
        try{
          if(p)await p.query('INSERT INTO admin_background_media(id,mime_type,content,overlay,blur_px,fit_mode,updated_at)'+
            ' VALUES(1,$1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET mime_type=EXCLUDED.mime_type,'+
            'content=EXCLUDED.content,overlay=EXCLUDED.overlay,blur_px=EXCLUDED.blur_px,'+
            'fit_mode=EXCLUDED.fit_mode,updated_at=EXCLUDED.updated_at',
            [check.mime,req.file.buffer,opacity,blur,fit,now]);
          else db.prepare('INSERT INTO admin_background_media(id,mime_type,content,overlay,blur_px,fit_mode,updated_at)'+
            ' VALUES(1,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET mime_type=excluded.mime_type,'+
            'content=excluded.content,overlay=excluded.overlay,blur_px=excluded.blur_px,'+
            'fit_mode=excluded.fit_mode,updated_at=excluded.updated_at')
            .run(check.mime,req.file.buffer,opacity,blur,fit,now);
          res.json({success:true,kind:check.kind,overlay:opacity,blurPx:blur,fitMode:fit,
            url:'/api/admin/background/media?v='+encodeURIComponent(now)});
        }catch(e){fault(res,e);}
      });
    });
    app.patch('/api/admin/background',requireAdmin,limiter,async(req,res)=>{
      try{
        const previous=await row();
        if(!previous)return res.status(404).json({success:false,message:'Аввал фонро интихоб кунед.'});
        const opacity=getOpacity(req.body?.overlay===undefined?previous.overlay:req.body.overlay);
        const blur=getBlur(req.body?.blurPx===undefined?previous.blur_px:req.body.blurPx);
        const fit=getFit(req.body?.fitMode===undefined?previous.fit_mode:req.body.fitMode);
        if(opacity===null||blur===null||!fit)
          return res.status(400).json({success:false,message:'Тирагӣ 0–85%, хирагӣ 0–24 px ва андозаи тасвирро дуруст интихоб кунед.'});
        const p=pool();
        const changed=p?(await p.query('UPDATE admin_background_media SET overlay=$1,blur_px=$2,fit_mode=$3 WHERE id=1 RETURNING id',
          [opacity,blur,fit])).rowCount
          :db.prepare('UPDATE admin_background_media SET overlay=?,blur_px=?,fit_mode=? WHERE id=1').run(opacity,blur,fit).changes;
        if(!changed)return res.status(404).json({success:false,message:'Аввал фонро интихоб кунед.'});
        res.json({success:true,overlay:opacity,blurPx:blur,fitMode:fit});
      }catch(e){fault(res,e);}
    });
    app.delete('/api/admin/background',requireAdmin,limiter,async(req,res)=>{
      try{
        if(pool())await pool().query('DELETE FROM admin_background_media WHERE id=1');
        else db.prepare('DELETE FROM admin_background_media WHERE id=1').run();
        res.json({success:true,enabled:false});
      }catch(e){fault(res,e);}
    });
  }
  return {register};
}
module.exports={initializeAdminBackground,createAdminBackground,validateFile};
