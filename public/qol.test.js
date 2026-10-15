'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
async function freePort(){return await new Promise((resolve,reject)=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port))});s.on('error',reject)})}
test('edit clues, punctuation-tolerant answers, admin stats, tie-breaks, reset tries',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'campus-quest-qol-'));const port=await freePort();
 const child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,PORT:String(port),ADMIN_PASSWORD:'very-long-secret-admin-password',DB_PATH:path.join(dir,'db.sqlite')},stdio:'pipe'});
 const base=`http://127.0.0.1:${port}`;
 async function req(route,method='GET',data,cookie){const r=await fetch(base+route,{method,headers:{...(data?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},body:data?JSON.stringify(data):undefined});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 try{
  for(let i=0;i<60;i++){try{if((await req('/api/me')).status===200)break}catch{}await new Promise(r=>setTimeout(r,50))}
  const admin=(await req('/api/join','POST',{name:'Organiser'})).cookie;
  await req('/api/admin/unlock','POST',{password:'very-long-secret-admin-password'},admin);
  const clue=(await req('/api/admin/clues','POST',{title:'Clock',prompt:'What year?',answers:'1987\nnineteen-eighty seven'},admin)).data.clue;
  const clue2=(await req('/api/admin/clues','POST',{title:'Bridge',prompt:'What colour?',answers:'grene'},admin)).data.clue;
  const a=(await req('/api/join','POST',{name:'Alice'})).cookie, b=(await req('/api/join','POST',{name:'Bob'})).cookie;
  // Punctuation and dashes are ignored
  assert.equal((await req('/api/answer','POST',{slug:clue.slug,answer:'1987.'},b)).data.correct,true);
  assert.equal((await req('/api/answer','POST',{slug:clue.slug,answer:'Nineteen eighty-seven!'},a)).data.correct,true);
  assert.equal((await req('/api/answer','POST',{slug:clue.slug,answer:'?!'},a)).status,400);
  // Tie: Bob scored first, so Bob ranks above Alice even though Alice joined first
  const board=(await req('/api/leaderboard')).data.players.filter(p=>p.score>0).map(p=>p.name);
  assert.deepEqual(board,['Bob','Alice']);
  // Alice burns all tries on the typo'd clue
  for(let i=0;i<5;i++)await req('/api/answer','POST',{slug:clue2.slug,answer:'green'},a);
  let clues=(await req('/api/admin/clues','GET',undefined,admin)).data.clues;
  const c2=clues.find(c=>c.id===clue2.id);
  assert.deepEqual(c2.answers,['grene']);assert.equal(c2.solved,0);assert.equal(c2.tried,1);assert.equal(c2.locked,1);
  let alice=(await req('/api/admin/players','GET',undefined,admin)).data.players.find(p=>p.name==='Alice');
  assert.equal(alice.score,1);assert.equal(alice.locked,1);
  // Fix the answer and the wording; code and link stay the same
  assert.equal((await req(`/api/admin/clues/${clue2.id}`,'PATCH',{title:'Bridge',prompt:'What colour is the bridge?',answers:'green\ngrene'},admin)).status,200);
  assert.equal((await req(`/api/admin/clues/${clue2.id}`,'PATCH',{title:'B',prompt:'x',answers:''},admin)).status,400);
  const opened=(await req(`/api/clue/${clue2.code}`,'GET',undefined,b)).data.clue;
  assert.equal(opened.prompt,'What colour is the bridge?');assert.equal(opened.slug,clue2.slug);
  // Players can't edit or reset
  assert.equal((await req(`/api/admin/clues/${clue2.id}`,'PATCH',{active:false},a)).status,403);
  assert.equal((await req(`/api/admin/players/${alice.id}/reset`,'POST',{},a)).status,403);
  // Reset Alice's tries, then she can solve
  assert.equal((await req(`/api/admin/players/${alice.id}/reset`,'POST',{},admin)).data.reset,1);
  assert.equal((await req('/api/answer','POST',{slug:clue2.slug,answer:'Green'},a)).data.correct,true);
  alice=(await req('/api/admin/players','GET',undefined,admin)).data.players.find(p=>p.name==='Alice');
  assert.equal(alice.score,2);assert.equal(alice.locked,0);assert.equal(alice.used,0);
  // Pause still works on its own
  assert.equal((await req(`/api/admin/clues/${clue.id}`,'PATCH',{active:false},admin)).status,200);
  assert.equal((await req(`/api/admin/clues/${clue.id}`,'PATCH',{},admin)).status,400);
 }finally{child.kill();fs.rmSync(dir,{recursive:true,force:true})}
});
