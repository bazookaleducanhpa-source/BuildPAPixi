import { Application, Geometry, Mesh, Shader, Container, Graphics, Rectangle, Text, Sprite, Texture, Assets, BLEND_MODES } from 'pixi.js';
import {studioPercentages} from './percentages.js';
import { settings as cfg } from './settings.js';
import { readLevel } from './levels.js';
const level=readLevel(cfg.level);
if(cfg.endLogo)document.querySelector('#endTitle img').src=cfg.endLogo;
let selectedCount=0;
const clockText=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');

const app = new Application({width:400,height:800,backgroundAlpha:0,antialias:true,resolution:Math.min(devicePixelRatio,2)});
document.querySelector('main').prepend(app.view);
const art = Object.fromEntries(await Promise.all(
    ['ModelBlaster','PixelLandHand','dock','confetti_0','glow1_3','cloud_2x2_hardshadow_2'].map(async name =>
        [name,await Assets.load(window.embeddedArt?.[name+'.png'] ?? './art/'+name+'.png')])
));
const poses=Array.from({length:13},(_,i)=>new Texture(art.ModelBlaster.baseTexture,new Rectangle(96*i,0,96,96)));
const burstLayer=new Container();
const bursts=[];
const flat = new Graphics();
const board = new Container();
const sculpture = new Graphics();
const stream=new Graphics();
app.stage.addChild(flat, sculpture, board, stream);
const input = new Container();
const hint = new Graphics();
hint.eventMode = 'none';
const hand=new Sprite(art.PixelLandHand);
hand.anchor.set(.16,.1);hand.width=68;hand.height=69;
const guide=new Container();
guide.eventMode='none';
// Same squared ellipse distance and feather curve as TutorialSpotlights.shader.
const spotlight=Shader.from(`
    attribute vec2 aVertexPosition;
    uniform mat3 projectionMatrix,translationMatrix;
    varying vec2 position;
    void main(){
        position=aVertexPosition;
        gl_Position=vec4((projectionMatrix*translationMatrix*vec3(position,1.)).xy,0.,1.);
    }`,`
    precision highp float;
    varying vec2 position;
    uniform vec4 modelOpening,bucketOpening;
    float outsideOpening(vec4 opening){
        vec2 d=(position-opening.xy)/max(opening.zw,vec2(.0001));
        return smoothstep(.82,1.12,dot(d,d));
    }
    void main(){
        float alpha=.74*outsideOpening(modelOpening)*outsideOpening(bucketOpening);
        gl_FragColor=vec4(vec3(.075,.045,.1)*alpha,alpha);
    }`,{modelOpening:new Float32Array(4),bucketOpening:new Float32Array(4)});
const quad=new Geometry().addAttribute('aVertexPosition',new Float32Array([0,0,400,0,400,800,0,800]),2)
    .addIndex([0,1,2,0,2,3]);
const shadePanel=new Mesh(quad,spotlight);
const instruction=new Text(cfg.instruction,{
    fontFamily:'Arial',fontSize:24,fontWeight:'bold',fill:cfg.instructionColor,stroke:0x322b40,strokeThickness:4
});
instruction.anchor.set(.5);
guide.addChild(shadePanel,instruction);
hint.addChild(guide);guide.addChild(hand);
let tutorialColumn=-1;
function startGuide(visible){
    const colors=new Set(visible.map(({f})=>f.v.c));
    tutorialColumn=cfg.tutorial?queues.findIndex(q=>q.length && colors.has(q[0].c)):-1;
    guide.visible=tutorialColumn>=0;
}
function updateGuideOpenings(){
    const bounds=sculpture.getLocalBounds();
    spotlight.uniforms.modelOpening.set([bounds.x+bounds.width/2,bounds.y+bounds.height/2,bounds.width*.61,bounds.height*.61]);
    spotlight.uniforms.bucketOpening.set([queueX(tutorialColumn),583,35,32]);
    instruction.position.set(200,(bounds.bottom+553)/2);
}

