const $=s=>document.querySelector(s);
const names={unity:'Unity Ads',applovin:'AppLovin',google:'Google Ads',mintegral:'Mintegral',pangle:'TikTok / Pangle',web:'Web offline',luna:'Luna Concept (ZIP)'};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let db,app,concept,version,variant,route,token=0,packages=[];
const all=(table)=>Object.values(db[table]);
const children=(table,key,id)=>all(table).filter(row=>row[key]===id);
const href=(kind,id)=>'#'+kind+'/'+id;
const edit=id=>'/editor?creative='+id;
const link=(text,url)=>'<a href="'+esc(url)+'">'+esc(text)+'</a>';
const btn=(action,text,style='')=>'<button class="'+style+'" data-action="'+action+'">'+esc(text)+'</button>';
const date=s=>new Date(s).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const icon=a=>a.icon?'<img class="icon" src="'+esc(a.icon)+'" alt="">':'<span class="icon initial">'+esc(a.name[0])+'</span>';
const mb=n=>(n/1e6).toFixed(2)+' MB';
async function api(path,data,signal){
 const r=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal}:{signal});
 const value=await r.json();if(!r.ok)throw Error(value.error||r.statusText);return value;
}
function context(kind,id){
 app=concept=version=variant=null;
 if(kind==='download'){variant=db.variants[id];if(!variant)throw Error('Creative not found');id=variant.version;kind='version';}
 if(kind==='version'){version=db.versions[id];if(!version)throw Error('Build not found');id=version.concept;kind='concept';}
 if(kind==='concept'){concept=db.concepts[id];if(!concept)throw Error('Concept not found');id=concept.app;kind='app';}
 if(kind==='app'){app=db.apps[id];if(!app)throw Error('App not found');}
}
async function load(){
 const ticket=++token;closeMenu();$('#status').textContent='';
 try{
 const lib=await api('library');if(ticket!==token)return;
 db=lib;
 const [kind,id]=location.hash.slice(1).split('/');route=kind||'library';context(route,id);
 if(route==='version'){location.replace(href('concept',concept.id));return;}
 $('#crumb').innerHTML=[link('Creative Library','#'),app&&link(app.name,href('app',app.id)),concept&&link(concept.name,href('concept',concept.id)),variant&&esc(variant.name)].filter(Boolean).join('　›　');
 const row=variant||version||concept||app;
 $('#identity').innerHTML='<div class="identity">'+(app?icon(app):'')+'<div><h1>'+esc(row?.name||'Creative Library')+'</h1>'+(app?'<small>'+esc(variant?'Download creative':version?'Source build':concept?'Concept':'Application')+'</small>':'')+'</div></div>';
 $('#actions').innerHTML=route==='library'?btn('newApp','＋ New App','primary'):route==='app'?btn('editApp','Edit Application')+btn('newConcept','＋ Concept','primary'):route==='concept'?btn('renameConcept','Rename Concept')+(children('versions','concept',concept.id).length?btn('newCreative','+ Creative'):'')+btn('newVersion','＋ Build','primary'):route==='version'?btn('newCreative','＋ Creative','primary'):btn('editApp','Edit Application');
 if(variant){packages=[];renderDownloads();const rows=await api('packages',{id:variant.id});if(ticket===token){packages=rows;renderDownloads();}}
 else renderTable();
 }catch(e){if(ticket===token)$('#status').textContent=e.message;}
}
let selectedCreative="";
const checkedCreatives=new Set();
let selectionConcept;
function syncSelection(){
 const boxes=[...document.querySelectorAll('[data-creative-check]')];
 for(const box of boxes){
  box.checked=checkedCreatives.has(box.value);
  box.closest('tr').classList.toggle('batch-selected',box.checked);
 }
 const count=boxes.filter(box=>box.checked).length;
 const master=$('#checkVisible');
 master.disabled=!boxes.length;
 master.checked=!!count&&count===boxes.length;
 master.indeterminate=!!count&&count<boxes.length;
 $('#batchDownload').disabled=!checkedCreatives.size;
 $('#batchDownload').textContent='Download selected ('+checkedCreatives.size+')';
 $('#clearChecks').hidden=!checkedCreatives.size;
}
function addSelection(rows,matches){
 if(selectionConcept!==concept.id)checkedCreatives.clear();
 selectionConcept=concept.id;
 const valid=new Set(rows.map(r=>r.id));
 for(const id of checkedCreatives)if(!valid.has(id))checkedCreatives.delete(id);
 $('#content .heading').insertAdjacentHTML('beforeend','<div class="group"><button id="clearChecks">Clear</button><button class="primary" id="batchDownload"></button></div>');
 $('#content thead th').insertAdjacentHTML('afterbegin','<input type="checkbox" id="checkVisible" aria-label="Select all visible creatives" title="Select all visible creatives">');
 document.querySelectorAll('#content tbody tr').forEach((tr,i)=>{
  const r=matches[i];
  tr.cells[0].insertAdjacentHTML('afterbegin','<input type="checkbox" data-creative-check value="'+esc(r.id)+'" aria-label="Select '+esc(r.name)+'">');
 });
 syncSelection();
}
function downloadCreatives(){
 const ids=[...checkedCreatives];
 if(!ids.length)return;
 const modal=$('#dialog'),submit=$('#submit'),controller=new AbortController();
 const missing=!app.ios&&!app.android;
 const options=Object.entries(names).map(([id,name])=>{
  const disabled=missing&&['unity','applovin'].includes(id);
  return '<label><input type="checkbox" name="network" value="'+id+'" '+(disabled?'disabled':'')+'>'+name+'</label>';
 }).join('');
 $('#dialog h2').textContent='Download '+ids.length+(ids.length===1?' creative':' creatives');
 $('#inputs').innerHTML='<p>Choose networks to include in one ZIP file.</p><div class="network-grid">'+
  '<label><input type="checkbox" id="allNetworks">All available networks</label>'+options+'</div>'+
  (missing?'<p class="notice">Add a store URL to enable Unity Ads and AppLovin.</p>':'')+
  '<p id="batchProgress" role="status"></p>';
 const boxes=[...document.querySelectorAll('#inputs [name=network]:enabled')];
 const master=$('#allNetworks'),progress=$('#batchProgress');
 const refresh=()=>{
  const n=boxes.filter(box=>box.checked).length;
  master.indeterminate=n>0&&n<boxes.length;
  master.checked=n===boxes.length;
  submit.disabled=!n;
  submit.textContent=n?'Download ZIP ('+n*ids.length+')':'Download ZIP';
 };
 master.onchange=()=>{for(const box of boxes)box.checked=master.checked;refresh();};
 for(const box of boxes)box.onchange=refresh;
 $('#error').textContent='';
 refresh();
 modal.addEventListener('close',()=>{controller.abort();submit.disabled=false;},{once:true});
 modal.showModal();
 $('#form').onsubmit=async event=>{
  event.preventDefault();
  const networks=boxes.filter(box=>box.checked).map(box=>box.value);
  if(!networks.length||submit.disabled)return;
  const controls=[master,...boxes,submit];
  controls.forEach(el=>el.disabled=true);
  $('#error').textContent='';
  const files=[],warnings=[];
  try{
   for(const [i,id] of ids.entries()){
    progress.textContent='Preparing '+(i+1)+' / '+ids.length+' · '+db.variants[id].name;
    const rows=await api('packages',{id,networks},controller.signal);
    for(const row of rows){
     if(row.error)throw Error(db.variants[id].name+' · '+row.error);
     if(row.identicalExports?.length)warnings.push(duplicateMessage(row));
     files.push(row.id);
    }
   }
   if(warnings.length&&!confirm(warnings.join('\n')+'\nDownload the selected files anyway?')){
    progress.textContent='Review the creative settings before downloading.';
    controls.forEach(el=>el.disabled=false);
    return;
   }
   if(files.length===1&&networks[0]==='luna'){
    const a=document.createElement('a');
    a.href='/download/'+files[0];a.click();
    modal.close();
    return;
   }
   progress.textContent='Packing '+files.length+' files…';
   const response=await fetch('/api/bundle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:files}),signal:controller.signal});
   if(!response.ok)throw Error((await response.json()).error||response.statusText);
   const url=URL.createObjectURL(await response.blob());
   const a=document.createElement('a');
   a.href=url;a.download='Creatives.zip';a.click();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
   modal.close();
  }catch(err){
   if(controller.signal.aborted)return;
   $('#error').textContent=err.message;
   controls.forEach(el=>el.disabled=false);
  }
 };
}
function renderTable(){
 const query=$('#search').value.toLowerCase();
 let rows,columns,heading;
 if(concept){heading='Creatives';columns=['Creative Name','Build','Updated',''];rows=all('variants').filter(r=>db.versions[r.version]?.concept===concept.id);}
 else if(app){heading='Concepts';columns=['Concept Name','Creatives','Status','Updated',''];rows=children('concepts','app',app.id);}
 else{heading='Apps';columns=['App Name','Platforms','Concepts Total','Updated',''];rows=all('apps');}
 const matches=rows.filter(r=>r.name.toLowerCase().includes(query));
 if(concept)matches.sort((a,b)=>b.updated.localeCompare(a.updated));
 if(!matches.some(r=>r.id===selectedCreative))selectedCreative="";
 const selector=concept?'<div class="group"><select id="creativeSelect" aria-label="Select creative"><option value="">Select creative…</option>'+matches.map(r=>'<option value="'+r.id+'" '+(r.id===selectedCreative?'selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select><button id="renameSelected" '+(selectedCreative?'':'disabled')+'>Rename</button></div>':'';
 const body=matches.map(r=>{
 const url=concept?edit(r.id):href(app?'concept':'app',r.id);
 const name='<td><a class="rowname" href="'+url+'">'+(!app?icon(r):'')+esc(r.name)+'</a></td>';
 if(concept)return '<tr class="'+(r.id===selectedCreative?'selectedCreative':'')+'">'+name+'<td>'+esc(db.versions[r.version].name)+'</td><td>'+date(r.updated)+'</td><td class="tools"><a class="btn" title="Download networks" href="'+href('download',r.id)+'">⇩ Download</a> <button class="mini" aria-label="Creative actions" data-menu="'+r.id+'">⋮</button></td></tr>';
 if(app)return '<tr>'+name+'<td>'+all('variants').filter(v=>db.versions[v.version]?.concept===r.id).length+'</td><td><span class="tag">Draft</span></td><td>'+date(r.updated)+'</td><td class="tools"><button data-concept-rename="'+r.id+'">Rename</button></td></tr>';
 return '<tr>'+name+'<td>'+[r.ios&&'iOS',r.android&&'Android'].filter(Boolean).join(' · ')+'</td><td>'+children('concepts','app',r.id).length+'</td><td>'+date(r.updated)+'</td><td class="tools"><button class="mini" data-app="'+r.id+'" aria-label="Edit app">⋮</button></td></tr>';
 }).join('');
 $('#content').innerHTML='<div class="heading">'+heading+selector+'</div><div class="sheet"><table><thead><tr>'+columns.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table>'+(!body?'<div class="empty">No '+heading.toLowerCase()+' found.</div>':'')+'</div>';
 if(concept)addSelection(rows,matches);
}
function duplicateMessage(row){
 return 'AppLovin · '+row.variant+' has the same HTML as a previous export of '+row.identicalExports.join(', ')+'. Renaming a file does not change its content.';
}
function renderDownloads(){
 const missing=(!app.ios&&!app.android)?'Add an App Store or Google Play URL to enable Unity Ads and AppLovin.':!app.ios?'App Store URL is empty. Store-link networks will use Google Play.':!app.android?'Google Play URL is empty. Store-link networks will use App Store.':'';
 $('#content').innerHTML='<div class="export"><aside class="side"><small>CREATIVE</small><h2>'+esc(variant.name)+'</h2><p>'+esc(version.name)+'</p>'+link('Edit creative',edit(variant.id))+'</aside><section><div class="heading"><label><input type="checkbox" id="selectAll"> AD NETWORKS</label>'+btn('download','Download selected','primary')+'</div>'+(missing?'<p class="notice">'+esc(missing)+'</p>':'')+(packages.length?packages.map(r=>'<div class="net"><input type="checkbox" aria-label="'+names[r.network]+'" value="'+r.network+'" '+(r.error?'disabled':'')+'><strong>'+names[r.network]+'</strong><span class="size '+(r.error||r.fits===false?'bad':'')+'" title="'+esc(r.error||r.size+' bytes')+'">'+esc(r.error||mb(r.size))+'</span>'+(r.error?'':link('↓','/download/'+r.id))+'</div>').join(''):'<p>Preparing network files…</p>')+'</section></div>';
 const same=packages.find(r=>r.identicalExports?.length);
 const luna=packages.find(r=>r.network==='luna'&&!r.error);
 if(luna)$('#content aside').insertAdjacentHTML('beforeend','<p><a class="btn" href="/download/'+luna.id+'">↓ Download Luna ZIP</a></p>');
 if(same)$('#content section .heading').insertAdjacentHTML('afterend','<p class="notice">'+esc(duplicateMessage(same))+'</p>');
}
const field=(key,label,value='',type='text')=>'<label for="f-'+key+'">'+esc(label)+'</label><input id="f-'+key+'" name="'+key+'" type="'+type+'" value="'+esc(value)+'">';
const select=(key,label,items,val)=>'<label>'+esc(label)+'<select name="'+key+'">'+items.map(([k,v])=>'<option value="'+esc(k)+'" '+(k===val?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>';
function dialog(title,html,submit,run){
 $('#dialog h2').textContent=title;$('#inputs').innerHTML=html;$('#submit').textContent=submit;$('#error').textContent='';$('#dialog').showModal();
 $('#form').onsubmit=async e=>{e.preventDefault();$('#submit').disabled=true;try{await run(Object.fromEntries(new FormData(e.target)));$('#dialog').close();await load();}catch(err){$('#error').textContent=err.message;}finally{$('#submit').disabled=false;}};
}
function fileData(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});}
function appForm(a){
 dialog(a?'Edit the App':'New App',field('ios','Apple URL',a?.ios,'url')+field('android','Google Play URL',a?.android,'url')+field('name','App Name',a?.name)+'<label>App icon<input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label>',a?'Update App':'Create App',async d=>{
 const image=d.image;if(image.size>1024*1024)throw Error('Icon must be under 1 MiB.');
 await api('library',{action:'app',id:a?.id,name:d.name,ios:d.ios,android:d.android,icon:image.size?await fileData(image):a?.icon||''});
 });
}
async function action(which,id){
 let sources;
 if(which==='newVersion'){
  const ticket=token;
  try{sources=await api('sources');}
  catch(e){$('#status').textContent=e.message;return;}
  if(ticket!==token||$('#dialog').open)return;
 }
 if(which==='newApp'||which==='editApp')return appForm(which==='editApp'?app:null);
 if(which==='renameConcept'){
 const c=db.concepts[id]||concept;
 return dialog('Rename Concept',field('name','Concept Name',c.name),'Rename',d=>api('library',{...d,action:which,id:c.id,previousName:c.name}));
 }
 if(which==='newConcept')return dialog('New Concept',field('name','Concept Name'),'Create Concept',d=>api('library',{...d,action:'concept',app:app.id}));
 if(which==='newVersion' && !all('concepts').length){$('#status').textContent='Create an app and a concept first.';return;}
 if(which==='newVersion')return dialog('Add Build',field('name','Build Name')+select('concept','Destination concept',all('concepts').map(c=>[c.id,db.apps[c.app].name+' / '+c.name]),concept?.id)+select('source','Playable source',sources.map(s=>[s.id,s.name]),'workspace')+'<label>Or upload a standalone HTML / ZIP<input name="file" type="file" accept=".html,.htm,.zip"></label>','Add Build',async d=>{
 let src=d.source;if(d.file.size){if(d.file.size>32*1024*1024)throw Error('File exceeds 32 MiB.');src=(await api('import',{name:d.file.name,data:(await fileData(d.file)).split(',')[1]})).id;}
 const r=await api('library',{action:'version',source:src,name:d.name,concept:d.concept});location.hash=href('concept',d.concept);
 });
 if(which==='newCreative')return dialog('New Creative',field('name','Creative Name')+select('version','Source build',children('versions','concept',concept.id).map(v=>[v.id,v.name])),'Create Creative',d=>api('library',{...d,action:'variant'}));
 if(which==='renameBuild'){
 const build=db.versions[id];
 return dialog('Rename Build',field('name','Build Name',build.name),'Rename',d=>api('library',{...d,action:which,id,previousName:build.name}));
 }
 if(which==='rename')return dialog('Rename Creative',field('name','Creative Name',db.variants[id].name),'Rename',d=>api('library',{...d,action:which,id,revision:db.variants[id].revision}));
 if(which==='duplicate')return dialog('Duplicate Creative',field('name','Creative Name',db.variants[id].name+' Copy'),'Duplicate',d=>api('library',{...d,action:which,id}));
 if(which==='move'){
  const creative=db.variants[id];
  const targets=all('concepts').filter(c=>c.id!==concept.id)
   .sort((a,b)=>Number(b.app===app.id)-Number(a.app===app.id)||db.apps[a.app].name.localeCompare(db.apps[b.app].name)||a.name.localeCompare(b.name));
  if(!targets.length){$('#status').textContent='Create another concept before moving this creative.';return;}
  const options=targets.map(c=>[c.id,db.apps[c.app].name+' / '+c.name]);
  dialog('Move Creative','<p>'+esc(creative.name)+'</p>'+select('concept','Destination concept',[['','Select concept…'],...options],'')+
   '<p>The creative keeps its build and settings. Store links come from the destination app.</p>','Move',async d=>{
    await api('library',{action:'move',id,concept:d.concept,revision:creative.revision});
    selectedCreative=id;
    $('#search').value='';
    location.hash=href('concept',d.concept);
   });
  $('#inputs select').required=true;
  return;
 }
 if(which==='delete')return dialog('Delete Creative','<p>Delete <b>'+esc(db.variants[id].name)+'</b>?</p>','Delete',()=>api('library',{action:which,id}));
 if(which==='download'){
 const ids=[...document.querySelectorAll('.net input:checked')].map(el=>packages.find(r=>r.network===el.value).id);
 if(!ids.length){$('#status').textContent='Select at least one network.';return;}
 const a=document.createElement('a');a.href=ids.length===1?'/download/'+ids[0]:'/bundle/'+ids.join(',');a.click();
 }
}
function closeMenu(){document.querySelector('.menu')?.remove();}
document.addEventListener('click',e=>{
 const el=e.target.closest('button,a,input');if(!el){closeMenu();return;}
 if(el.dataset.menu){
 closeMenu();const menu=document.createElement('div');menu.className='menu';menu.dataset.id=el.dataset.menu;
 menu.innerHTML='<button data-build-rename="'+db.variants[el.dataset.menu].version+'">Rename Build</button>'+btn('rename','Rename Creative')+btn('duplicate','Duplicate')+btn('move','Move')+btn('delete','Delete');document.body.append(menu);
 const rect=el.getBoundingClientRect();menu.style.left=Math.min(innerWidth-165,rect.right-150)+'px';menu.style.top=Math.min(innerHeight-menu.offsetHeight-4,rect.bottom)+'px';return;
 }
 const id=el.closest('.menu')?.dataset.id;closeMenu();
 if(el.dataset.conceptRename)return action('renameConcept',el.dataset.conceptRename);
 if(el.dataset.buildRename)return action('renameBuild',el.dataset.buildRename);
 if(el.id==='renameSelected' && selectedCreative)return action('rename',selectedCreative);
 if(el.id==='batchDownload')return downloadCreatives();
 if(el.id==='clearChecks'){checkedCreatives.clear();syncSelection();return;}
 if(el.dataset.app)appForm(db.apps[el.dataset.app]);else if(el.dataset.action)action(el.dataset.action,id);
 if(el.id==='selectAll')document.querySelectorAll('.net input:not(:disabled)').forEach(n=>n.checked=el.checked);
});
document.addEventListener('change',e=>{
 if(e.target.matches('#checkVisible,[data-creative-check]')){
  const boxes=e.target.id==='checkVisible'?document.querySelectorAll('[data-creative-check]'):[e.target];
  for(const box of boxes){
   if(e.target.checked)checkedCreatives.add(box.value);
   else checkedCreatives.delete(box.value);
  }
  syncSelection();
 }
 if(e.target.id==='creativeSelect'){selectedCreative=e.target.value;renderTable();$('#creativeSelect').focus();}
});
$('#cancel').onclick=$('#close').onclick=()=>$('#dialog').close();$('#search').oninput=()=>{if(!variant)renderTable();};
window.addEventListener('focus',()=>{
 if(route==='concept' && !$('#dialog').open && !document.querySelector('.menu'))load();
});
window.addEventListener('hashchange',()=>{$('#search').value='';load();});load();
