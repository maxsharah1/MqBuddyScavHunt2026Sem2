'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const QRCode = require('./vendor/QRCode');
const QRErrorCorrectLevel = require('./vendor/QRCode/QRErrorCorrectLevel');

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'hunt.sqlite');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const railwayDomain = (process.env.RAILWAY_PUBLIC_DOMAIN || '').trim();
const BASE_URL = (process.env.APP_BASE_URL || (railwayDomain ? `https://${railwayDomain}` : '')).replace(/\/$/, '');
const SECURE_COOKIES = process.env.SECURE_COOKIES === '1' || !!railwayDomain;
const adminFailures = new Map();
if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
  console.error('Set ADMIN_PASSWORD to at least 12 characters before starting.');
  process.exit(1);
}
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS players (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
 is_admin INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS clues (
 id INTEGER PRIMARY KEY, title TEXT NOT NULL, prompt TEXT NOT NULL,
 answers TEXT NOT NULL, code TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE,
 active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS attempts (
 player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
 clue_id INTEGER NOT NULL REFERENCES clues(id) ON DELETE CASCADE,
 failures INTEGER NOT NULL DEFAULT 0, solved_at TEXT,
 PRIMARY KEY(player_id, clue_id)
);`);
const publicDir = path.join(__dirname, 'public');
const files = {'/':'index.html','/index.html':'index.html','/app.js':'app.js','/style.css':'style.css','/manifest.webmanifest':'manifest.webmanifest','/icon.svg':'icon.svg'};
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const normalize = value => String(value).normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
// Used only when checking answers: dashes become spaces, other punctuation is dropped, so "1987." and "Nineteen-eighty seven!" still match.
const answerKey = value => normalize(value).replace(/\p{Pd}/gu, ' ').replace(/\p{P}/gu, '').replace(/\s+/g, ' ').trim();
const parseAnswers = value => String(value||'').split('\n').map(normalize).filter(Boolean);
const clueError = 'Add a title (2–90 characters), question (4–500 characters), and up to 12 valid answers on separate lines.';
const validClue = (title,prompt,answers) => title.length>=2&&title.length<=90&&prompt.length>=4&&prompt.length<=500&&answers.length>0&&answers.length<=12&&answers.every(a=>a.length<=120);
const reply = (res, status, data, extra={}) => { res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...extra}); res.end(JSON.stringify(data)); };
const error = (res, status, message) => reply(res,status,{error:message});
const cookie = (token, maxAge) => `cq_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${SECURE_COOKIES?'; Secure':''}`;
function currentPlayer(req) {
 const token = /(?:^|;\s*)cq_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
 if (!token) return null;
 return db.prepare('SELECT p.id,p.name,p.is_admin FROM sessions s JOIN players p ON p.id=s.player_id WHERE token_hash=?').get(sha(token)) || null;
}
function requirePlayer(req,res,admin=false) {
 const player=currentPlayer(req);
 if (!player) {error(res,401,'Join the game first.'); return null;}
 if(admin&&!player.is_admin) {error(res,403,'Admin access required.'); return null;}
 return player;
}
async function body(req) {
 if (!(req.headers['content-type']||'').startsWith('application/json')) throw {status:415,message:'Send JSON.'};
 let raw='';
 for await (const chunk of req) { raw+=chunk; if(raw.length>8192) throw {status:413,message:'Request too large.'}; }
 try {return JSON.parse(raw)} catch {throw {status:400,message:'Invalid JSON.'}}
}
function urlFor(req,slug) {
 const host=req.headers.host || `localhost:${PORT}`;
 return `${BASE_URL||`http://${host}`}/c/${encodeURIComponent(slug)}`;
}
function cluePublic(row,playerId){
 const attempt=playerId?db.prepare('SELECT failures,solved_at FROM attempts WHERE player_id=? AND clue_id=?').get(playerId,row.id):null;
 return {title:row.title,prompt:row.prompt,code:row.code,slug:row.slug,solved:!!attempt?.solved_at,remaining:Math.max(0,5-(attempt?.failures||0))};
}
function qrSvg(value,code){
 const qr=new QRCode(0,QRErrorCorrectLevel.M); qr.addData(value); qr.make();
 const n=qr.getModuleCount(), size=n+8; let d='';
 for(let y=0;y<n;y++) for(let x=0;x<n;x++) if(qr.isDark(y,x)) d+=`M${x+4} ${y+4}h1v1h-1z`;
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size+10}" shape-rendering="crispEdges"><rect width="${size}" height="${size+10}" fill="white"/><path d="${d}" fill="#101c30"/><text x="${size/2}" y="${size+6}" text-anchor="middle" font-family="monospace" font-size="5" fill="#101c30">${code}</text></svg>`;
}
async function handler(req,res){
 try {
  const u=new URL(req.url,'http://localhost'); const route=u.pathname; const method=req.method;
  if (method==='GET' && route in files) {
   const filename=files[route], file=path.join(publicDir,filename);
   res.writeHead(200,{'content-type':types[path.extname(filename)],'x-content-type-options':'nosniff','cache-control':'no-cache'});
   fs.createReadStream(file).pipe(res); return;
  }
  if(method==='GET' && route.startsWith('/c/')) {const file=path.join(publicDir,'index.html');res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'});fs.createReadStream(file).pipe(res);return;}
  if(method==='GET' && route==='/api/me') {let p=currentPlayer(req);return reply(res,200,{player:p?{id:p.id,name:p.name,isAdmin:!!p.is_admin}:null,baseUrl:BASE_URL||null});}
  if(method==='GET' && route==='/api/leaderboard') {
   // Ties go to whoever reached that score first.
   const rows=db.prepare(`SELECT p.id,p.name,COUNT(a.solved_at) AS score FROM players p LEFT JOIN attempts a ON a.player_id=p.id AND a.solved_at IS NOT NULL GROUP BY p.id ORDER BY score DESC,MAX(a.solved_at) ASC,p.created_at ASC,p.id ASC LIMIT 100`).all();
   return reply(res,200,{players:rows});
  }
  if(method==='GET' && route==='/api/progress') {
   const p=requirePlayer(req,res);if(!p)return;
   const stats=db.prepare('SELECT COUNT(solved_at) AS solved FROM attempts WHERE player_id=?').get(p.id);
   const total=db.prepare('SELECT COUNT(*) AS total FROM clues WHERE active=1').get().total;
   return reply(res,200,{solved:stats.solved,total});
  }
  if(method==='GET' && route.startsWith('/api/clue/')) {
   const p=requirePlayer(req,res);if(!p)return;
   const code=decodeURIComponent(route.slice('/api/clue/'.length)).trim();
   const row=db.prepare('SELECT * FROM clues WHERE active=1 AND (slug=? OR code=?)').get(code,code.toUpperCase());
   if(!row)return error(res,404,'Clue not found. Check the code with the organiser.');
   return reply(res,200,{clue:cluePublic(row,p.id)});
  }
  if(method==='GET' && route==='/api/admin/clues') {
   if(!requirePlayer(req,res,true))return;
   const clues=db.prepare(`SELECT c.id,c.title,c.prompt,c.code,c.slug,c.active,c.answers,c.created_at,
    (SELECT COUNT(*) FROM attempts a WHERE a.clue_id=c.id AND a.solved_at IS NOT NULL) AS solved,
    (SELECT COUNT(*) FROM attempts a WHERE a.clue_id=c.id) AS tried,
    (SELECT COUNT(*) FROM attempts a WHERE a.clue_id=c.id AND a.solved_at IS NULL AND a.failures>=5) AS locked
    FROM clues c ORDER BY c.id DESC`).all().map(c=>({...c,answers:JSON.parse(c.answers),url:urlFor(req,c.slug)}));
   return reply(res,200,{clues});
  }
  if(method==='GET' && route==='/api/admin/players') {
   if(!requirePlayer(req,res,true))return;
   return reply(res,200,{players:db.prepare(`SELECT p.id,p.name,p.is_admin,
    (SELECT COUNT(*) FROM attempts a WHERE a.player_id=p.id AND a.solved_at IS NOT NULL) AS score,
    (SELECT COUNT(*) FROM attempts a WHERE a.player_id=p.id AND a.solved_at IS NULL AND a.failures>=5) AS locked,
    (SELECT COUNT(*) FROM attempts a WHERE a.player_id=p.id AND a.solved_at IS NULL AND a.failures>0) AS used
    FROM players p ORDER BY p.id`).all()});
  }
  if(method==='GET' && /^\/api\/admin\/qr\/\d+$/.test(route)) {
   if(!requirePlayer(req,res,true))return;
   const id=Number(route.split('/').pop()),row=db.prepare('SELECT slug,code FROM clues WHERE id=?').get(id);
   if(!row)return error(res,404,'Clue not found.');
   res.writeHead(200,{'content-type':'image/svg+xml','content-disposition':`attachment; filename="campus-clue-${id}.svg"`,'cache-control':'no-store','x-content-type-options':'nosniff'});
   res.end(qrSvg(urlFor(req,row.slug),row.code));return;
  }
  if(!['POST','PATCH','DELETE'].includes(method))return error(res,404,'Not found.');
  const origin=req.headers.origin;
  if(origin){let originUrl;try{originUrl=new URL(origin)}catch{return error(res,403,'Invalid origin.');}
   if(originUrl.host!==req.headers.host)return error(res,403,'Invalid origin.');}
  if(method==='POST'&&route==='/api/join') {
   const data=await body(req); const name=String(data.name||'').normalize('NFKC').trim().replace(/\s+/g,' ');
   if(name.length<2||name.length>32||/[<>\x00-\x1f]/.test(name))return error(res,400,'Name must be 2–32 characters.');
   const key=normalize(name); if(db.prepare('SELECT id FROM players WHERE name_key=?').get(key))return error(res,409,'That name is taken. Choose another.');
   const id=db.prepare('INSERT INTO players(name,name_key) VALUES (?,?)').run(name,key).lastInsertRowid;
   const token=crypto.randomBytes(32).toString('hex');db.prepare('INSERT INTO sessions(token_hash,player_id) VALUES (?,?)').run(sha(token),id);
   return reply(res,201,{player:{id:Number(id),name,isAdmin:false}},{'set-cookie':cookie(token,60*60*24*90)});
  }
  if(method==='POST'&&route==='/api/logout') {
   const token=/(?:^|;\s*)cq_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
   if(token)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token));
   return reply(res,200,{ok:true},{'set-cookie':cookie('',0)});
  }
  if(method==='POST'&&route==='/api/admin/unlock') {
   const p=requirePlayer(req,res);if(!p)return;
   const key=req.socket.remoteAddress||'unknown';
   const record=adminFailures.get(key);
   if(record && record.until>Date.now() && record.count>=8)return error(res,429,'Too many admin attempts. Try again in 15 minutes.');
   const data=await body(req);const supplied=crypto.createHash('sha256').update(String(data.password||'')).digest();
   const expected=crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
   if(!crypto.timingSafeEqual(supplied,expected)){
    const count=(record?.until>Date.now()?record.count:0)+1;
    adminFailures.set(key,{count,until:Date.now()+15*60*1000});
    return error(res,403,'Incorrect admin password.');
   }
   adminFailures.delete(key);
   db.prepare('UPDATE players SET is_admin=1 WHERE id=?').run(p.id);
   return reply(res,200,{ok:true});
  }
  if(method==='POST'&&route==='/api/admin/clues') {
   if(!requirePlayer(req,res,true))return;
   const data=await body(req);const title=String(data.title||'').trim(), prompt=String(data.prompt||'').trim();
   const answers=parseAnswers(data.answers);
   if(!validClue(title,prompt,answers))return error(res,400,clueError);
   const code=crypto.randomBytes(5).toString('hex').toUpperCase(),slug=crypto.randomBytes(16).toString('hex');
   const id=db.prepare('INSERT INTO clues(title,prompt,answers,code,slug) VALUES (?,?,?,?,?)').run(title,prompt,JSON.stringify(answers),code,slug).lastInsertRowid;
   return reply(res,201,{clue:{id:Number(id),title,prompt,code,slug,url:urlFor(req,slug)}});
  }
  if(method==='POST'&&route==='/api/answer') {
   const p=requirePlayer(req,res);if(!p)return;
   const data=await body(req);const slug=String(data.slug||'');
   const row=db.prepare('SELECT id,answers FROM clues WHERE active=1 AND slug=?').get(slug);
   if(!row)return error(res,404,'Clue no longer available.');
   const a=normalize(data.answer||'');if(!a||a.length>120)return error(res,400,'Enter an answer of up to 120 characters.');
   const key=answerKey(a);if(!key)return error(res,400,'Enter an answer with at least one letter or number.');
   const prior=db.prepare('SELECT failures,solved_at FROM attempts WHERE player_id=? AND clue_id=?').get(p.id,row.id);
   if(prior?.solved_at)return reply(res,200,{correct:true,alreadySolved:true,remaining:0});
   if((prior?.failures||0)>=5)return error(res,429,'No attempts left for this clue.');
   if(JSON.parse(row.answers).some(x=>answerKey(x)===key)) {
    db.prepare(`INSERT INTO attempts(player_id,clue_id,solved_at) VALUES (?,?,strftime('%Y-%m-%d %H:%M:%f','now'))
     ON CONFLICT(player_id,clue_id) DO UPDATE SET solved_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE solved_at IS NULL AND failures<5`).run(p.id,row.id);
    return reply(res,200,{correct:true,alreadySolved:false,remaining:0});
   }
   db.prepare(`INSERT INTO attempts(player_id,clue_id,failures) VALUES (?,?,1)
    ON CONFLICT(player_id,clue_id) DO UPDATE SET failures=failures+1 WHERE solved_at IS NULL AND failures<5`).run(p.id,row.id);
   return reply(res,200,{correct:false,remaining:4-(prior?.failures||0)});
  }
  if(method==='PATCH'&&/^\/api\/admin\/clues\/\d+$/.test(route)) {
   if(!requirePlayer(req,res,true))return;
   const id=Number(route.split('/').pop()),data=await body(req);
   const sets=[],values=[];
   if('active' in data){
    if(typeof data.active!=='boolean')return error(res,400,'Active must be true or false.');
    sets.push('active=?');values.push(data.active?1:0);
   }
   if('title' in data||'prompt' in data||'answers' in data){
    // Editing keeps the clue's code and link, so printed QR codes keep working.
    const title=String(data.title||'').trim(),prompt=String(data.prompt||'').trim(),answers=parseAnswers(data.answers);
    if(!validClue(title,prompt,answers))return error(res,400,clueError);
    sets.push('title=?','prompt=?','answers=?');values.push(title,prompt,JSON.stringify(answers));
   }
   if(!sets.length)return error(res,400,'Nothing to update.');
   const result=db.prepare(`UPDATE clues SET ${sets.join(',')} WHERE id=?`).run(...values,id);
   return result.changes?reply(res,200,{ok:true}):error(res,404,'Clue not found.');
  }
  if(method==='POST'&&/^\/api\/admin\/players\/\d+\/reset$/.test(route)) {
   if(!requirePlayer(req,res,true))return;
   const id=Number(route.split('/')[4]);
   const result=db.prepare('UPDATE attempts SET failures=0 WHERE player_id=? AND solved_at IS NULL AND failures>0').run(id);
   return reply(res,200,{ok:true,reset:result.changes});
  }
  if(method==='PATCH'&&/^\/api\/admin\/players\/\d+$/.test(route)) {
   const p=requirePlayer(req,res,true);if(!p)return;
   const id=Number(route.split('/').pop()),data=await body(req);
   if(typeof data.isAdmin!=='boolean')return error(res,400,'isAdmin must be true or false.');
   if(id===p.id&&!data.isAdmin)return error(res,400,'You cannot revoke your own admin access.');
   const result=db.prepare('UPDATE players SET is_admin=? WHERE id=?').run(data.isAdmin?1:0,id);
   return result.changes?reply(res,200,{ok:true}):error(res,404,'Player not found.');
  }
  return error(res,404,'Not found.');
 } catch(e) {if(e?.status)return error(res,e.status,e.message);console.error(e);return error(res,500,'Something went wrong.');}
}
http.createServer(handler).listen(PORT,'0.0.0.0',()=>console.log(`Campus Quest listening on port ${PORT}`));
