import { execFileSync } from 'node:child_process';
import { readFile, writeFile, readdir } from 'node:fs/promises';

// The standalone playable embeds the same art and renderer as the hosted build.
const art = {};
for (const file of await readdir('public/art')) {
    const bytes = await readFile('public/art/' + file);
    art[file] = 'data:image/png;base64,' + bytes.toString('base64');
}
let page = await readFile('dist/index.html', 'utf8');
for (const name of ['sand-audio-data.js','sand-audio.js']) {
    let source = await readFile('public/' + name, 'utf8');
    if (name === 'sand-audio-data.js') {
        source = execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
            ['../playable-studio/audio_export.py'], {input: source, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
    }
    page = page.replace(new RegExp('<script src="(?:\\./|/)?'+name.replaceAll('.', '\\.')+'"></script>'), () => '<script>'+source+'</script>');
}
const script = page.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
const js = await readFile('dist/' + script[1], 'utf8');
page = page.replace(script[0], '');
page = page.replace(/\/art\/([\w]+\.png)/g, (_, name) => art[name]);
page = page.replace('</body>', () =>
    '<script>window.embeddedArt=' + JSON.stringify(art) + '</script><script type="module">' +
    js.replace(/<\/script/gi, '<\\/script') + '</script></body>');
await Promise.all(['dist','public'].map(dir => writeFile(dir + '/sand-bucket.html', page)));
