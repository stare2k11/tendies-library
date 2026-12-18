const HELP = `Пришли .tendies как документ с подписью в три строки:
Вечерний город
@автор
#город #неон

Затем отдельно пришли видео MP4 через галерею. До 19 МБ на файл. После одобрения оба файла и подпись станут общедоступны в GitHub и Tendies Studio. Отправляй только работы, которые имеешь право публиковать. /cancel сбрасывает черновик.`;
const cors = {"Access-Control-Allow-Origin":"*", "Cache-Control":"no-store"};
const id = () => crypto.randomUUID().replaceAll("-","").slice(0,24);
const ok = () => new Response("OK");
const missing = () => new Response("Not found", {status:404,headers:cors});
const query = (e,sql,...params) => e.DB.prepare(sql).bind(...params);

async function tg(e,method,body) {
  const res = await fetch("https://api.telegram.org/bot"+e.BOT_TOKEN+"/"+method,{
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
  });
  if (!res.ok || !(await res.json()).ok) throw Error(method);
}
const say = (e,chat_id,text) => tg(e,"sendMessage",{chat_id,text,disable_web_page_preview:true});
const notify = (e,uid,text) => say(e,uid,text).catch(()=>console.warn("notification failed"));

async function review(e,row) {
  const chat_id = e.ADMIN_ID;
  await tg(e,"sendDocument",{chat_id,document:row.doc,caption:"Заявка "+row.id});
  await tg(e,"sendVideo",{chat_id,video:row.video,caption:
    [row.title,row.author,row.tags,row.id].join("\n"),
    reply_markup:{inline_keyboard:[[
      {text:"Принять",callback_data:"yes:"+row.id},
      {text:"Отклонить",callback_data:"no:"+row.id}
    ]]}});
}

// Only the public job identifier is sent through workflow_dispatch.
async function enqueue(e,key,remove) {
  const from = remove ? "live" : "pending";
  const to = remove ? "removing" : "queued";
  const result = await query(e,"UPDATE jobs SET state=?,stamp=unixepoch() WHERE id=? AND state=?",to,key,from).run();
  if (!result.meta.changes) return say(e,e.ADMIN_ID,"Заявка уже обработана или не найдена.");
  try {
    const res = await fetch("https://api.github.com/repos/"+e.REPO+"/actions/workflows/publish.yml/dispatches", {
      method:"POST",headers:{"User-Agent":"TendiesLibrary","Content-Type":"application/json",
        Authorization:"Bearer "+e.DISPATCH_TOKEN},
      body:JSON.stringify({ref:"main",inputs:{job:key}})
    });
    if (!res.ok) throw Error("dispatch");
  } catch {
    await query(e,"UPDATE jobs SET state=? WHERE id=? AND state=?",from,key,to).run();
    return say(e,e.ADMIN_ID,"GitHub не принял задачу. Проверь Actions и DISPATCH_TOKEN, затем повтори.");
  }
  await notify(e,e.ADMIN_ID,"Задача в GitHub Actions • "+key);
}

