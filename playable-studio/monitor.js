// Serialized into the sandboxed Editor iframe only. No changes to exported HTML.
function observeGame(session,networkReplay){
    const send=(kind,sample)=>parent.postMessage({type:'studio-monitor',session,kind,sample},'*');
    addEventListener('pointerdown',()=>send('first'),{once:true,capture:true});
    addEventListener('DOMContentLoaded',()=>send('impression'),{once:true});
    // The game may dispatch playable-end and synchronously call gameEnded.
    // Count the signal once, but keep repeated explicit SDK calls distinct.
    let pending=0;
    addEventListener('playable-end',()=>{
        pending++;
        queueMicrotask(()=>{if(pending){pending--;send('end')}});
    });
    window.gameEnded=()=>{if(pending)pending--;send('end')};
    // Mintegral forwards playable-end to gameEnd in the same dispatch.
    addEventListener('studio-native-end',()=>{if(!pending)send('end')});
    if(!networkReplay){
        const install=()=>send('install');
        window.gameEnd=window.gameEnded;
        window.install=window.playableInstall=window.openAppStore=install;
        window.mraid={open:install,isViewable:()=>true,getState:()=>'default',addEventListener(){}};
        window.ExitApi={exit:install};
        window.open=()=>{install();return null};
        addEventListener('click',e=>{
            const link=e.target.closest?.('#download,#endCTA,[data-playable-cta],a[download],a[href*="play.google.com/"],a[href*="apps.apple.com/"]');
            if(!link)return;
            e.preventDefault();
            e.stopImmediatePropagation();
            install();
        },true);
    }

    let calls=0,triangles=0,glSeen=false;
    for(const proto of [window.WebGLRenderingContext?.prototype,window.WebGL2RenderingContext?.prototype]){
        if(!proto)continue;
        for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
            const original=proto[key];
            if(!original)continue;
            proto[key]=function(...args){
                glSeen=true;
                calls++;
                const count=args[key.startsWith('drawArrays')?2:1];
                const instances=key.endsWith('Instanced')?args.at(-1):1;
                if(args[0]===4)triangles+=Math.floor(count/3)*instances;
                if(args[0]===5||args[0]===6)triangles+=Math.max(0,count-2)*instances;
                return original.apply(this,args);
            };
        }
    }
    let longTasks=null;
    if(window.PerformanceObserver?.supportedEntryTypes?.includes('longtask')){
        longTasks=0;
        new PerformanceObserver(list=>{
            longTasks+=list.getEntries().filter(entry=>entry.name==='self').length;
        }).observe({type:'longtask'});
    }
    let start,last,frames=0,worst=0,bins=[0,0,0];
    function tick(now){
        requestAnimationFrame(tick);
        if(last==null||document.hidden){
            start=last=now;frames=worst=calls=triangles=0;bins=[0,0,0];return;
        }
        const dt=now-last;
        last=now;
        frames++;
        worst=Math.max(worst,dt);
        bins[dt<=17?0:dt<=34?1:2]++;
        const elapsed=now-start;
        if(elapsed<1000)return;
        send('sample',{fps:1000*frames/elapsed,avg:elapsed/frames,worst,bins,frames,
            heap:performance.memory?.usedJSHeapSize/1048576,longTasks,
            calls:glSeen?calls/frames:null,triangles:glSeen?triangles/frames:null});
        if(longTasks!==null)longTasks=0;
        start=now;frames=worst=calls=triangles=0;bins=[0,0,0];
    }
    document.addEventListener('visibilitychange',()=>last=null);
    requestAnimationFrame(tick);
}

