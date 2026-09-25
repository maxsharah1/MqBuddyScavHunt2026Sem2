import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const root=join(import.meta.dirname,'..');
test('120 students can join, open, solve, and read standings', async()=>{
const dir=mkdtempSync(join(tmpdir(),'cq-load-'));
const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{let p=s.address().port;s.close(()=>resolve(p))})});
const child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,PORT:String(port),DB_PATH:join(dir,'hunt.sqlite'),ADMIN_PASSWORD:'private-admin-password-long'},stdio:'pipe'});
const base=`http://127.0.0.1:${port}`;
async function request(url,method='GET',obj,cookie){let t=performance.now();const r=await fetch(base+url,{method,headers:{...(obj?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:obj?JSON.stringify(obj):undefined});const data=await r.json();if(!r.ok)throw Error(`${url} ${r.status}: ${data.error}`);return {data,cookie:r.headers.get('set-cookie')?.split(';')[0],ms:performance.now()-t}}
try{
 for(let i=0;i<100;i++){try{await request('/api/me');break}catch{await new Promise(r=>setTimeout(r,30))}}
 const admin=await request('/api/join','POST',{name:'Admin'});
 await request('/api/admin/unlock','POST',{password:'private-admin-password-long'},admin.cookie);
 const clue=await request('/api/admin/clues','POST',{title:'Bridge',prompt:'What colour?',answers:'green'},admin.cookie);
 const slug=clue.data.clue.slug;const start=performance.now();
 const players=await Promise.all(Array.from({length:120},(_,i)=>request('/api/join','POST',{name:`Student ${i+1}`})));
 const opens=await Promise.all(players.map(p=>request(`/api/clue/${slug}`,'GET',undefined,p.cookie)));
 const solves=await Promise.all(players.map(p=>request('/api/answer','POST',{slug,answer:'green'},p.cookie)));
 const boards=await Promise.all(players.map(p=>request('/api/leaderboard','GET',undefined,p.cookie)));
 const durations=solves.map(s=>s.ms).sort((a,b)=>a-b);const elapsed=performance.now()-start;
 assert.equal(players.length,120); assert.equal(opens.length,120); assert.equal(solves.filter(x=>x.data.correct).length,120); assert.equal(boards.length,120); assert.equal(boards[0].data.players[0].score,1);
 console.log(`Simulated 120 students / 480 requests in ${(elapsed/1000).toFixed(2)}s; answer p95 ${durations[Math.floor(.95*durations.length)].toFixed(1)}ms`);
}finally{child.kill();rmSync(dir,{recursive:true,force:true})}
});
