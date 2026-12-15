// Keep percentages at display resolution even when the game renders at 1x.
export function studioPercentages(app, docks, blocked) {
    const svg = name => document.createElementNS('http://www.w3.org/2000/svg', name);
    const layer = svg('svg');
    layer.setAttribute('viewBox', '0 0 400 800');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none';
    layer.setAttribute('class', 'bucket-percentages');
    app.view.after(layer);
    const nodes = [];
    app.ticker.add(() => {
        let used = 0;
        for (const {group, label} of docks.values()) {
            label.renderable = false;
            if (!label.text.trim() || !group.visible || group.scale.x <= 0) continue;
            let text = nodes[used++];
            if (!text) {
                text = svg('text');
                text.setAttribute('text-anchor', 'middle');
                text.style.cssText = 'font:bold 14.5px Arial,sans-serif;fill:white;stroke:#2e203e;stroke-width:3px;stroke-linejoin:round;paint-order:stroke fill';
                layer.appendChild(text);
                nodes.push(text);
            }
            if (text.textContent !== label.text) text.textContent = label.text;
            const transform = 'translate('+group.x+' '+group.y+') scale('+group.scale.x+' '+group.scale.y+')';
            if (text.getAttribute('transform') !== transform) {
                text.setAttribute('transform', transform);
                text.setAttribute('y', label.y + 5);
            }
        }
        while (nodes.length > used) nodes.pop().remove();
        const display = used && !blocked() ? 'block' : 'none';
        if (layer.style.display !== display) layer.style.display = display;
    }, null, -5);
}
