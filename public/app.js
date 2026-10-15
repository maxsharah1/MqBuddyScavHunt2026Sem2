'use strict';
const $=id=>document.getElementById(id);
const state={player:null,clue:null,tab:'hunt'};
function show(id,visible=true){$(id).classList.toggle('hidden',!visible)}
function flash(message,bad=false){$('flash').textContent=message;$('flash').classList.toggle('bad',bad);show('flash');clearTimeout(flash.timer);flash.timer=setTimeout(()=>show('flash',false),6500)}
async function api(url,method='GET',data){
 const res=await fetch(url,{method,headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
 const json=await res.json();if(!res.ok)throw Error(json.error||'Request failed.');return json;
}
async function action(fn){try{await fn()}catch(e){flash(e.message,true)}}
function textNode(tag,value,className){const n=document.createElement(tag);n.textContent=value;if(className)n.className=className;return n}
function updatePlayer(){show('join',!state.player);show('game',!!state.player);if(!state.player)return;
 $('my-name').textContent=state.player.name;$('admin-tab').textContent=state.player.isAdmin?'Admin':'Admin';show('unlock-panel',!state.player.isAdmin);show('admin-tools',!!state.player.isAdmin);
 action(async()=>{const {solved,total}=await api('/api/progress');$('my-score').textContent=solved;$('progress').textContent=`${solved} of ${total} active clues solved`;});
 if(state.player.isAdmin&&state.tab==='admin')loadAdmin();
}
async function refresh(){const {player}=await api('/api/me');state.player=player;updatePlayer();const path=decodeURIComponent(location.pathname);if(path.startsWith('/c/')&&path.length>3){if(!player){sessionStorage.setItem('pendingClue',path.slice(3));flash('Join the hunt to open this clue.');}else await loadClue(path.slice(3));}else if(player&&sessionStorage.getItem('pendingClue')){const pending=sessionStorage.getItem('pendingClue');sessionStorage.removeItem('pendingClue');await loadClue(pending)}}
async function loadClue(code){
 try{const {clue}=await api(`/api/clue/${encodeURIComponent(code)}`);state.clue=clue;selectTab('hunt');show('clue-card');$('clue-title').textContent=clue.title;$('clue-prompt').textContent=clue.prompt;
 $('answer').value='';$('answer').disabled=clue.solved||clue.remaining===0;$('answer-form').querySelector('button').disabled=clue.solved||clue.remaining===0;
 $('clue-status').textContent=clue.solved?'✓ Already solved — point earned.':clue.remaining?`${clue.remaining} attempts remaining.`:'No attempts remaining for this clue.';
 $('clue-card').scrollIntoView({behavior:'smooth',block:'center'});
 }catch(e){flash(e.message,true)}
}
function selectTab(tab){state.tab=tab;for(const x of ['hunt','leaders','admin'])show(x+'-view',tab===x);document.querySelectorAll('.tab').forEach(b=>{b.classList.toggle('selected',b.dataset.tab===tab);b.setAttribute('aria-selected',String(b.dataset.tab===tab))});if(tab==='leaders')loadLeaders();if(tab==='admin'&&state.player?.isAdmin)loadAdmin()}
async function loadLeaders(){await action(async()=>{const {players}=await api('/api/leaderboard');const root=$('leader-list');root.replaceChildren();if(!players.length){root.append(textNode('p','No explorers yet.','muted'));return}players.forEach((p,i)=>{const row=document.createElement('div');row.className='leader';row.append(textNode('span',`${i+1}. ${p.name}${p.id===state.player?.id?' (you)':''}`),textNode('strong',`${p.score} pt${p.score===1?'':'s'}`));root.append(row)})})}
async function loadAdmin(){await action(async()=>{const [clueData,playerData]=await Promise.all([api('/api/admin/clues'),api('/api/admin/players')]);
 const host=location.hostname;const base=new URL(clueData.clues[0]?.url||location.href).hostname;
 show('host-warning',host==='localhost'||host==='127.0.0.1'||base==='localhost'||base==='127.0.0.1');
 $('host-warning').textContent='These QR links use localhost. Set APP_BASE_URL to your public HTTPS address before printing, then restart the app.';
 const clues=$('clue-list');clues.replaceChildren();if(!clueData.clues.length)clues.append(textNode('p','No clues yet. Create your first above.','muted'));
 clueData.clues.forEach(c=>{const row=document.createElement('div');row.className='admin-row';const details=document.createElement('div');details.className='details';details.append(textNode('strong',c.title),textNode('small',`Code: ${c.code} · ${c.active?'Active':'Paused'}`),textNode('small',`Accepted answers: ${(Array.isArray(c.answers)?c.answers:(()=>{try{return JSON.parse(c.answers||'[]')}catch{return [String(c.answers)]}})()).join(' · ')}`,'answers'),textNode('small',c.url));
 const preview=document.createElement('div');preview.className='qr-preview';const img=document.createElement('img');img.src=`/api/admin/qr/${c.id}`;img.alt=`QR code for ${c.title}`;preview.append(img);
 const actions=document.createElement('div');actions.className='actions';const download=document.createElement('a');download.href=`/api/admin/qr/${c.id}`;download.download=`campus-clue-${c.id}.svg`;download.textContent='Download QR';
 const copy=document.createElement('button');copy.type='button';copy.textContent='Copy link';copy.onclick=()=>action(async()=>{await navigator.clipboard.writeText(c.url);flash('Clue link copied.')});
 const toggle=document.createElement('button');toggle.type='button';toggle.textContent=c.active?'Pause':'Resume';toggle.onclick=()=>action(async()=>{await api(`/api/admin/clues/${c.id}`,'PATCH',{active:!c.active});await loadAdmin()});
 actions.append(download,copy,toggle);row.append(details,preview,actions);clues.append(row)});
 const list=$('player-list');list.replaceChildren();playerData.players.forEach(p=>{const row=document.createElement('div');row.className='admin-row';const details=textNode('strong',p.name+(p.id===state.player.id?' (you)':''));const toggle=document.createElement('button');toggle.type='button';toggle.className='button secondary';toggle.textContent=p.is_admin?'Remove admin':'Make admin';toggle.disabled=p.id===state.player.id;toggle.onclick=()=>action(async()=>{await api(`/api/admin/players/${p.id}`,'PATCH',{isAdmin:!p.is_admin});flash(`${p.name}'s access updated.`);await loadAdmin()});row.append(details,toggle);list.append(row)});
 })}
$('join-form').addEventListener('submit',e=>{e.preventDefault();action(async()=>{await api('/api/join','POST',{name:$('player-name').value});flash('Welcome to the hunt!');await refresh()})});
$('code-form').addEventListener('submit',e=>{e.preventDefault();loadClue($('clue-code').value.trim())});
$('answer-form').addEventListener('submit',e=>{e.preventDefault();action(async()=>{const result=await api('/api/answer','POST',{slug:state.clue.slug,answer:$('answer').value});if(result.correct){flash('Correct! You earned one point. ✦');await loadClue(state.clue.slug);updatePlayer();if(state.tab==='leaders')loadLeaders()}else{$('clue-status').textContent=result.remaining?`Not quite. ${result.remaining} attempts remaining.`:'Not quite. No attempts left.';if(!result.remaining){$('answer').disabled=true;$('answer-form').querySelector('button').disabled=true}}})});
$('unlock-form').addEventListener('submit',e=>{e.preventDefault();action(async()=>{await api('/api/admin/unlock','POST',{password:$('admin-password').value});$('admin-password').value='';flash('Admin access enabled.');await refresh()})});
$('create-form').addEventListener('submit',e=>{e.preventDefault();action(async()=>{await api('/api/admin/clues','POST',{title:$('new-title').value,prompt:$('new-prompt').value,answers:$('new-answers').value});$('create-form').reset();flash('Clue created. QR code is ready to download.');await loadAdmin();updatePlayer()})});
$('logout').addEventListener('click',()=>action(async()=>{await api('/api/logout','POST');state.player=null;state.clue=null;show('clue-card',false);history.replaceState(null,'','/');updatePlayer();selectTab('hunt');flash('You left this device. Your points remain on the leaderboard.')}));
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>selectTab(b.dataset.tab)));
refresh().catch(e=>flash(e.message,true));
