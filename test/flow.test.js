'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
async function freePort(){return await new Promise((resolve,reject)=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port))});s.on('error',reject)})}
test('player and admin flow, one point only, retries, and printable QR',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'campus-quest-'));const port=await freePort();
 const child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,PORT:String(port),ADMIN_PASSWORD:'very-long-secret-admin-password',DB_PATH:path.join(dir,'db.sqlite'),APP_BASE_URL:'',RAILWAY_PUBLIC_DOMAIN:'campus-quest.up.railway.app'},stdio:'pipe'});
 const base=`http://127.0.0.1:${port}`;
 async function req(route,method='GET',data,cookie){const response=await fetch(base+route,{method,headers:{...(data?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},body:data?JSON.stringify(data):undefined});let value;const type=response.headers.get('content-type')||'';value=type.includes('json')?await response.json():await response.text();return {status:response.status,data:value,cookie:response.headers.get('set-cookie')}}
 try{
  for(let i=0;i<60;i++){if(child.exitCode!==null)throw Error('Server exited');try{const r=await req('/api/me');if(r.status===200)break}catch{}await new Promise(r=>setTimeout(r,50))}
  const join=await req('/api/join','POST',{name:'Explorer'});assert.equal(join.status,201);const playerCookie=join.cookie.split(';')[0];
  const duplicate=await req('/api/join','POST',{name:'EXPLORER'});assert.equal(duplicate.status,409);
  assert.equal((await req('/api/admin/clues','GET',undefined,playerCookie)).status,403);
  assert.equal((await req('/api/admin/unlock','POST',{password:'wrong'},playerCookie)).status,403);
  assert.equal((await req('/api/admin/unlock','POST',{password:'very-long-secret-admin-password'},playerCookie)).status,200);
  const made=await req('/api/admin/clues','POST',{title:'Campus clock',prompt:'What year is engraved?',answers:'1987\nnineteen eighty seven'},playerCookie);
  assert.equal(made.status,201);const clue=made.data.clue;assert.equal(clue.url,`https://campus-quest.up.railway.app/c/${clue.slug}`);
  const qr=await req(`/api/admin/qr/${clue.id}`,'GET',undefined,playerCookie);assert.equal(qr.status,200);assert.match(qr.data,/^<svg/);assert.match(qr.data,/<path d="M/);
  const join2=await req('/api/join','POST',{name:'Second Player'});const second=join2.cookie.split(';')[0];
  const opened=await req(`/api/clue/${clue.code}`,'GET',undefined,second);assert.equal(opened.status,200);assert.equal(opened.data.clue.prompt,'What year is engraved?');assert.ok(!JSON.stringify(opened.data).includes('1987'));
  assert.equal((await req('/api/answer','POST',{slug:clue.slug,answer:'oops'},second)).data.remaining,4);
  assert.equal((await req('/api/answer','POST',{slug:clue.slug,answer:'  NINETEEN  EIGHTY SEVEN '},second)).data.correct,true);
  assert.equal((await req('/api/answer','POST',{slug:clue.slug,answer:'1987'},second)).data.alreadySolved,true);
  assert.equal((await req('/api/progress','GET',undefined,second)).data.solved,1);
  const leaders=await req('/api/leaderboard');assert.equal(leaders.data.players[0].score,1);
  const third=await req('/api/join','POST',{name:'Third Player'});const thirdCookie=third.cookie.split(';')[0];
  for(let i=0;i<5;i++)assert.equal((await req('/api/answer','POST',{slug:clue.slug,answer:'wrong'},thirdCookie)).data.remaining,4-i);
  assert.equal((await req('/api/answer','POST',{slug:clue.slug,answer:'1987'},thirdCookie)).status,429);
  assert.equal((await req(`/api/clue/${clue.slug}`,'GET',undefined,thirdCookie)).data.clue.remaining,0);
  assert.equal((await req(`/api/admin/players/${third.data.player.id}`,'PATCH',{isAdmin:true},playerCookie)).status,200);
  assert.equal((await req('/api/admin/clues','GET',undefined,thirdCookie)).status,200);
  assert.equal((await req(`/api/admin/clues/${clue.id}`,'PATCH',{active:false},playerCookie)).status,200);
  assert.equal((await req(`/api/clue/${clue.slug}`,'GET',undefined,second)).status,404);
  const html=await req('/');assert.equal(html.status,200);assert.match(html.data,/viewport/);
 }finally{child.kill();fs.rmSync(dir,{recursive:true,force:true})}
});