app.stage.addChild(hint, input,burstLayer);
let tutorialTime=0;
const stageScale=400/540;
const flying=new Container();
app.stage.addChild(flying);
const radians=Math.PI/180;
let drag=null, basis, yawSpeed=0, pitchSpeed=0, sinceRelease=2;
let frameYaw=0,framePitch=0;
function initialBasis(){
    // Columns of the model-to-camera rotation for the authored starting pose.
    const c=Math.cos(2.8),s=Math.sin(2.8),v=Math.atan2(1.8,7.6);
    const cv=Math.cos(v),sv=Math.sin(v);
    return [[0,c*cv+s*sv,s*cv-c*sv],[-1,0,0],[0,-s*cv+c*sv,c*cv+s*sv]];
}
// Incremental axis-angle rotations about the camera axes let diagonal and
// vertical drags continue through the poles without changing handedness.
function rotateModel(pitch,yaw,roll=0){
    const length=Math.hypot(pitch,yaw,roll);
    if(!length)return;
    const x=pitch/length,y=yaw/length,z=roll/length;
    const c=Math.cos(length*radians),s=Math.sin(length*radians);
    for(const axis of basis){
        const [a,b,d]=axis,k=(x*a+y*b+z*d)*(1-c);
        axis[0]=a*c+(y*d-z*b)*s+x*k;
        axis[1]=b*c+(z*a-x*d)*s+y*k;
        axis[2]=d*c+(x*b-y*a)*s+z*k;
    }
}
// Recover the offset from the authored pose. Unity Euler applies Z, then X, then Y.
function reportSetupRotation(){
    if(!cfg.pauseSpin || !window.studioRotationSession || window===parent)return;
    const base=initialBasis();
    const matrix=(row,col)=>basis.reduce((sum,axis,i)=>sum+axis[row]*base[i][col],0);
    const x=Math.asin(Math.max(-1,Math.min(1,-matrix(1,2))));
    const singular=Math.abs(Math.cos(x))<1e-6;
    const y=singular?Math.atan2(-matrix(2,0),matrix(0,0)):Math.atan2(matrix(0,2),matrix(2,2));
    const z=singular?0:Math.atan2(matrix(1,0),matrix(1,1));
    const degrees=[x,y,z].map(a=>Math.round(((a/radians+360)%360)*10)/10%360);
    parent.postMessage({type:'studio-rotation',session:window.studioRotationSession,degrees},'*');
}
function sampleMomentum(dt){
    const factor=1-Math.pow(.65,60*dt);
    yawSpeed+=(frameYaw/dt-yawSpeed)*factor;
    pitchSpeed+=(framePitch/dt-pitchSpeed)*factor;
    const scale=Math.min(1,60/(Math.hypot(yawSpeed,pitchSpeed)||1));
    yawSpeed*=scale;pitchSpeed*=scale;
    frameYaw=framePitch=0;
}
function movePointer(e){
    if(drag?.id!==e.pointerId)return;
    const yaw=(e.clientX-drag.x)*.2,pitch=(e.clientY-drag.y)*.2;
    rotateModel(pitch,yaw);frameYaw+=yaw;framePitch+=pitch;
    drag.x=e.clientX;drag.y=e.clientY;reportSetupRotation();
}
app.view.addEventListener('pointerdown',e=>{
    const rect=app.view.getBoundingClientRect(),y=(e.clientY-rect.top)*800/rect.height;
    if(finished||(tutorialColumn>=0 && !(cfg.pauseSpin && window.studioRotationSession))||drag||e.button!==0||y<83||y>460)return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    yawSpeed=pitchSpeed=frameYaw=framePitch=0;
    app.view.setPointerCapture(e.pointerId);
});
app.view.addEventListener('pointermove',movePointer);
for(const type of ['pointerup','pointercancel','lostpointercapture']){
    app.view.addEventListener(type,e=>{
        if(drag?.id!==e.pointerId)return;
        if(type==='pointerup'){
            movePointer(e);
            if(frameYaw||framePitch)sampleMomentum(1/60);
        }else yawSpeed=pitchSpeed=0;
        drag=null;sinceRelease=0;
    });
}
function advanceRotation(dt){
    if(dt<=0)return;
    if(drag){sampleMomentum(dt);return;}
    if(cfg.pauseSpin){yawSpeed=pitchSpeed=0;return;}
    sinceRelease+=dt;
    let speed=Math.hypot(yawSpeed,pitchSpeed);
    if(speed>5){
        rotateModel(pitchSpeed*dt,yawSpeed*dt);
        const decay=Math.pow(.08,dt);
        yawSpeed*=decay;pitchSpeed*=decay;
    }else{yawSpeed=pitchSpeed=speed=0;}
    const resume=docks.some(Boolean)?Math.min(1,Math.max(0,sinceRelease-1))**2:1;
    const spin=10*dt*resume*(1-Math.min(1,speed/10));
    rotateModel(0,spin*Math.SQRT1_2,spin*Math.SQRT1_2);
}
const timer = document.querySelector('time');
const end = document.querySelector('#end');
const palette = level.palette.map(hex => parseInt(hex,16));
const [nx,ny,nz] = level.grid;
const columns = [...new Set(level.buckets.map(b => b[1]))].sort();
const dockX = i => 79 + i*61;
const queueX = i => 200 + (i-(columns.length-1)/2)*64;
let voxels, queues, docks, time, running, finished, accumulator, particles;
function shade(color, factor) {
    return [16,8,0].reduce((v,shift) => v | Math.min(255,Math.round(((color>>shift)&255)*factor))<<shift,0);
}
let faces=[],surfaceDirty=true;
function reset() {
    surfaceDirty=true;
    voxels = level.cells.flatMap((c,i) => c===255 ? [] : [{id:i,c,x:i%nx-(nx-1)/2,y:Math.floor(i/(nx*nz))-(ny-1)/2,z:Math.floor(i/nx)%nz-(nz-1)/2}]);
    queues = columns.map(()=>[]); docks=Array(5).fill(null);particles=[];
    // Split each colour's voxel count in proportion to the authored bucket capacities.
    const counts = {}, totals = {}, assigned = {}, cumulative = {};
    for(const {c} of voxels) counts[c]=(counts[c]||0)+1;
    for(const [c,,cap] of level.buckets) totals[c]=(totals[c]||0)+cap;
    for(const [c,col,cap] of level.buckets){
        cumulative[c]=(cumulative[c]||0)+cap;
        const target=Math.round(counts[c]*cumulative[c]/totals[c]);
        queues[columns.indexOf(col)].push({c,need:target-(assigned[c]||0),got:0,pending:0});
        assigned[c]=target;
    }
    flying.removeChildren().forEach(child=>child.destroy({children:true}));
    drag=null;basis=initialBasis();rotateModel(0,0,cfg.rotationZ);rotateModel(cfg.rotationX,0,0);rotateModel(0,cfg.rotationY,0);reportSetupRotation();yawSpeed=pitchSpeed=frameYaw=framePitch=0;sinceRelease=2;for(const fx of bursts)fx.sprite.destroy();
    bursts.length=0;tutorialTime=0; selectedCount=0;time=cfg.seconds; accumulator=0; running=false;finished=false;
    timer.hidden=!cfg.timer;document.querySelector('#download').hidden=!cfg.download;timer.textContent=clockText(time);end.hidden=true;document.querySelector('header').inert=false; drawBoard();drawModel(true);drawHint(0);
}
function project(v){
    const [x,y,z]=basis;
    const cx=x[0]*v.x+y[0]*v.y+z[0]*v.z;
    const cy=x[1]*v.x+y[1]*v.y+z[1]*v.z;
    return {x:200+cfg.positionX+cx*8.1*cfg.scale,y:234-cfg.positionY+(cx*.55-cy*7.81-cfg.positionZ*.23)*cfg.scale,d:x[2]*v.x+y[2]*v.y+z[2]*v.z+cfg.positionZ};
}
function drawModel(openGuide=false){
    sculpture.clear();
    const origin=project({x:0,y:0,z:0});
    const axes=[[1,0,0],[0,1,0],[0,0,1]].map(([x,y,z])=>{
        const q=project({x,y,z});
        return {x:q.x-origin.x,y:q.y-origin.y,d:q.d};
    });
    if(surfaceDirty){
        const occupied=new Set(voxels.map(v=>v.id));
        faces=[];
        for(const v of voxels){
            for(let axis=0;axis<3;axis++){
                const coord=[v.x+(nx-1)/2,v.y+(ny-1)/2,v.z+(nz-1)/2][axis];
                for(const sign of [-1,1]){
                    const next=coord+sign;
                    if(next>=0 && next<[nx,ny,nz][axis] && occupied.has(v.id+sign*[1,nx*nz,nx][axis]))continue;
                    faces.push({v,axis,sign});
                }
            }
        }
        surfaceDirty=false;
    }
    const visible=[];
    for(const f of faces){
        const n=axes[f.axis],u=axes[(f.axis+1)%3],w=axes[(f.axis+2)%3];
        if((u.x*w.y-u.y*w.x)*f.sign>=0)continue;
        const center=project(f.v);
        visible.push({x:center.x+.5*n.x*f.sign,y:center.y+.5*n.y*f.sign,d:center.d+.5*n.d*f.sign,u,w,f});
    }
    visible.sort((a,b)=>a.d-b.d);
    for(const {x,y,u,w,f} of visible){
        const base=palette[f.v.c];
        const light=1.02+.21*axes[f.axis].d*f.sign-.022*axes[f.axis].y*f.sign;
        const noise=((Math.imul(f.v.id+1,2654435761)>>>16)%17-8)*.012;
        sculpture.beginFill(shade(base,light+noise))
            .drawPolygon(x-(u.x+w.x)*.51,y-(u.y+w.y)*.51,x+(u.x-w.x)*.51,y+(u.y-w.y)*.51,
                x+(u.x+w.x)*.51,y+(u.y+w.y)*.51,x+(w.x-u.x)*.51,y+(w.y-u.y)*.51).endFill();
        for(let i=0;i<8;i++){
            const seed=Math.imul(f.v.id+37*i+1,1597334677)>>>0;
            const a=(seed%89)/100-.44,b=((seed>>>10)%89)/100-.44;
            sculpture.beginFill(i%2===0?0xffffff:0x362e28,i%2===0?.29:.2).drawRect(x+u.x*a+w.x*b,y+u.y*a+w.y*b,1.1,1.1).endFill();
        }
    }
    if(openGuide)startGuide(visible);
    if(guide.visible)updateGuideOpenings();
    drawStream();
}
// SandFlightPath.Evaluate and GrainPoint, projected into the 400px playfield.
function grainPoint(f,g,t){
    const landingY=485+(f.bucket.offset||0)+surfaceHeight(f.bucket)+f.depth;
    const y=f.y+(landingY-f.y)*t*t;
    const progress=Math.min(1,Math.max(0,(y-f.y)/(f.entryY-f.y))/.88);
    const corner=Math.max(0,(progress-.55)/.45);
    const blend=(progress<=.55?progress:.55+.45*(corner-.5*corner*corner))/.775;
    const phase=g.phase+t*.8*Math.PI*2, radius=g.swirl*Math.sin(t*Math.PI);
    return {x:f.x+(f.tx-f.x)*blend+g.dx*(1-t)**2+Math.cos(phase)*radius,
        y:y+g.dy*(1-t)**2+Math.sin(phase)*radius};
}
function drawStream(){
    stream.clear();
    const density=Math.min(3,300/Math.max(1,particles.length));
    for(const f of particles){
        for(let i=0;i<f.grains.length;i++){
            const g=f.grains[i];
            if(i+g.keep>density)continue;
            const age=f.age*g.speed,t=age/f.duration;
            if(t<0||t>=1)continue;
            const head=grainPoint(f,g,t);
            const tail=grainPoint(f,g,Math.max(0,age-.1*g.speed)/f.duration);
            const dx=head.x-tail.x,dy=head.y-tail.y,length=Math.hypot(dx,dy);
            const ux=length?dx/length:0,uy=length?dy/length:1;
            const w=(.18+.02*t*t*(3-2*t))*60*stageScale*g.width*Math.min(1,(1-t)/.03);
            const trail=Math.min(length,1.5*w)+.088*w;
            const {x,y}=head;
            stream.beginFill(g.rim).drawPolygon(x-uy*w*.25,y+ux*w*.25,
                x-ux*trail,y-uy*trail,x+uy*w*.25,y-ux*w*.25).endFill();
            const poly=[];
            for(let k=0;k<6;k++){
                const a=k*Math.PI/3+g.phase,r=w*(k%2?.38:.46);
                poly.push(x+r*Math.cos(a),y+r*Math.sin(a));
            }
            stream.beginFill(g.color).drawPolygon(poly).endFill();
        }
    }
}
function bucket(parent,x,y,b,closed=false){
    const sprite=new Sprite(poses[closed?12:0]);
    sprite.anchor.set(.5);sprite.position.set(x,y);sprite.width=62;sprite.height=62;
    const bucketColors={3:0xe0eeff,22:0xb94943,2:0xffba81,1:0xbac3d4};
    sprite.tint=bucketColors[b.c]??palette[b.c];
    parent.addChild(sprite);
    return sprite;
}
const dockViews=new Map();
studioPercentages(app,dockViews,()=>guide.visible||finished);
function createDockBucket(b,i){
    const group=new Container();
    group.position.set(dockX(i),485);board.addChild(group);
    bucket(group,0,0,b);
    const sand=new Graphics(),mouth=new Graphics();
    mouth.beginFill(0xffffff).drawEllipse(0,-9,19,13).endFill();
    group.addChild(sand,mouth);sand.mask=mouth;
    const label=new Text('',{fontFamily:'Arial',fontSize:12,fontWeight:'bold',fill:'white',stroke:'#44394c',strokeThickness:3});
    label.anchor.set(.5);label.y=13;group.addChild(label);
    dockViews.set(b,{group,sand,label,last:-1});
}
function surfaceHeight(b){return 3-13*b.got/b.need;}
function updateDockViews(dt){
    let cleared=false;
    for(const [b,view] of dockViews){
        const {group,sand,label}=view;
        b.hitPause=Math.max(0,(b.hitPause||0)-dt);
        b.bounceAge=(b.bounceAge??1)+dt;
        const wave=b.bounceAge/.24;
        b.offset=wave<1?-5*Math.sin(2*Math.PI*wave)*(1-wave):0;
        group.y=485+b.offset;
        group.scale.set(1+b.offset*.006,1-b.offset*.006);
        if(view.last!==b.got){
            view.last=b.got;
            sand.clear();label.text=b.got?Math.floor(100*b.got/b.need)+'%':'';
            if(b.got){
                const fill=b.got/b.need,h=surfaceHeight(b),width=15+4*fill;
                const color=palette[b.c];
                sand.beginFill(shade(color,.85)).drawEllipse(0,h+1,width,8).endFill();
                sand.beginFill(shade(color,1.18)).drawEllipse(0,h,width,7.5).endFill();
                for(let i=0;i<64;i++){
                    const a=i*2.39996,r=Math.sqrt((i+.5)/64);
                    sand.beginFill(i%2?0xffffff:0x211915,i%2?.38:.27)
                        .drawCircle(Math.cos(a)*r*width,h+Math.sin(a)*r*7.1,.65).endFill();
                }
            }
        }
        if(b.got===b.need){
            b.fullAge=(b.fullAge||0)+dt;
            const u=Math.min(1,b.fullAge/.45);
            group.y=485-15*Math.sin(Math.PI*u);
            if(u===1){
                const slot=docks.indexOf(b);
                clearBurst(slot,palette[b.c]);docks[slot]=null;cleared=true;
            }
        }
    }
    if(cleared)drawBoard();
}
const queueViews=new Map();
function updateQueue(dt){
    for(const [b,{sprite,col,row}] of queueViews){
        const rest=583+row*58;
        let y=rest;
        if(b.shift){
            const motion=b.shift;
            motion.age+=dt;
            const remaining=1-Math.min(1,motion.age/.25);
            y+=(motion.fromY-rest)*remaining**3;
            if(row===0){
                sprite.texture=poses[Math.round(motion.pose*(1-Math.min(1,motion.age/.4)))];
            }
            if(motion.age>=(row===0?.4:.25))b.shift=null;
        }
        sprite.y=y;
        input.children[col*4+row].y=y;
    }
}
function drawBoard(){
    queueViews.clear();
    dockViews.clear();
    board.removeChildren().forEach(child=>child.destroy({children:true}));
    flat.clear();
    docks.forEach((b,i)=>{
        const tile=new Sprite(art.dock);tile.anchor.set(.5);
        tile.position.set(dockX(i),492);tile.width=55;tile.height=55;board.addChild(tile);
        if(b && !b.flight)createDockBucket(b,i);
    });
    queues.forEach((q,i)=>q.slice(0,4).forEach((b,row)=>{
        const x=queueX(i),y=583+row*58;
        flat.beginFill(0x6574ac).drawRoundedRect(x-28,y-18,56,46,9).endFill();
        const sprite=bucket(board,x,y,b,row>0);
        queueViews.set(b,{sprite,col:i,row});
    }));
    for(const target of input.children)target.eventMode='none';
    for(const {col,row} of queueViews.values())input.children[col*4+row].eventMode='static';
    updateQueue(0);
}
// Keep hit areas alive while fill percentages and queue artwork are redrawn.
columns.forEach((_,col)=>{
    for(let row=0;row<4;row++){
        const target=new Container();
        target.position.set(queueX(col),583+row*58);
        target.hitArea=new Rectangle(-29,-27,58,54);
        target.eventMode='static';target.cursor='default';
        target.on('pointertap',()=>pick(col,row));
        input.addChild(target);
    }
});
function pick(i,row){
    const slot=docks.indexOf(null);
    if(finished||slot<0||!queues[i][row])return;
    if(tutorialColumn>=0 && (i!==tutorialColumn || row!==0))return;
    tutorialColumn=-1;guide.visible=false;
    const column=queues[i];
    const selected=queueViews.get(column[row]).sprite;
    const startY=selected.y,startPose=poses.indexOf(selected.texture);
    for(let n=row+1;n<Math.min(column.length,5);n++){
        const next=column[n],view=queueViews.get(next)?.sprite;
        next.shift={age:0,fromY:view?.y??(583+n*58),pose:view?poses.indexOf(view.texture):12};
    }
    const b=column.splice(row,1)[0];
    b.shift=null;
    const sprite=new Container(),trail=new Graphics();
    flying.addChild(trail,sprite);const model=bucket(sprite,0,0,b,row>0);
    sprite.position.set(queueX(i),startY);model.texture=poses[startPose];
    b.flight={sprite,trail,model,startPose,x:sprite.x,y:sprite.y,elapsed:0};
    window.playableEngaged=true;docks[slot]=b;running=true;drawBoard();
    if(++selectedCount===cfg.clicks)finish('win');
}
function moveBuckets(dt){
    docks.forEach((b,slot)=>{
        if(!b?.flight)return;
        const f=b.flight;
        f.elapsed+=dt;
        const t=Math.min(1,f.elapsed/.52);
        const pose=u=>({x:f.x+(dockX(slot)-f.x)*u,y:f.y+(485-f.y)*u-90*Math.sin(Math.PI*u)});
        const pos=pose(t);
        f.sprite.position.set(pos.x,pos.y);
        f.sprite.scale.set(1+.22*Math.sin(Math.PI*t));
        f.model.texture=poses[Math.round(f.startPose*(1-t)+(12-f.startPose)*Math.sin(Math.PI*t))];
        f.sprite.rotation=.23*Math.sin(2*Math.PI*t);
        f.trail.clear();
        for(let k=1;k<=6;k++){
            const u=t-k*.025;
            if(u<=0)continue;
            const tail=pose(u);
            f.trail.beginFill(palette[b.c],(7-k)*.09).drawCircle(tail.x,tail.y+10,8-k).endFill();
        }
        if(t===1){
            f.sprite.destroy({children:true});f.trail.destroy();b.flight=null;drawBoard();
        }
    });
}
function drawHint(dt){
    if(!guide.visible)return;
    tutorialTime+=dt;
    const tap=.5+.5*Math.cos(tutorialTime*6);
    hand.position.set(queueX(tutorialColumn)+7*(1-tap),583+6*(1-tap));
    hand.width=hand.height=(51-7*tap)*stageScale;
}
const endCTA=document.querySelector('#endCTA');
const header=document.querySelector('header');
const storeUrl=import.meta.env.VITE_STORE_URL;
if(storeUrl && /^https?:\/\//i.test(storeUrl)){
    for(const link of [endCTA,document.querySelector('#download')]){
        link.href=storeUrl;link.removeAttribute('download');
    }
}
end.addEventListener('click',e=>{
    if(!e.target.closest('a'))endCTA.click();
});
function finish(result){
    if(finished)return;
    finished=true;running=false;header.inert=true;
    window.dispatchEvent(new Event('playable-end'));
    end.dataset.result=result;
    end.hidden=false;endCTA.focus({preventScroll:true});
}
function collect(){
    docks.forEach((bucket,slot)=>{
        if(!bucket || bucket.flight)return;
        const amount=Math.min(8,bucket.need-bucket.got-bucket.pending);
        if(amount<=0)return;
        // Peel matching surface cells. Keep their individual screen-space origins.
        const exposed=new Set(faces.map(face=>face.v));
        const eligible=voxels.filter(v=>v.c===bucket.c && exposed.has(v));
        if(!eligible.length)return;
        const seed=eligible.reduce((best,v)=>project(v).y>project(best).y?v:best);
        const distance=v=>(v.x-seed.x)**2+(v.y-seed.y)**2+(v.z-seed.z)**2;
        const chosen=eligible.sort((a,b)=>distance(a)-distance(b)).slice(0,amount);
        const removed=new Set(chosen);
        voxels=voxels.filter(v=>!removed.has(v));surfaceDirty=true;
        for(const v of chosen){
            const start=project(v), across=(Math.random()+Math.random()-1)*.8;
            const depth=(Math.random()*2-1)*Math.sqrt(1-across*across)*.8;
            const grains=Array.from({length:3},(_,i)=>{
                const color=shade(palette[v.c],1.12*(1+(2*Math.random()-1)*.14));
                return {color,rim:shade(color,.9),keep:Math.random(),speed:i?1+Math.random()*.255:1,
                    dx:i?(Math.random()-.5)*9*stageScale:0,dy:i?(Math.random()-.5)*9*stageScale:0,
                    phase:Math.random()*Math.PI*2,swirl:(.5+.5*Math.random())*9*stageScale,width:.65+.7*Math.random()};
            });
            particles.push({x:start.x,y:start.y,tx:dockX(slot)+across*14,entryY:465+depth*4,
                depth:depth*4,duration:(.43+Math.random()*.108)*1.8,
                age:-Math.random()*.065,slot,bucket,grains,color:palette[v.c]});
        }
        if(chosen.length)window.dispatchEvent(new Event('sand-flow'));
        bucket.pending+=chosen.length;
    });
}
function clearBurst(slot,color){
    for(let i=0;i<19;i++){
        const glow=i===0, smoke=i>14;
        const sprite=new Sprite(art[glow?'glow1_3':smoke?'cloud_2x2_hardshadow_2':'confetti_0']);
        sprite.anchor.set(.5);sprite.position.set(dockX(slot),484);
        if(glow)sprite.blendMode=BLEND_MODES.ADD;
        sprite.tint=smoke?0xf2eaff:color;
        const size=glow?65:smoke?23:11;
        sprite.width=size;sprite.height=size;
        const theta=Math.random()*Math.PI*2,speed=glow?0:45+Math.random()*120;
        bursts.push({sprite,vx:Math.cos(theta)*speed,vy:Math.sin(theta)*speed-18,age:0,life:glow?.28:.6,spin:glow?0:Math.random()*6-3});
        burstLayer.addChild(sprite);
    }
}
function updateBursts(dt){
    for(let i=bursts.length-1;i>=0;i--){
        const b=bursts[i];b.age+=dt;
        if(b.age>=b.life){b.sprite.destroy();bursts.splice(i,1);continue;}
        b.sprite.x+=b.vx*dt;b.sprite.y+=b.vy*dt;b.vy+=120*dt;b.sprite.rotation+=b.spin*dt;b.sprite.alpha=1-b.age/b.life;
    }
}
function advanceFlights(dt){

    particles=particles.filter(p=>{
        p.age+=dt;
        if(p.age<p.duration)return true;
        p.bucket.pending--;
        p.bucket.got++;
        if(!p.bucket.hitPause){p.bucket.bounceAge=0;p.bucket.hitPause=.18;}
        return false;
    });
    updateDockViews(dt);
    if(!voxels.length&&!particles.length&&!docks.some(Boolean)&&!finished)finish('win');
}
app.ticker.add(()=>{
    updateBursts(Math.min(.1,app.ticker.deltaMS/1000));
    if(finished)return;
    const dt=Math.min(app.ticker.deltaMS/1000,.1);
    advanceRotation(dt);
    moveBuckets(dt);updateQueue(dt);
    if(running){
        if(cfg.timer){time=Math.max(0,time-dt);timer.textContent=clockText(Math.ceil(time));}
        accumulator+=dt;while(accumulator>=.09&&!finished){collect();accumulator-=.09;}
        if(cfg.timer&&!finished&&time<=0)finish('lose');
    }
    advanceFlights(dt);drawModel();drawHint(dt);
});
reset();

// Network hosts may delay play or suspend the creative while it is offscreen.
function syncHostVisibility(){
    const paused=window.playableActive===false;
    document.querySelector('main').inert=paused;
    if(paused)app.ticker.stop();
    else app.ticker.start();
}
window.addEventListener('playable-view',syncHostVisibility);
syncHostVisibility();
window.dispatchEvent(new Event('playable-ready'));