const $=s=>document.querySelector(s);
const head=$('.preview-head');
const labels={install:'Install',end:'Game End',first:'First interaction',impression:'Impression'};
const panel=document.createElement('div');
panel.className='monitorTools';
panel.innerHTML=`<button type="button" id="eventToggle" aria-expanded="false" aria-controls="eventList">Events <b>0</b></button>
<button type="button" id="perfToggle" aria-controls="performancePanel" aria-expanded="false">Performance <b>— FPS</b></button>
<div id="eventList" hidden>${Object.entries(labels).map(([id,label])=>`<div data-event="${id}"><i></i>${label}<b>0</b></div>`).join('')}</div>
<div id="eventNotice" role="status" hidden><div id="installNotice" hidden></div><div id="endNotice" hidden></div></div>`;
head.insertBefore(panel,$('#reload'));
const perf=document.createElement('section');
perf.id='performancePanel';
perf.hidden=true;
perf.innerHTML=`<h3>Playable Performance</h3>
<div class="fpsReadout"><strong>—</strong> FPS <span>Last 30 s</span></div>
<svg viewBox="0 0 300 80" role="img" aria-label="FPS over time"><path d="M0 20H300M0 40H300M0 60H300" stroke="#e2e3ef"/><polyline fill="none" stroke="#7953da" stroke-width="2.5"/></svg>
<h4>Frame timing</h4>
<div class="metric">Average frame time <b id="avgMs"></b></div>
<div class="metric">Longest frame <b id="worstMs"></b></div>
<div class="metric">Long tasks ≥ 50 ms <b id="longTasks"></b></div>
<div class="frameBands"></div>
<div class="bandsKey">${['≤ 17 ms','17–34 ms','> 34 ms'].map(x=>`<div class="metric"><i></i>${x}<b></b></div>`).join('')}</div>
<h4>WebGL · per frame</h4>
<div class="metric">Draw calls <b id="drawCalls"></b></div>
<div class="metric">Triangles <b id="triangles"></b></div>
<h4>Browser memory</h4>
<div class="metric">JS heap <b id="heap"></b></div>
<small>FPS theo nhịp khung hình của trình duyệt. Thống kê mỗi giây. JS heap có thể gồm cả Editor. Dấu — khi không có dữ liệu.</small>`;
head.after(perf);
let settings,session,counts,total,history=[];
const timers=new Map();
function showPerf(open){
    perf.hidden=!open;
    $('#perfToggle').setAttribute('aria-expanded',String(open));
    if(settings){
        settings.hidden=open;
        $('#settingsTab').setAttribute('aria-pressed',String(!open));
        $('#performanceTab').setAttribute('aria-pressed',String(open));
        if(open&&matchMedia('(max-width:800px)').matches)perf.scrollIntoView({block:'nearest'});
    }
}
export function mountPerformance(right){
    settings=document.createElement('div');
    settings.append(...right.children);
    const tabs=document.createElement('nav');
    tabs.className='inspectorTabs';
    tabs.innerHTML='<button id="settingsTab" type="button">Game Settings</button><button id="performanceTab" type="button">Performance</button>';
    right.append(tabs,settings,perf);
    $('#settingsTab').onclick=()=>showPerf(false);
    $('#performanceTab').onclick=()=>showPerf(true);
    showPerf(false);
}
$('#perfToggle').onclick=()=>showPerf(perf.hidden);
function showEvents(open){
    $('#eventList').hidden=!open;
    $('#eventToggle').setAttribute('aria-expanded',String(open));
    $('#eventNotice').hidden=open||!timers.size;
}
$('#eventToggle').onclick=()=>showEvents($('#eventList').hidden);
document.addEventListener('pointerdown',e=>{if(!panel.contains(e.target))showEvents(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape')showEvents(false)});
function record(kind){
    if(!Object.hasOwn(labels,kind))return;
    const row=$('[data-event="'+kind+'"]');
    row.querySelector('b').textContent=++counts[kind];
    $('#eventToggle b').textContent=++total;
    if(kind!=='install'&&kind!=='end')return;
    row.classList.add('recent');
    clearTimeout(timers.get(kind));
    const notice=$('#'+kind+'Notice');
    notice.textContent=labels[kind]+' · '+counts[kind];
    notice.hidden=false;
    $('#eventNotice').hidden=!$('#eventList').hidden;
    timers.set(kind,setTimeout(()=>{
        notice.hidden=true;
        timers.delete(kind);
        row.classList.remove('recent');
        if(!timers.size)$('#eventNotice').hidden=true;
    },2200));
}
function plot(s){
    if(!Array.isArray(s?.bins)||s.bins.length!==3||![s.fps,s.avg,s.worst,s.frames,...s.bins].every(Number.isFinite)||s.frames<=0)return;
    history.push(s.fps);
    if(history.length>30)history.shift();
    const max=Math.max(60,...history);
    perf.querySelector('polyline').setAttribute('points',history.map((f,i)=>[300-(history.length-i-1)*10,78-75*f/max].join(',')).join(' '));
    $('#perfToggle b').textContent=Math.round(s.fps)+' FPS';
    $('.fpsReadout strong').textContent=s.fps.toFixed(1);
    $('#avgMs').textContent=s.avg.toFixed(1)+' ms';
    $('#worstMs').textContent=s.worst.toFixed(1)+' ms';
    const rates=s.bins.map(n=>100*n/s.frames);
    perf.querySelectorAll('.bandsKey b').forEach((el,i)=>el.textContent=rates[i].toFixed(1)+'%');
    $('.frameBands').style.background=`linear-gradient(to right,#20b58a ${rates[0]}%,#f5bc48 ${rates[0]}% ${rates[0]+rates[1]}%,#ed6681 0)`;
    for(const [key,value] of [['drawCalls',s.calls],['triangles',s.triangles],['heap',s.heap],['longTasks',s.longTasks]]){
        $('#'+key).textContent=Number.isFinite(value)?(key==='heap'?value.toFixed(1)+' MB':Math.round(value).toLocaleString('en')):'—';
    }
}
window.addEventListener('message',e=>{
    if(e.source!==$('iframe').contentWindow||!counts)return;
    const data=e.data;
    if(data?.type==='studio-sdk-check'&&['endCTA','earlyCTA'].includes(data.kind))record('install');
    if(data?.type!=='studio-monitor'||data.session!==session)return;
    if(data.kind==='sample')plot(data.sample);
    else if(typeof data.kind==='string')record(data.kind);
});
export function monitorPreview(html,version,replay){
    session=version;total=0;history=[];counts={};
    for(const timer of timers.values())clearTimeout(timer);
    timers.clear();
    $('#installNotice').hidden=$('#endNotice').hidden=true;
    $('#eventNotice').hidden=true;
    $('#eventToggle b').textContent='0';
    for(const kind of Object.keys(labels)){
        counts[kind]=0;
        const row=$('[data-event="'+kind+'"]');
        row.classList.remove('recent');
        row.querySelector('b').textContent='0';
    }
    $('#perfToggle b').textContent='— FPS';
    perf.querySelectorAll('b,strong').forEach(el=>el.textContent='—');
    perf.querySelector('polyline').removeAttribute('points');
    $('.frameBands').style.background='';
    const script='<script>('+observeGame.toString()+')('+version+','+!!(replay&&replay.network!=='web')+')</script>';
    return /<head\b[^>]*>/i.test(html)?html.replace(/<head\b[^>]*>/i,m=>m+script):script+html;
}
