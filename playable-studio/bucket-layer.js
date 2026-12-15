// Render the queue at display density while the moving scene stays at game resolution.
function studioBucketLayer(app, queue, blocked) {
    // Supersample even on 1x desktops where Studio scales the iframe down.
    const density = 2;
    if (density <= app.renderer.resolution) return;
    const layer = document.createElement('canvas');
    layer.width = Math.round(400 * density);
    layer.height = Math.round(280 * density);
    layer.className='studio-buckets';
    layer.setAttribute('aria-hidden','true');
    layer.style.cssText='position:absolute;left:0;bottom:0;width:100%;height:35%;pointer-events:none';
    const ctx = layer.getContext('2d');
    if (!ctx) return;
    layer.style.display='none';
    app.view.after(layer);
    ctx.setTransform(layer.width/400,0,0,layer.height/280,0,-520*layer.height/280);
    ctx.imageSmoothingQuality='high';
    const last = new Map();
    function reset() {
        layer.style.display='none';
        if (!last.size) return;
        for (const sprite of last.keys()) if (!sprite.destroyed) sprite.renderable=true;
        last.clear();
    }
    app.ticker.add(()=>{
        if (blocked() || !queue.size) return reset();
        let dirty=last.size!==queue.size;
        for (const {sprite} of queue.values()) {
            const prev=last.get(sprite);
            if (!prev || prev.y!==sprite.y || prev.x!==sprite.x || prev.texture!==sprite.texture) {
                dirty=true;
                break;
            }
        }
        if (!dirty) return;
        reset();
        ctx.clearRect(0,520,400,280);
        for (const {sprite} of queue.values()) {
            const {x,y,width,height,texture}=sprite;
            const source=texture.baseTexture.resource?.source;
            if (!source) return reset();
            const f=texture.frame;
            ctx.drawImage(source,f.x,f.y,f.width,f.height,x-width/2,y-height/2,width,height);
            last.set(sprite,{x,y,texture});
            sprite.renderable=false;
        }
        layer.style.display='block';
    },null,-5);
}
