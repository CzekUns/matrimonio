import test from "node:test";
import assert from "node:assert/strict";
import {mediaRoute} from "../worker/src/media.js";

const origin="https://matrimonio.example";
const user={id:"u-1",role:"guest",display_name:"Test"};
const creds={GOOGLE_CLIENT_ID:"test-client",GOOGLE_CLIENT_SECRET:"test-secret",GOOGLE_REFRESH_TOKEN:"test-refresh",DRIVE_FOLDER_ID:"folder0123456789"};
const makeReq=(path,method="GET",body=null,headers={})=>new Request(origin+path,{
  method,headers:{...(body&&typeof body==="object"&&! (body instanceof Blob)?{"Content-Type":"application/json"}:{}),...headers},
  ...(body?{body:body instanceof Blob?body:JSON.stringify(body)}:{})
});
function fakeDatabase(){
  const posts=new Map(),jobs=new Map();
  const DB={
    prepare(sql){
      let values=[];
      const query={
        bind(...args){values=args;return this;},
        async first(){
          if(sql.startsWith("SELECT COUNT"))return {n:0};
          if(sql.startsWith("SELECT p.id"))return posts.has(values[0])?{...posts.get(values[0]),...jobs.get(values[0])}:null;
          return null;
        },
        async all(){
          if(sql.includes("FROM posts WHERE user_id=?"))return {results:[...posts.values()].filter(p=>p.user_id===values[0]&&p.status==="processing"&&p.original_drive_id)};
          return {results:[]};
        },
        async run(){
          if(sql.startsWith("INSERT INTO posts")){const [id,user_id,kind,caption]=values;posts.set(id,{id,user_id,kind,caption,status:"pending",original_drive_id:null});return {meta:{changes:1}};}
          if(sql.startsWith("INSERT INTO upload_jobs")){const [id,content_type,size_bytes,client_duration_ms]=values;jobs.set(id,{content_type,size_bytes,client_duration_ms});return {meta:{changes:1}};}
          if(sql.startsWith("UPDATE posts SET status='processing'")){
            const p=posts.get(values[0]);if(p?.status!=="pending")return {meta:{changes:0}};
            p.status="processing";return {meta:{changes:1}};
          }
          if(sql.startsWith("UPDATE posts SET original_drive_id")){
            const [fileId,status,id]=values;const p=posts.get(id);p.original_drive_id=fileId;p.status=status;
            return {meta:{changes:1}};
          }
          if(sql.startsWith("UPDATE posts SET status='pending'")){
            const p=posts.get(values[0]);if(p&&!p.original_drive_id)p.status="pending";return {meta:{changes:1}};
          }
          if(sql.startsWith("UPDATE posts SET status='published'")){
            const p=posts.get(values[0]);if(p&&p.status==="processing")p.status="published";return {meta:{changes:1}};
          }
          if(sql.startsWith("UPDATE posts SET status='failed'")){
            posts.get(values[0]).status="failed";return {meta:{changes:1}};
          }
          return {meta:{changes:1}};
        }
      };
      return query;
    },
    batch(queries){return Promise.all(queries.map(q=>q.run()));}
  };
  return {DB,posts,jobs};
}
function mockGoogleFetch(duration){
  const before=globalThis.fetch;
  globalThis.fetch=async (input,opts={})=>{
    const url=String(input);
    if(url==="https://oauth2.googleapis.com/token")return Response.json({access_token:"test-access"});
    if(url.includes("uploadType=resumable"))return new Response("",{status:200,headers:{Location:"https://www.googleapis.com/upload/test-session"}});
    if(url.includes("/upload/test-session")&&opts.method==="PUT")
      return Response.json({id:"google-file-012345",size:String(opts.body.size)},{status:200});
    if(url.includes("alt=media"))return new Response(new Uint8Array([0xff,0xd8,0xff,0x33]),{headers:{"Content-Type":"image/jpeg"}});
    if(url.includes("/drive/v3/files/"))return Response.json({
      id:"google-file-012345",mimeType:"video/webm",size:"64",parents:["folder0123456789"],trashed:false,
      ...(duration?{videoMediaMetadata:{durationMillis:String(duration)}}:{})
    });
    throw Error("Unexpected Google URL "+url);
  };
  return ()=>{globalThis.fetch=before;};
}
test("capabilities stay disabled before independent Drive OAuth is configured",async()=>{
  const result=await mediaRoute(makeReq("/api/uploads/capabilities"),{DB:fakeDatabase().DB},user);
  assert.equal(result.status,200);
  assert.deepEqual((await result.json()).photo,false);
});
test("init fails closed without credentials and rejects overlong video or invalid MIME",async()=>{
  const db=fakeDatabase();
  const r=await mediaRoute(makeReq("/api/uploads/init","POST",{kind:"photo",mime:"image/jpeg",size:100}),{DB:db.DB},user);
  assert.equal(r.status,503);assert.equal(db.posts.size,0);
  const env={DB:db.DB,...creds};
  const tooLong=await mediaRoute(makeReq("/api/uploads/init","POST",{kind:"video",mime:"video/webm",size:100,duration_ms:61000}),env,user);
  assert.equal(tooLong.status,422);
  const invalid=await mediaRoute(makeReq("/api/uploads/init","POST",{kind:"photo",mime:"text/html",size:100}),env,user);
  assert.equal(invalid.status,415);
});
test("photo is saved in Drive, published in D1 and privately proxied",async()=>{
  const restore=mockGoogleFetch(null);
  try{
    const db=fakeDatabase(),env={DB:db.DB,...creds};
    const init=await mediaRoute(makeReq("/api/uploads/init","POST",{kind:"photo",mime:"image/jpeg",size:64,caption:"Un ricordo"}),env,user);
    assert.equal(init.status,201);
    const {id}=await init.json();
    const bytes=new Uint8Array(64);bytes.set([0xff,0xd8,0xff,0xa0]);
    const upload=await mediaRoute(makeReq("/api/uploads/"+id+"/content","POST",
      new Blob([bytes],{type:"image/jpeg"}),{"Content-Type":"image/jpeg","Content-Length":"64"}),env,user);
    assert.equal(upload.status,201,await upload.clone().text());
    assert.equal(db.posts.get(id).status,"published");
    assert.equal(db.posts.get(id).original_drive_id,"google-file-012345");
    const privateMedia=await mediaRoute(makeReq("/api/media/"+id),env,user);
    assert.equal(privateMedia.status,200);
    assert.match(privateMedia.headers.get("Cache-Control"),/no-store/);
    const rejected=await mediaRoute(makeReq("/api/uploads/"+id+"/content","POST",
      new Blob([bytes],{type:"image/jpeg"}),{"Content-Type":"image/jpeg","Content-Length":"64"}),env,user);
    assert.equal(rejected.status,409);
    const second=await mediaRoute(makeReq("/api/uploads/init","POST",{kind:"photo",mime:"image/jpeg",size:64}),env,user);
    const {id:secondId}=await second.json();
    const withoutLength=await mediaRoute(makeReq("/api/uploads/"+secondId+"/content","POST",
      new Blob([bytes],{type:"image/jpeg"}),{"Content-Type":"image/jpeg"}),env,user);
    assert.equal(withoutLength.status,201,"Uploads without explicit Content-Length must still be size-checked and supported");
  }finally{restore();}
});
test("video is not published until Drive confirms duration <=60 seconds",async()=>{
  let restore=mockGoogleFetch(null);
  const db=fakeDatabase(),env={DB:db.DB,...creds};
  try{
    const initial=await mediaRoute(makeReq("/api/uploads/init","POST",{kind:"video",mime:"video/webm",size:64,duration_ms:59900}),env,user);
    const {id}=await initial.json();
    const bytes=new Uint8Array(64);bytes.set([0x1a,0x45,0xdf,0xa3]);
    const upload=await mediaRoute(makeReq("/api/uploads/"+id+"/content","POST",
      new Blob([bytes],{type:"video/webm"}),{"Content-Type":"video/webm","Content-Length":"64"}),env,user);
    assert.equal(upload.status,201,await upload.clone().text());
    assert.equal(db.posts.get(id).status,"processing");
    const waiting=await mediaRoute(makeReq("/api/uploads/"+id+"/finalize","POST",{}),env,user);
    assert.equal(waiting.status,202);
    assert.equal(db.posts.get(id).status,"processing");
    restore();restore=mockGoogleFetch(59900);
    const ready=await mediaRoute(makeReq("/api/uploads/"+id+"/finalize","POST",{}),env,user);
    assert.equal(ready.status,200);
    assert.equal(db.posts.get(id).status,"published");
  }finally{restore();}
});
test("overlong video is rejected even when client claimed 59 seconds",async()=>{
  const restore=mockGoogleFetch(61000);
  try{
    const db=fakeDatabase(),env={DB:db.DB,...creds};
    const r=await mediaRoute(makeReq("/api/uploads/init","POST",{kind:"video",mime:"video/webm",size:64,duration_ms:59000}),env,user);
    const {id}=await r.json();
    const bytes=new Uint8Array(64);bytes.set([0x1a,0x45,0xdf,0xa3]);
    await mediaRoute(makeReq("/api/uploads/"+id+"/content","POST",new Blob([bytes],{type:"video/webm"}),{"Content-Type":"video/webm","Content-Length":"64"}),env,user);
    const fail=await mediaRoute(makeReq("/api/uploads/"+id+"/finalize","POST",{}),env,user);
    assert.equal(fail.status,422);
    assert.equal(db.posts.get(id).status,"failed");
  }finally{restore();}
});
test("guest cannot tamper with another guest's upload",async()=>{
  const db=fakeDatabase(),env={DB:db.DB,...creds};
  const r=await mediaRoute(makeReq("/api/uploads/init","POST",{kind:"photo",mime:"image/jpeg",size:64}),env,user);
  const {id}=await r.json();
  const other=await mediaRoute(makeReq("/api/uploads/"+id+"/status"),env,{id:"other",role:"guest"});
  assert.equal(other.status,403);
});

test("invalid image bytes fail without creating a published post",async()=>{
  const db=fakeDatabase(),env={DB:db.DB,...creds};
  const r=await mediaRoute(makeReq("/api/uploads/init","POST",{kind:"photo",mime:"image/jpeg",size:64}),env,user);
  const {id}=await r.json();
  const invalid=new Blob([new Uint8Array(64)],{type:"image/jpeg"});
  const fail=await mediaRoute(makeReq("/api/uploads/"+id+"/content","POST",invalid,{"Content-Type":"image/jpeg"}),env,user);
  assert.equal(fail.status,502);
  assert.equal(db.posts.get(id).status,"failed");
});
