(() => {
    const tracks = {};
    let engaged = false;
    let ended = false;
    function active() {
        return engaged && !document.hidden && window.playableActive !== false;
    }
    function play(name, volume, loop = false) {
        if (!active()) return;
        const sound = tracks[name] ??= new Audio(window.sandAudioFiles[name]);
        if (!sound.paused) return;
        sound.loop = loop;
        sound.volume = volume;
        const pending = sound.play();
        if (pending) pending.catch(error => {
            if (!['AbortError','NotAllowedError'].includes(error.name)) console.warn('Sand Bucket audio', name, error.message);
        });
    }
    function sync() {
        if (!active()) Object.values(tracks).forEach(track => track.pause());
        else if (!ended && window.playgroundValues?.backgroundMusic !== false) play('music', 0.26, true);
    }
    document.addEventListener('pointerdown', event => {
        if (ended || event.target.tagName !== 'CANVAS') return;
        engaged = true;
        sync();
        play('tap', 0.65);
    }, true);
    window.addEventListener('sand-flow', () => { if (!ended) play('sand', 0.42); });
    window.addEventListener('playable-end', () => {
        ended = true;
        Object.values(tracks).forEach(track => track.pause());
        queueMicrotask(() => play(document.querySelector('#end')?.dataset.result === 'win' ? 'win' : 'lose', 0.65));
    });
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('playable-view', sync);
})();
