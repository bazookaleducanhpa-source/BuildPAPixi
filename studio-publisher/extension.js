const vscode = require('vscode');
const path = require('node:path');
const fs = require('node:fs/promises');
const studio = 'http://127.0.0.1:8011';

async function api(route, body) {
    const response = await fetch(studio + '/api/' + route, body ? {
        method: 'POST', headers: {'Content-Type': 'application/json', Origin: studio},
        body: JSON.stringify(body)
    } : {});
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || response.statusText);
    return value;
}

async function build(project) {
    const task = new vscode.Task({type:'playableStudio',publisherRun:require('node:crypto').randomUUID()}, vscode.workspace.getWorkspaceFolder(project),
        'Build playable', 'Playable Studio', new vscode.ShellExecution('npm run build', {cwd:path.dirname(project.fsPath)}));
    let listener;
    const done = new Promise(resolve => {
        listener = vscode.tasks.onDidEndTaskProcess(event => {
            if (event.execution.task === task || event.execution.task.definition.publisherRun === task.definition.publisherRun) resolve(event.exitCode);
        });
    });
    try {
        await vscode.tasks.executeTask(task);
        if (await done !== 0) throw new Error('Build failed. See the build terminal.');
    } finally { listener.dispose(); }
}

async function projectsInWorkspace() {
    const packages = await vscode.workspace.findFiles('**/package.json','**/{node_modules,.git,Library,Temp,Packages,dist}/**');
    const projects = [];
    for (const uri of packages) {
        let pkg;
        try { pkg=JSON.parse(await fs.readFile(uri.fsPath,'utf8')); } catch { continue; }
        if (pkg.scripts?.build) projects.push({label:pkg.name || path.basename(path.dirname(uri.fsPath)),description:vscode.workspace.asRelativePath(uri),uri});
    }
    return projects;
}
exports.activate = context => {
    let panel, selected, busy=false, server;
    const send = (type,data={})=>panel?.webview.postMessage({type,...data});
    async function chooseFile() {
        const files=await vscode.window.showOpenDialog({canSelectMany:false,filters:{Playable:['html','htm','zip']}});
        if (files) selected=files[0];
        return files?.[0];
    }
    async function runBuild() {
        const projects=await projectsInWorkspace();
        if (!projects.length) throw Error('No project with an npm build script was found.');
        const project=projects.length===1 ? projects[0] : await vscode.window.showQuickPick(projects,{title:'Build project'});
        if (!project) throw Error('Build cancelled before choosing a project.');
        if (!await vscode.workspace.saveAll(false)) throw Error('Could not save the workspace. Build stopped.');
        send('status',{text:'Building '+project.label+'…'});
        await build(project.uri);
        const folder=vscode.Uri.file(path.dirname(project.uri.fsPath));
        if (project.label==='sand-bucket-pixi') {
            const output=path.join(folder.fsPath,'dist','sand-bucket.html');
            if (!(await fs.stat(output)).isFile()) throw Error('Missing standalone output: '+output);
            selected=vscode.Uri.file(output);
            return selected;
        }
        const files=await vscode.workspace.findFiles(new vscode.RelativePattern(folder,'dist/**/*.{html,htm,zip}'));
        files.sort((a,b)=>Number(path.basename(a.fsPath)==='index.html')-Number(path.basename(b.fsPath)==='index.html'));
        if (!files.length) return chooseFile();
        const result=files.length===1 ? files[0] : (await vscode.window.showQuickPick(files.map(uri=>({label:path.relative(folder.fsPath,uri.fsPath),uri})),{title:'Choose standalone build output'}))?.uri;
        if (result) selected=result;
        return result;
    }
    async function play() {
        if (!selected && !await chooseFile()) return;
        if (!/\.html?$/i.test(selected.fsPath)) throw Error('Select a standalone HTML file to play.');
        const html=await fs.readFile(selected.fsPath,'utf8');
        const preview=require('node:http').createServer((req,res)=>{
            if (req.url!=='/' || req.method!=='GET') {res.writeHead(404).end();return;}
            const key="<script>addEventListener('keydown',e=>{if(e.altKey&&(e.ctrlKey||e.metaKey)&&e.code==='KeyE'){e.preventDefault();location.href='vscode://bazooka-studio.playable-studio-publisher/open'}})</script>";
            res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(html.replace(/<\/body\s*>/i,m=>key+m));
        });
        await new Promise((resolve,reject)=>{preview.once('error',reject);preview.listen(0,'127.0.0.1',resolve);});
        server?.close();server=preview;
        await vscode.env.openExternal(vscode.Uri.parse('http://127.0.0.1:'+server.address().port+'/'));
    }
    async function refresh() {
        const db=await api('library');
        send('library',{apps:Object.values(db.apps).map(({id,name})=>({id,name})),concepts:Object.values(db.concepts).map(({id,name,app})=>({id,name,app})),saved:context.workspaceState.get('destination',{})});
    }
    function open(file) {
        if (file) selected=file;
        if (panel) { panel.reveal();send('file',{name:selected?.fsPath||''});return; }
        const active=vscode.window.activeTextEditor?.document.uri;
        if (!file && active?.scheme==='file' && /\.html?$/i.test(active.fsPath)) selected=active;
        panel=vscode.window.createWebviewPanel('playableStudioPublisher','Playable Studio · Build & upload',vscode.ViewColumn.Active,{enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[]});
        panel.onDidDispose(()=>{panel=undefined;});
        panel.webview.onDidReceiveMessage(async m=>{
            if (busy) return;
            busy=true;send('busy',{value:true});
            try {
                if (m.action==='refresh') await refresh();
                else if (m.action==='browse') await chooseFile();
                else if (m.action==='play') await play();
                else if (m.action==='library') await vscode.env.openExternal(vscode.Uri.parse(studio));
                else if (m.action==='build') {if(await runBuild()) send('status',{text:'Build ready.'});}
                else if (['upload','buildUpload'].includes(m.action)) {
                    if (!m.app || !m.name?.trim() || (!m.concept && !m.newConcept?.trim())) throw Error('Select an application and enter the required names.');
                    if (m.action==='buildUpload' ? !await runBuild() : !selected && !await chooseFile()) throw Error('Upload cancelled. No file was selected.');
                    send('status',{text:'Uploading '+path.basename(selected.fsPath)+'…'});
                    if ((await fs.stat(selected.fsPath)).size>32*1024*1024) throw Error('File exceeds 32 MiB.');
                    const db=await api('library');
                    if (!db.apps[m.app] || (m.concept && db.concepts[m.concept]?.app!==m.app)) throw Error('Destination changed. Refresh the library.');
                    let payload=await fs.readFile(selected.fsPath);
                    if (/\.html?$/i.test(selected.fsPath)) payload=Buffer.from(payload.toString('utf8').replace(/<script id="studio-golive-shortcut">[\s\S]*?<\/script>/g,''));
                    const source=await api('import',{name:path.basename(selected.fsPath),data:payload.toString('base64')});
                    const concept=m.concept || (await api('library',{action:'concept',app:m.app,name:m.newConcept})).id;
                    await api('library',{action:'version',name:m.name,source:source.id,concept});
                    await context.workspaceState.update('destination',{app:m.app,concept});
                    await refresh();send('published',{app:m.app,concept});send('status',{text:'Uploaded '+m.name});
                    await vscode.env.openExternal(vscode.Uri.parse(studio+'/#concept/'+concept));
                }
            } catch(e) {send('status',{text:e.message});}
            finally {busy=false;send('file',{name:selected?.fsPath||''});send('busy',{value:false});}
        });
        const nonce=require('node:crypto').randomBytes(16).toString('hex');
        panel.webview.html=require('node:fs').readFileSync(path.join(context.extensionPath,'panel.html'),'utf8').replaceAll('NONCE',nonce);
    }
    context.subscriptions.push(vscode.commands.registerCommand('playableStudio.publish',open),vscode.window.registerUriHandler({async handleUri(uri){
        if (uri.path!=='/open' || !vscode.workspace.isTrusted) return;
        const filename=new URLSearchParams(uri.query).get('file');
        if (filename && path.isAbsolute(filename) && /\.html?$/i.test(filename)) {
            const file=vscode.Uri.file(filename);
            if (vscode.workspace.getWorkspaceFolder(file) && (await fs.stat(filename).catch(()=>null))?.isFile()) { open(file); return; }
        }
        open();
    }}),{dispose(){server?.close();panel?.dispose();}});
};
