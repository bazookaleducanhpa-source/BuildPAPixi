import {monitorPreview, mountPerformance} from './monitor.js';
const $=s=>document.querySelector(s);
const networks={pangle:'TikTok / Pangle',google:'Google Ads',mintegral:'Mintegral',unity:'Unity Ads',applovin:'AppLovin',web:'Web offline',luna:'Luna Concept (ZIP)'};
const mb=n=>(n/1e6).toFixed(3)+' MB';
const sources=new Map(), controls=new Map();
let replay=null,current, previewVersion=0, debounce;
const opt=(text,value)=>new Option(text,value);
const getPresets=()=>JSON.parse(localStorage.getItem('studio.presets.'+current.id)||'{}');
const checked=()=>Array.from($('#networks').querySelectorAll(':checked'),el=>el.value);
const values=()=>Object.fromEntries(current.fields.map(f=>{
    const el=controls.get(f.key);
    return [f.key,f.type==='image'?el.dataset.image:f.type==='boolean'?el.checked:f.type==='number'?el.valueAsNumber:el.value];
}));
async function post(path,body,signal){
    const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
    const result=await r.json();if(!r.ok)throw Error(result.error);return result;
}
function writeValues(data){
    for(const f of current.fields){
        const el=controls.get(f.key),v=data[f.key]??f.default;
        if(f.type==='image'){el.dataset.image=v;el.value='';}else if(f.type==='boolean')el.checked=v;else el.value=v;
    }
}
function presetMenu(){
    $('#presets').replaceChildren(opt('Chọn preset…',''),...Object.keys(getPresets()).map(v=>opt(v,v)));
}
function activate(){
    current=sources.get($('#source').value);localStorage.setItem('studio.source',current.id);
    $('#projectTitle').textContent=current.name;$('#sourceSize').textContent=mb(current.bytes)+' · HTML nguồn';
    $('#variant').value='';controls.clear();$('#fields').replaceChildren();
    for(const f of current.fields){
        const label=document.createElement('label');label.textContent=f.label||f.key;
        const el=document.createElement(f.type==='select'?'select':'input');
        if(f.type==='select')for(const o of f.options)el.add(opt(o,o));
        else el.type=f.type==='boolean'?'checkbox':f.type;
        for(const k of ['min','max','step'])if(f[k]!=null)el[k]=f[k];
        el.dataset.key=f.key;
        if(f.type==='number' && f.step==null)el.step='any';
        el.oninput=schedule;
        if(f.type==='image'){
            el.type='file';el.accept='image/png,image/jpeg,image/webp';el.oninput=null;
            el.onchange=()=>{
                const file=el.files[0];if(!file)return;
                if(file.size>2*1024*1024){$('#status').textContent='Ảnh tối đa 2 MiB.';el.value='';return;}
                const reader=new FileReader();reader.onload=()=>{el.dataset.image=reader.result;schedule();};reader.readAsDataURL(file);
            };
        }
        controls.set(f.key,el);label.append(el);$('#fields').append(label);
    }
    if(!current.fields.length)$('#fields').textContent='File này chưa khai báo playground-fields.';
    writeValues({});presetMenu();
    if(!creativeId)schedule();
}
async function listSources(selected){
    const entries=await (await fetch('/api/sources')).json();
    selectSource(entries,selected);
}
function selectSource(entries,selected){
    sources.clear();$('#source').replaceChildren();
    for(const s of entries){sources.set(s.id,s);$('#source').add(opt(s.name,s.id));}
    $('#source').value=sources.has(selected)?selected:'workspace';activate();
}
let rotationSession='';
function clearRotation(){
    rotationSession='';
    $('#rotationTools').hidden=!!replay || !controls.get('pauseSpin')?.checked || !controls.has('rotationZ');
    $('#liveRotation').value='';$('#copyRotation').disabled=true;$('#rotationNote').textContent='';
}
window.addEventListener('message',e=>{
    const data=e.data;
    if(e.source!==$('iframe').contentWindow || !rotationSession || data?.session!==rotationSession || data.type!=='studio-rotation')return;
    if(!Array.isArray(data.degrees)||data.degrees.length!==3||!data.degrees.every(Number.isFinite))return;
    $('#liveRotation').value=data.degrees.map(v=>v.toFixed(1)).join(', ');$('#copyRotation').disabled=false;
});
$('#copyRotation').onclick=async()=>{
    const el=$('#liveRotation');
    try{await navigator.clipboard.writeText(el.value);$('#rotationNote').textContent='Đã copy rotation.';}
    catch{el.focus();el.select();$('#rotationNote').textContent='Nhấn Ctrl+C để copy góc đã chọn.';}
};
$('#applyRotation').onclick=()=>{
    const parts=$('#rotationPaste').value.trim().split(/\s*,\s*/);
    const angles=parts.map(Number);
    if(parts.length!==3||parts.some(s=>!s)||angles.some(v=>!Number.isFinite(v))){
        $('#rotationNote').textContent='Nhập ba góc, ví dụ 15.0, 30.0, 0.0.';return;
    }
    ['X','Y','Z'].forEach((axis,i)=>controls.get('rotation'+axis).value=(Math.round(angles[i]*10)/10)%360);
    schedule();
};
let previewRequest,previewCache;
function schedule(){
    replay=null;clearRotation();
    previewRequest?.abort();
    const version=++previewVersion;clearTimeout(debounce);
    debounce=setTimeout(()=>preview(version),current.studioRenderer?150:280);
}
async function previewHTML(signal){
    if(replay)return (await post('replay',{id:replay.id},signal)).html;
    const settings=values();
    const key=current.studioRenderer==='pixi-v1'&&!current.levelPack
        ? [current.id,settings.studioQuality,settings.backgroundMusic].join(':') : null;
    if(key && previewCache?.key===key){
        for(const el of controls.values())if(!el.checkValidity())throw Error(el.validationMessage);
        delete settings.studioQuality;
        const encoded=JSON.stringify(settings).replaceAll('<','\\u003c');
        return previewCache.before+encoded+previewCache.after;
    }
    const {html}=await post('preview',{source:current.id,values:settings},signal);
    if(key && !signal.aborted){
        // Only these immutable bundles read settings solely from playgroundValues.
        const prefix='<script id="studio-settings">window.playgroundValues=';
        const index=html.indexOf(prefix), start=index+prefix.length;
        const end=html.indexOf(';</script>',start);
        if(index>=0 && end>start)previewCache={key,before:html.slice(0,start),after:html.slice(end)};
    }
    return html;
}
async function preview(version){
    previewRequest?.abort();
    previewRequest=new AbortController();
    try{
        $('#previewStatus').textContent='Đang cập nhật preview…';
        const html=await previewHTML(previewRequest.signal);
        if(version!==previewVersion)return;
        const frame=$('iframe');frame.onload=()=>{if(version===previewVersion)$('#previewStatus').textContent=(replay?networks[replay.network]+' · SDK mô phỏng · ':'Preview · ')+frame.style.width+' × '+frame.style.height;};
        clearRotation();resetChecks();
        const monitored=monitorPreview(html,version,replay);
        if(!$('#rotationTools').hidden){
            // crypto.randomUUID is unavailable on HTTP LAN origins.
            rotationSession=Array.from(crypto.getRandomValues(new Uint8Array(16)), n=>n.toString(16).padStart(2,'0')).join('');
            frame.srcdoc=monitored.replace(/<head\b[^>]*>/i,m=>m+'<script>window.studioRotationSession='+JSON.stringify(rotationSession)+'</script>');
        }else frame.srcdoc=monitored;
    }catch(e){if(version===previewVersion)$('#previewStatus').textContent=e.message;}
}
function resize(){
    const w=$('#width').valueAsNumber,h=$('#height').valueAsNumber;
    if(!(w>=160&&w<=3840&&h>=160&&h<=3840))return;
    const stage=$('.stage'),frame=$('iframe');
    Object.assign(frame.style,{width:w+'px',height:h+'px',transform:'translate(-50%,-50%) scale('+Math.min((stage.clientWidth-18)/w,(stage.clientHeight-18)/h)+')'});
    $('#previewStatus').textContent=(replay?networks[replay.network]+' · SDK mô phỏng · ':'Preview · ')+w+' × '+h+' CSS px';
}
new ResizeObserver(resize).observe($('.stage'));
$('#device').onchange=()=>{if($('#device').value!=='custom')[$('#width').value,$('#height').value]=$('#device').value.split(',');resize();};
for(const el of [$('#width'),$('#height')])el.oninput=()=>{$('#device').value='custom';resize();};
$('#rotate').onclick=()=>{[$('#width').value,$('#height').value]=[$('#height').value,$('#width').value];$('#device').value='custom';resize();};
$('#reload').onclick=()=>{clearTimeout(debounce);preview(++previewVersion);};
function resetChecks(){
    $('#sdkChecks').hidden=!replay || replay.network==='web';
    $('#nativeEnd').hidden=replay?.network!=='mintegral';
    for(const id of ['endCheck','gameEndCheck','ctaCheck'])$('#'+id).textContent='Chưa ghi nhận';
}
window.addEventListener('message',e=>{
    if(e.source!==$('iframe').contentWindow||!replay||e.data?.type!=='studio-sdk-check')return;
    const id={end:'endCheck',gameEnd:'gameEndCheck',endCTA:'ctaCheck'}[e.data.kind];
    if(id)$('#'+id).textContent='Đã gọi';
});
$('#source').onchange=activate;
$('#defaults').onclick=()=>{writeValues({});schedule();};
$('#save').onclick=()=>{
    const name=$('#variant').value.trim();if(!name){$('#status').textContent='Nhập tên phiên bản để lưu preset.';return;}
    try{localStorage.setItem('studio.presets.'+current.id,JSON.stringify({...getPresets(),[name]:values()}));}catch{$('#status').textContent='Bộ nhớ trình duyệt đã đầy.';return;}
    presetMenu();$('#presets').value=name;$('#status').textContent='Đã lưu preset '+name;
};
$('#presets').onchange=()=>{const name=$('#presets').value;if(name){writeValues(getPresets()[name]);$('#variant').value=name;schedule();}};
$('#upload').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    try{
        if(file.size>32*1024*1024)throw Error('File tối đa 32 MiB.');
        const encoded=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(file);});
        const s=await post('import',{name:file.name,data:encoded});await listSources(s.id);$('#status').textContent='Đã nhập '+s.name;
    }catch(err){$('#status').textContent=err.message;}finally{e.target.value='';}
};
function stores(){const show=checked().some(n=>['unity','applovin'].includes(n));$('#stores').hidden=!show;for(const el of $('#stores').elements)el.required=false;}
for(const [key,name] of Object.entries(networks)){
    const l=document.createElement('label'),el=document.createElement('input');l.className='choice';el.type='checkbox';el.value=key;el.checked=key==='pangle';el.onchange=stores;l.append(el,name);$('#networks').append(l);
}
async function history(){
    const rows=await(await fetch('/api/builds')).json();$('tbody').replaceChildren();$('#empty').hidden=!!rows.length;
    for(const r of rows){
        const tr=$('tbody').insertRow();tr.insertCell().textContent=networks[r.network];const file=document.createElement('small');file.textContent=r.downloadName||r.name;tr.cells[0].append(file);
        for(const value of [r.variant||r.source||'Sand Bucket',mb(r.htmlSize),mb(r.size),r.limit?(r.fits?'Đạt · 5 MB':'Vượt 5 MB'):'—'])tr.insertCell().textContent=value;
        tr.cells[3].title=r.size+' bytes';tr.cells[4].className=r.limit?(r.fits?'ok':'over'):'';
        const cell=tr.insertCell(),play=document.createElement('button');play.type='button';play.textContent='Xem thử';play.className='replay';
        play.onclick=()=>{clearTimeout(debounce);replay=r;preview(++previewVersion);$('.preview').scrollIntoView({block:'center'});};
        cell.append(play);
        const a=document.createElement('a');a.href='/download/'+r.id;a.textContent='Tải file ↓';cell.append(a);
    }
}
$('form').onsubmit=async e=>{
    e.preventDefault();if(!current)return;
    const nets=checked();if(!nets.length){$('#status').textContent='Chọn ít nhất một network.';return;}
    if(nets.some(n=>['unity','applovin'].includes(n))&&!$('#ios').value.trim()&&!$('#android').value.trim()){
        $('#status').textContent='Nhập ít nhất một URL App Store hoặc Google Play.';return;
    }
    $('#build').disabled=true;$('#status').textContent='Đang build '+nets.length+' network…';
    try{
        const rows=await post('export',{source:current.id,variant:$('#variant').value,values:values(),networks:nets,ios:$('#ios').value.trim(),android:$('#android').value.trim()});
        $('#status').textContent=rows.map(r=>networks[r.network]+' · '+r.size.toLocaleString('vi-VN')+' bytes').join('\n');await history();
    }catch(err){$('#status').textContent=err.message;}finally{$('#build').disabled=false;}
};
const creativeId=new URLSearchParams(location.search).get('creative');
async function openCreative(){
    if(!/^[a-f0-9]{32}$/.test(creativeId))throw Error('Creative not found.');
    const response=await fetch('/api/editor/'+creativeId);
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Không tải được dữ liệu.');
    const {creative:v,version,concept,app,source,choices}=data;
    selectSource([source],version.source);
    writeValues(v.values);$('#variant').value=v.name;
    const main=$('main');
    const bar=document.createElement('header');bar.className='editorBar';
    const brand=document.createElement('strong');brand.textContent='◈  Playable Studio';
    const title=document.createElement('span');title.textContent=version.name;
    const exit=document.createElement('a');exit.textContent='Exit Editor';exit.href='/#concept/'+concept.id;
    const save=document.createElement('button');save.type='button';save.textContent='Save Creative';save.className='editorSave';
    bar.append(brand,title,exit,save);
    const left=document.createElement('aside');left.className='editorLeft';
    const nameLabel=document.createElement('label');nameLabel.textContent='Creative Name';nameLabel.append($('#variant'));
    const sidebarTitle=document.createElement('div');sidebarTitle.className='creativeListTitle';
    const caption=document.createElement('h3');caption.textContent='Creatives';
    const add=document.createElement('button');add.type='button';add.textContent='＋ Add';
    add.onclick=async()=>{
        const name=window.prompt('New creative name');if(!name?.trim())return;
        try{const result=await post('library',{action:'variant',version:version.id,name});location.assign('/editor?creative='+result.id);}
        catch(err){$('#status').textContent=err.message;}
    };
    sidebarTitle.append(caption,add);
    const choose=document.createElement('select');choose.setAttribute('aria-label','Select creative');
    choices.forEach(x=>choose.add(opt(x.name,x.id)));choose.value=v.id;
    choose.onchange=()=>location.assign('/editor?creative='+choose.value);
    const intro=document.createElement('p');intro.textContent=app.name+' / '+concept.name;
    const download=document.createElement('a');download.href='/#download/'+v.id;download.textContent='Download networks ↗';
    const sharing=document.createElement('div');sharing.className='previewLinks';
    const play=document.createElement('a');play.href='/preview/'+v.id;play.target='_blank';play.rel='noopener';play.textContent='Play ↗';
    const copy=document.createElement('button');copy.type='button';copy.textContent='Copy link';
    const link=document.createElement('input');link.readOnly=true;link.hidden=true;link.setAttribute('aria-label','Link chơi');
    link.value=play.href;
    if(['localhost','127.0.0.1','[::1]'].includes(location.hostname)){
        const {origin}=await fetch('/api/share-origin').then(r=>r.json()).catch(()=>({}));
        if(origin)link.value=new URL(play.pathname,origin).href;
    }
    const note=document.createElement('small');note.textContent='Link dùng bản đã lưu gần nhất.';
    copy.onclick=async()=>{
        try{
            if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(link.value);
            else{
                link.hidden=false;link.focus();link.select();
                if(!document.execCommand('copy'))throw Error();
            }
            link.hidden=true;note.textContent='Đã sao chép link chơi.';
        }catch{
            link.hidden=false;link.focus();link.select();note.textContent='Chọn sao chép để lấy link chơi.';
        }
    };
    sharing.append(play,copy,link,note);
    const sections=document.createElement('h3');sections.textContent='Sections';sections.style.marginTop='30px';
    const filter=document.createElement('input');filter.type='search';filter.placeholder='Search settings';
    filter.oninput=()=>{for(const el of controls.values())el.parentElement.hidden=!el.parentElement.textContent.toLowerCase().includes(filter.value.toLowerCase());};
    const section=document.createElement('button');section.type='button';section.textContent='Game Settings';
    left.append(sidebarTitle,choose,nameLabel,intro,sharing,download,sections,filter,section,$('#status'));
    const middle=$('.preview');const right=document.createElement('section');right.className='editorFields';
    const h=document.createElement('h3');h.textContent='Game Settings';right.append(h,$('#fields'),$('#rotationTools'),$('#defaults'));
    document.querySelector('body>header').replaceWith(bar);main.className='editorGrid';main.replaceChildren(left,middle,right);
    document.body.className='creativeEditor';
    mountPerformance(right);
    section.onclick=()=>{right.querySelector('#settingsTab').click();right.scrollIntoView({block:'nearest'});};
    let revision=v.revision;
    const snapshot=()=>JSON.stringify([$('#variant').value,values()]);
    let saved=snapshot();
    async function saveCreative(){
        if(save.disabled)return false;
        save.disabled=true;
        try{
            const pending=snapshot();
            const selected=values();
            await post('library',{action:'save',id:v.id,revision,name:$('#variant').value,values:selected});
            saved=pending;
            revision++;choose.selectedOptions[0].textContent=JSON.parse(saved)[0];
            $('#status').textContent='Creative saved.';
            return true;
        }catch(err){$('#status').textContent=err.message;return false;}finally{save.disabled=false;}
    }
    save.onclick=saveCreative;
    download.onclick=async event=>{
        if(snapshot()===saved)return;
        event.preventDefault();
        if(confirm('Save your changes before opening Downloads?')&&await saveCreative()&&snapshot()===saved){
            location.assign(download.href);
        }
    };
    // Rotation controls and preview are shared with the standalone Playground.
    document.documentElement.classList.remove('openingCreative');
    resize();preview(++previewVersion);
}
if(creativeId)openCreative().catch(e=>$('#editorLoading p').textContent=e.message);
else Promise.all([listSources(localStorage.getItem('studio.source')),history()]).then(async()=>{
    const id=new URLSearchParams(location.search).get('artifact');
    if(id){const rows=await(await fetch('/api/builds')).json();const row=rows.find(x=>x.id===id);if(!row)throw Error('Artifact not found');clearTimeout(debounce);replay=row;await preview(++previewVersion);}
}).catch(e=>$('#status').textContent=e.message);