async function telegram(e,update) {
  const cb = update.callback_query;
  if (cb) {
    const allowed = String(cb.from.id)===e.ADMIN_ID && String(cb.message?.chat.id)===e.ADMIN_ID;
    await tg(e,"answerCallbackQuery",{callback_query_id:cb.id,text:allowed?"Проверяю…":"Нет доступа"}).catch(()=>{});
    if (!allowed || !/^(yes|no):[a-f0-9]{24}$/.test(cb.data)) return;
    const [action,key] = cb.data.split(":");
    if (action==="yes") return enqueue(e,key,false);
    const row = await query(e,"UPDATE jobs SET state='rejected',doc='',video='' WHERE id=? AND state='pending' RETURNING uid,title",key).first();
    if (row) await notify(e,row.uid,"Отклонено • "+row.title);
    return notify(e,e.ADMIN_ID,row?"Отклонено":"Уже обработано");
  }
  const msg = update.message;
  if (!msg || msg.chat.type!=="private" || msg.from?.id!==msg.chat.id) return;
  const uid=String(msg.from.id), text=(msg.text||"").trim();
  const reply = text=>say(e,uid,text);
  if (text==="/id") return reply(uid);
  if (text==="/start") return reply(HELP);
  if (e.ADMIN_ID==="-1") return reply("Библиотека настраивается. Администратор может узнать свой номер командой /id.");
  if (uid===e.ADMIN_ID) {
    if (/^\/remove [a-f0-9]{24}$/.test(text)) return enqueue(e,text.slice(8),true);
    if (text==="/pending") {
      const {results}=await e.DB.prepare("SELECT * FROM jobs WHERE state='pending' ORDER BY stamp LIMIT 5").all();
      for (const row of results) await review(e,row);
      return reply("Показано заявок: "+results.length+" (до пяти)");
    }
    if (/^\/reset [a-f0-9]{24}$/.test(text)) {
      const r=await query(e,`UPDATE jobs SET state=CASE state WHEN 'queued' THEN 'pending' ELSE 'live' END
        WHERE id=? AND state IN ('queued','removing') AND stamp<unixepoch()-900`,text.slice(7)).run();
      return reply(r.meta.changes?"Сброшено. Повтори действие.":"Задача не найдена или ещё не прошло 15 минут.");
    }
  }
  if (text==="/cancel") {
    await query(e,"DELETE FROM jobs WHERE uid=? AND state='draft'",uid).run();
    return reply("Черновик сброшен.");
  }
  const file=msg.document||msg.video;
  if (!file) return reply(HELP);
  if (!(file.file_size>0 && file.file_size<=19000000)) return reply("До 19 МБ на файл.");
  if (msg.document) {
    const parts=(msg.caption||"").trim().split(/\r?\n/).map(s=>s.trim());
    const [title,author,tags]=parts;
    if (!/\.tendies$/i.test(file.file_name||"") || parts.length!==3 ||
        !title || title.length>70 || !author || author.length>40 ||
        tags.split(/\s+/).length>8 || !tags.split(/\s+/).every(t=>/^#[\p{L}\p{N}_-]{1,32}$/u.test(t)))
      return reply(HELP);
    const r=await query(e,`INSERT INTO jobs(id,uid,author_id,title,author,tags,doc,state,stamp)
      VALUES(?,?,COALESCE((SELECT author_id FROM jobs WHERE uid=? LIMIT 1),?),?,?,?,?,'draft',unixepoch())
      ON CONFLICT DO UPDATE SET title=excluded.title,author=excluded.author,tags=excluded.tags,
      doc=excluded.doc WHERE jobs.state='draft'`,id(),uid,uid,id(),title,author,tags,file.file_id).run();
    return reply(r.meta.changes?"Теперь пришли видео MP4.":"Дождись решения по предыдущей заявке.");
  }
  if (file.mime_type!=="video/mp4") return reply("Нужно видео MP4.");
  const row=await query(e,"UPDATE jobs SET video=?,state='pending' WHERE uid=? AND state='draft' RETURNING *",file.file_id,uid).first();
  if (!row) return reply("Сначала отправь документ или дождись решения по заявке.");
  await review(e,row);
  return reply("На проверке. Бот сообщит решение.");
}

async function job(e,body) {
  if (body.action==="init") {
    await e.DB.batch([
      e.DB.prepare(`CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,uid TEXT,author_id TEXT,
       title TEXT,author TEXT,tags TEXT,doc TEXT,video TEXT,state TEXT,stamp INTEGER)`),
      e.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS active ON jobs(uid) WHERE state IN ('draft','pending','queued')"),
      e.DB.prepare("CREATE INDEX IF NOT EXISTS listed ON jobs(state,stamp)")
    ]);
    return ok();
  }
  const row=await query(e,"SELECT * FROM jobs WHERE id=? AND state IN ('queued','removing')",body.id).first();
  if (!row) return missing();
  if (body.action==="read") return Response.json({state:row.state,doc:row.doc,video:row.video});
  if (!["done","failed"].includes(body.action)) return missing();
  const success=body.action==="done", remove=row.state==="removing";
  const state=remove ? (success?"removed":"live") : (success?"live":"pending");
  const changed=await query(e,`UPDATE jobs SET state=?,stamp=unixepoch(),
    doc=CASE WHEN ? THEN '' ELSE doc END,video=CASE WHEN ? THEN '' ELSE video END
    WHERE id=? AND state=?`,state,+success,+success,row.id,row.state).run();
  if (changed.meta.changes) {
    if (success) await notify(e,row.uid,(remove?"Снято • ":"Опубликовано • ")+row.title);
    await notify(e,e.ADMIN_ID,success?(remove?"Снято • "+row.id:"Опубликовано. Снять: /remove "+row.id):
      "Ошибка GitHub Actions • "+row.id+(remove?" • повтори /remove":" • проверь /pending"));
  }
  return ok();
}

async function library(request,e,path) {
  if (path==="/catalog.json") {
    const {results}=await e.DB.prepare("SELECT id,author_id,title,author,tags FROM jobs WHERE state='live' ORDER BY stamp DESC,rowid DESC").all();
    return Response.json({bot:e.BOT_NAME,items:results},{headers:cors});
  }
  const match=path.match(/^\/([a-f0-9]{24})\/(preview\.mp4|wallpaper\.tendies)$/);
  if (!match || !await query(e,"SELECT id FROM jobs WHERE id=? AND state='live'",match[1]).first()) return missing();
  const headers={"User-Agent":"TendiesLibrary","Accept-Encoding":"identity"};
  const range=request.headers.get("Range");
  if (range && /^bytes=\d*-\d*$/.test(range)) headers.Range=range;
  const upstream=await fetch("https://github.com/"+e.REPO+"/releases/download/art-"+match[1]+"/"+match[2],
    {headers,method:request.method,redirect:"follow"});
  if (!upstream.ok && upstream.status!==416) return missing();
  const out=new Headers(cors);
  for (const h of ["Content-Length","Content-Range","Accept-Ranges","ETag"])
    if (upstream.headers.has(h)) out.set(h,upstream.headers.get(h));
  out.set("Content-Type",match[2]==="preview.mp4"?"video/mp4":"application/octet-stream");
  out.set("X-Content-Type-Options","nosniff");
  return new Response(upstream.body,{status:upstream.status,headers:out});
}

export default {
  async fetch(request,e) {
    const path=new URL(request.url).pathname;
    try {
      if (request.method==="OPTIONS") return new Response(null,{status:204,headers:{...cors,
        "Access-Control-Allow-Methods":"GET, HEAD, OPTIONS","Access-Control-Allow-Headers":"Range, Cache-Control, Pragma"}});
      if (["GET","HEAD"].includes(request.method)) return await library(request,e,path);
      if (request.method!=="POST") return missing();
      if (path==="/job" && e.JOB_SECRET && request.headers.get("Authorization")==="Bearer "+e.JOB_SECRET)
        return await job(e,await request.json());
      if (path==="/telegram" && e.HOOK_SECRET && request.headers.get("X-Telegram-Bot-Api-Secret-Token")===e.HOOK_SECRET) {
        try { await telegram(e,await request.json()); }
        catch { await notify(e,e.ADMIN_ID,"Не удалось обработать заявку. Проверь /pending и доступ к боту."); }
        return ok();
      }
      return missing();
    } catch { return new Response("Unavailable",{status:503,headers:cors}); }
  }
};
