/*
 * Media upload workflow (Google Drive originals, private same-origin delivery).
 * No credentials are ever returned to the browser. Wistia remains optional.
 */
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{
  "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"
}});
const error=(message,status=400)=>json({error:message},status);
const LIMITS={photo:12*1024*1024,video:25*1024*1024};
const TYPES={photo:new Set(["image/jpeg"]),video:new Set(["video/webm","video/mp4"])};
const driveReady=env=>Boolean(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.GOOGLE_REFRESH_TOKEN&&env.DRIVE_FOLDER_ID);
const mediaIdPattern=/^\/api\/(?:uploads|media)\/([a-f0-9-]{36})(?:\/(content|finalize|status))?$/;
const quotedId=id=>encodeURIComponent(id);
const isSafeId=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{10,256}$/.test(value);

async function googleToken(env){
  const res=await fetch("https://oauth2.googleapis.com/token",{
    method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,
      refresh_token:env.GOOGLE_REFRESH_TOKEN,grant_type:"refresh_token"})
  });
  if(!res.ok)throw Error("Drive OAuth refresh failed (HTTP "+res.status+")");
  const data=await res.json();
  if(!data.access_token)throw Error("Drive OAuth access token missing");
  return data.access_token;
}
async function boundedBlob(req,expected,max){
  const announcedHeader=req.headers.get("Content-Length");
  if(announcedHeader!==null){
    const announced=Number(announcedHeader);
    if(!Number.isSafeInteger(announced)||announced!==expected||announced>max)
      throw Error("Dimensione file non valida");
  }
  if(!req.body)throw Error("File mancante");
  const reader=req.body.getReader(), chunks=[];
  let total=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>max||total>expected){await reader.cancel();throw Error("File troppo grande");}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  if(total!==expected)throw Error("Dimensione file diversa da quella dichiarata");
  return new Blob(chunks);
}
async function hasSignature(blob,mime){
  const bytes=new Uint8Array(await blob.slice(0,16).arrayBuffer());
  if(mime==="image/jpeg")return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  if(mime==="video/webm")return bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3;
  if(mime==="video/mp4")return String.fromCharCode(...bytes.slice(4,8))==="ftyp";
  return false;
}
async function createInDrive(env,post,bytes){
  const token=await googleToken(env);
  const extension={"image/jpeg":"jpg","video/webm":"webm","video/mp4":"mp4"}[post.content_type];
  const meta={name:"matrimonio-"+post.id+"."+extension,mimeType:post.content_type,
    parents:[env.DRIVE_FOLDER_ID],description:"Originale privato acquisito dalla webapp Matrimonio"};
  const init=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,parents,videoMediaMetadata",{
    method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json; charset=utf-8",
      "X-Upload-Content-Type":post.content_type,"X-Upload-Content-Length":String(post.size_bytes)},
    body:JSON.stringify(meta)
  });
  if(!init.ok)throw Error("Drive upload session failed (HTTP "+init.status+")");
  const location=init.headers.get("Location");
  if(!location||new URL(location).origin!=="https://www.googleapis.com")
    throw Error("Drive returned an unexpected upload session URL");
  const upload=await fetch(location,{method:"PUT",headers:{"Content-Type":post.content_type,
    "Content-Length":String(post.size_bytes)},body:bytes});
  if(!upload.ok)throw Error("Drive media upload failed (HTTP "+upload.status+")");
  const file=await upload.json();
  if(!isSafeId(file.id)||String(file.size)!==String(post.size_bytes))
    throw Error("Drive file ID or size did not match the confirmed upload");
  return file.id;
}
async function readFileMeta(env,id){
  const token=await googleToken(env);
  const res=await fetch("https://www.googleapis.com/drive/v3/files/"+quotedId(id)+
    "?fields=id,mimeType,size,parents,trashed,videoMediaMetadata",{
    headers:{Authorization:"Bearer "+token}});
  if(!res.ok)throw Error("Drive metadata failed (HTTP "+res.status+")");
  return res.json();
}
async function serveMedia(request,env,post){
  if(!driveReady(env))return error("Archivio temporaneamente non disponibile",503);
  const token=await googleToken(env);
  const range=request.headers.get("Range");
  if(range&&!/^bytes=\d+-\d*$/.test(range))return error("Intervallo media non valido",416);
  const headers={Authorization:"Bearer "+token};
  if(range)headers.Range=range;
  const res=await fetch("https://www.googleapis.com/drive/v3/files/"+quotedId(post.original_drive_id)+"?alt=media",{
    headers,redirect:"manual"
  });
  if(![200,206].includes(res.status))return error("Impossibile leggere il file privato",502);
  const output=new Headers({"Content-Type":post.content_type,"Cache-Control":"private, no-store",
    "X-Content-Type-Options":"nosniff","Content-Disposition":"inline"});
  for(const name of ["Content-Range","Content-Length","Accept-Ranges"])
    if(res.headers.has(name))output.set(name,res.headers.get(name));
  return new Response(res.body,{status:res.status,headers:output});
}
async function requestJson(req){
  if(Number(req.headers.get("Content-Length")||0)>4096)throw Error("Dati troppo grandi");
  const body=await req.text();if(body.length>4096)throw Error("Dati troppo grandi");
  try{return JSON.parse(body);}catch{throw Error("JSON non valido");}
}
export async function mediaRoute(req,env,user){
  const url=new URL(req.url),path=url.pathname,method=req.method.toUpperCase();
  if(path==="/api/uploads/capabilities"&&method==="GET")
    return json({photo:driveReady(env),video:driveReady(env),audio:false,
      destination:driveReady(env)?"google-drive":"not-connected",video_verification:"drive-metadata"});
  if(path==="/api/uploads/mine"&&method==="GET"){
    const rows=await env.DB.prepare("SELECT id,kind,status FROM posts WHERE user_id=? AND status='processing' AND original_drive_id IS NOT NULL ORDER BY created_at DESC LIMIT 5")
      .bind(user.id).all();
    return json({uploads:rows.results||[]});
  }
  if(path==="/api/uploads/init"&&method==="POST"){
    if(!driveReady(env))return error("Archivio Drive non ancora collegato. Nessun contenuto è stato salvato.",503);
    const body=await requestJson(req);
    const kind=body.kind,mime=String(body.mime||"").split(";")[0].toLowerCase().trim();
    const size=Number(body.size),caption=String(body.caption||"").trim();
    if(!TYPES[kind]?.has(mime))return error("Formato foto/video non supportato",415);
    if(!Number.isSafeInteger(size)||size<64||size>LIMITS[kind])return error("Dimensione del ricordo non consentita",413);
    if(caption.length>280)return error("Didascalia troppo lunga",400);
    const duration=kind==="video"?Number(body.duration_ms):null;
    if(kind==="video"&&(!Number.isInteger(duration)||duration<1||duration>60000))
      return error("Il video deve avere durata massima di 60 secondi",422);
    const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE user_id=? AND status IN ('pending','processing') AND created_at>=datetime('now','-1 hour')")
      .bind(user.id).first();
    if((count?.n||0)>=5)return error("Hai già cinque caricamenti in preparazione",429);
    const id=crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO posts(id,user_id,kind,caption,status) VALUES(?,?,?,?,'pending')")
        .bind(id,user.id,kind,caption),
      env.DB.prepare("INSERT INTO upload_jobs(id,content_type,size_bytes,client_duration_ms) VALUES(?,?,?,?)")
        .bind(id,mime,size,duration)
    ]);
    return json({id,status:"pending",upload_url:"/api/uploads/"+id+"/content"},201);
  }
  const match=mediaIdPattern.exec(path);if(!match)return null;
  const id=match[1],action=match[2];
  const post=await env.DB.prepare("SELECT p.id,p.user_id,p.kind,p.status,p.original_drive_id,j.content_type,j.size_bytes,j.client_duration_ms FROM posts p JOIN upload_jobs j ON j.id=p.id WHERE p.id=?").bind(id).first();
  if(!post)return error("Ricordo inesistente",404);
  if(path.startsWith("/api/media/")){
    if(method!=="GET")return error("Metodo non consentito",405);
    if(post.status!=="published"||!post.original_drive_id)return error("Ricordo non disponibile",404);
    return serveMedia(req,env,post);
  }
  if(post.user_id!==user.id&&!["organizer","helper"].includes(user.role))return error("Non autorizzato",403);
  if(action==="status"&&method==="GET")return json({id,status:post.status,kind:post.kind});
  if(action==="content"&&method==="POST"){
    if(!driveReady(env))return error("Archivio Drive non disponibile",503);
    if(post.status!=="pending")return error("Caricamento già avviato o completato",409);
    const actualType=String(req.headers.get("Content-Type")||"").split(";")[0].trim();
    if(actualType!==post.content_type)return error("Tipo file diverso da quello dichiarato",415);
    const locked=await env.DB.prepare("UPDATE posts SET status='processing' WHERE id=? AND status='pending'")
      .bind(id).run();
    if(locked.meta?.changes!==1)return error("Caricamento già in corso",409);
    try{
      const data=await boundedBlob(req,post.size_bytes,LIMITS[post.kind]);
      if(!await hasSignature(data,post.content_type))throw Error("Il contenuto non corrisponde al formato dichiarato");
      const driveId=await createInDrive(env,post,data);
      const status=post.kind==="photo"?"published":"processing";
      await env.DB.batch([
        env.DB.prepare("UPDATE posts SET original_drive_id=?,status=? WHERE id=?")
          .bind(driveId,status,id),
        env.DB.prepare("UPDATE upload_jobs SET uploaded_at=CURRENT_TIMESTAMP WHERE id=?").bind(id)
      ]);
      return json({id,status,saved_in_drive:true,needs_verification:post.kind==="video"},201);
    }catch(e){
      console.error("Media upload error:",e?.message);
      await env.DB.prepare("UPDATE posts SET status='failed' WHERE id=? AND original_drive_id IS NULL")
        .bind(id).run();
      return error("Salvataggio non confermato. Riprova il caricamento.",502);
    }
  }
  if(action==="finalize"&&method==="POST"){
    if(post.kind!=="video"||post.status!=="processing"||!post.original_drive_id)
      return error("Il video non è pronto per la verifica",409);
    if(!driveReady(env))return error("Archivio Drive non disponibile",503);
    try{
      const meta=await readFileMeta(env,post.original_drive_id);
      if(meta.id!==post.original_drive_id||meta.trashed||meta.mimeType!==post.content_type||
        String(meta.size)!==String(post.size_bytes)||!meta.parents?.includes(env.DRIVE_FOLDER_ID))
        return error("Conferma del file Drive non riuscita",502);
      const millis=Number(meta.videoMediaMetadata?.durationMillis);
      if(!Number.isFinite(millis)||millis<=0)
        return json({id,status:"processing",message:"Drive sta ancora verificando la durata del video"},202);
      if(millis>60000){
        await env.DB.prepare("UPDATE posts SET status='failed' WHERE id=? AND status='processing'").bind(id).run();
        return error("Video superiore a 60 secondi: non pubblicato",422);
      }
      await env.DB.prepare("UPDATE posts SET status='published' WHERE id=? AND status='processing'").bind(id).run();
      return json({id,status:"published",duration_ms:millis});
    }catch(e){
      console.error("Media verify error:",e?.message);
      return error("Verifica durata temporaneamente non disponibile",502);
    }
  }
  return error("Endpoint non supportato",405);
}
