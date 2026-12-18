import {DatabaseSync} from "node:sqlite";
import assert from "node:assert/strict";
import worker from "./worker.mjs";

const db = new DatabaseSync(":memory:");
const env = {BOT_NAME:"studio_bot",ADMIN_ID:"777",JOB_SECRET:"test",HOOK_SECRET:"hook",
  REPO:"demo/tendies-library",DISPATCH_TOKEN:"pat",BOT_TOKEN:"bot",
  DB:{
    prepare(sql) {
      const q=()=>db.prepare(sql);
      let params=[];
      return {
        bind(...args){params=args;return this;},
        first(){return q().get(...params);},
        all(){return {results:q().all(...params)};},
        run(){return {meta:q().run(...params)};}
      };
    },
    batch(queries){queries.forEach(q=>q.run());}
  }
};
const messages=[], dispatch=[];
let fail=false,blocked="";
globalThis.fetch=async (url,opts)=>{
  if(url.startsWith("https://api.telegram.org/")){
    messages.push(JSON.parse(opts.body));
    if (String(messages.at(-1).chat_id)===blocked) return Response.json({ok:false},{status:403});
    return Response.json({ok:true});
  }
  if(url.startsWith("https://api.github.com/")){
    assert.equal(opts.headers.Authorization,"Bearer pat");
    if(fail)return new Response(null,{status:403});
    dispatch.push(JSON.parse(opts.body));
    return new Response(null,{status:204});
  }
  assert.match(url,/^https:\/\/github.com\/demo\/tendies-library\/releases\/download\/art-[a-f0-9]{24}\/preview.mp4$/);
  assert.equal(opts.headers.Range,"bytes=0-1");
  assert.equal(opts.headers.Authorization,undefined);
  return new Response("AB",{status:206,headers:{"Content-Range":"bytes 0-1/22"}});
};
const call=(path,body,headers={})=>worker.fetch(new Request("https://test.invalid/"+path,{
  method:body?"POST":"GET",body:JSON.stringify(body),headers
}),env);
const job=(action,id)=>call("job",{action,id},{Authorization:"Bearer test"});
const tg=body=>call("telegram",body,{"X-Telegram-Bot-Api-Secret-Token":"hook"});
const send=(data,uid=123)=>tg({message:{chat:{id:uid,type:"private"},from:{id:uid},...data}});
const click=(id,action,uid=777)=>tg({callback_query:{id:"test",data:action+":"+id,from:{id:uid},message:{chat:{id:uid},message_id:21}}});
const items=async()=> (await (await call("catalog.json")).json()).items;
async function propose() {
  const post={document:{file_id:"abc",file_name:"cool.tendies",file_size:1000},
    caption:"Ночь\n@art\n#человекпаук #город"};
  await send(post);
  await send(post);
  await send({video:{file_id:"xyz",file_size:128,mime_type:"video/mp4"}});
  return db.prepare("SELECT id FROM jobs WHERE state='pending'").get().id;
}
assert.equal((await call("telegram",{})).status,404);
assert.equal((await call("job",{action:"init"})).status,404);
assert.equal((await job("init")).status,200);
await send({text:"/id"});
assert.equal(messages.at(-1).text,"123");
await send({document:{file_size:20000000}});
assert.equal(messages.at(-1).text,"До 19 МБ на файл.");
const key=await propose();
assert.equal(messages.at(-2).chat_id,"777");
assert.equal((await call(key+"/preview.mp4")).status,404);
await click(key,"yes",123);
assert.equal(dispatch.length,0);
fail=true;
await click(key,"yes");
fail=false;
await click(key,"yes");
await click(key,"yes");
assert.deepEqual(dispatch,[{ref:"main",inputs:{job:key}}]);
assert.deepEqual(await items(),[]);
assert.deepEqual(await (await job("read",key)).json(),{state:"queued",doc:"abc",video:"xyz"});
await job("failed",key);
assert.deepEqual(await items(),[]);
await click(key,"yes");
await job("done",key);
const [item]=await items();
assert.deepEqual(Object.keys(item).sort(),["author","author_id","id","tags","title"]);
const video=await call(key+"/preview.mp4",undefined,{Range:"bytes=0-1"});
assert.equal(video.status,206);
assert.equal(video.headers.get("content-range"),"bytes 0-1/22");
assert.equal(await video.text(),"AB");
const key2=await propose();
await click(key2,"no");
assert.equal((await items()).length,1);
assert.equal(db.prepare("SELECT count(distinct author_id) n FROM jobs").get().n,1);
await send({text:"/remove "+key});
assert.equal((await items()).length,1);
await send({text:key});
assert.equal((await items()).length,1);
await send({text:"/remove "+key},777);
assert(messages.at(-1).text.includes(item.title));
assert.equal(messages.at(-1).reply_markup.inline_keyboard[0][0].callback_data,"remove:"+key);
await click(key,"keep");
assert.equal((await items()).length,1);
await send({text:key},777);
assert(messages.at(-1).text.includes(item.author));
const before=dispatch.length;
await click(key,"remove",123);
assert.equal((await items()).length,1);
assert.equal(dispatch.length,before);
await click(key,"remove");
await click(key,"remove");
assert.equal(dispatch.length,before+1);
assert.equal((await (await job("read",key)).json()).state,"removing");
await job("done",key);
assert.deepEqual(await items(),[]);
assert.equal((await call(key+"/preview.mp4")).status,404);
console.log("Worker OK");
const post={document:{file_id:"abc",file_name:"cool.tendies",file_size:1000},
  caption:"Город\n@art\n#город"};
const mp4={file_id:"rawvideo",file_name:"movie.mp4",mime_type:"video/mp4",file_size:556};
await send(post);
blocked="777";
let offset=messages.length;
await send({document:mp4});
const requestKey=db.prepare("SELECT id FROM jobs WHERE state='pending'").get().id;
assert(messages.slice(offset).some(m=>m.chat_id==="123" && m.text.includes("на проверку")));
await send({text:"/status"});
assert.match(messages.at(-1).text,/на проверку/);
blocked="";
await send({text:"/pending"},777);
assert.equal(messages.at(-2).document,mp4.file_id);
assert.equal(messages.at(-2).reply_markup.inline_keyboard[0][0].callback_data,"yes:"+requestKey);
await send({document:mp4});
assert.match(messages.at(-1).text,/на проверку/);
await click(requestKey,"yes");
assert.equal((await (await job("read",requestKey)).json()).video,mp4.file_id);
await job("done",requestKey);
await send({text:"/status"});
assert.match(messages.at(-1).text,/опубликованы/);
await send(post);
blocked="123";
await send({animation:mp4,document:mp4});
assert.equal(messages.at(-1).animation,mp4.file_id);
blocked="";
await send({text:"/pending"});
assert.match(messages.at(-1).text,/не назначен/);
await send({text:"/status"},888);
assert.match(messages.at(-1).text,/пока нет/);
console.log("Telegram errors, recovery, MP4 document and animation OK");
