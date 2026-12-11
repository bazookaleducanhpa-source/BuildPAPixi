import playground as pg
import library
import io
import json
import mimetypes
import re
import shutil
import subprocess
import threading
import uuid
import zipfile
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parent / "pixi-scene"
OUTPUT = ROOT / "builds"
OUTPUT.mkdir(exist_ok=True)
PORT = 8011
LOCK = threading.Lock()
PANGLE = "https://sf16-muse-va.ibytedtos.com/obj/union-fe-nc-i18n/Playable/sdk/Playable-sdk.js"


def compile_project():
    node = shutil.which("node")
    if not node:
        raise ValueError("Cáº§n cÃ i Node.js Ä‘á»ƒ build.")
    for args in [["node_modules/vite/bin/vite.js", "build"], ["standalone.mjs"]]:
        result = subprocess.run([node, *args], cwd=PROJECT, stdin=subprocess.DEVNULL,
                                capture_output=True, encoding="utf8", errors="replace", timeout=180)
        if result.returncode:
            raise ValueError((result.stderr or result.stdout)[-1800:])
    return (PROJECT / "dist/sand-bucket.html").read_text(encoding="utf8")


def store_link(value, host):
    if not isinstance(value, str) or len(value) > 2048:
        raise ValueError("URL store khÃ´ng há»£p lá»‡.")
    url = urlsplit(value)
    if url.scheme != "https" or url.hostname != host or not url.path.strip("/"):
        raise ValueError("Nháº­p URL á»©ng dá»¥ng HTTPS trÃªn " + host)
    return value


def store_urls(params):
    ios,android=params.get("ios"),params.get("android")
    ios=store_link(ios,"apps.apple.com") if ios else ""
    android=store_link(android,"play.google.com") if android else ""
    if not (ios or android):
        raise ValueError("Nhập ít nhất một URL App Store hoặc Google Play.")
    return ios or android, android or ios


def build(params, html=None, source_name="Sand Bucket", variant=""):
    network = params.get("network")
    if network not in ("pangle", "applovin", "unity", "mintegral", "google", "web"):
        raise ValueError("Network khÃ´ng há»£p lá»‡.")
    lifecycle = ""
    head = ""
    if network in ("applovin", "unity"):
        ios,android=store_urls(params)
        urls = json.dumps([ios, android]).replace("<", "\\u003c")
        action = "const [ios,android]=" + urls + ";window.mraid?.open(/android/i.test(navigator.userAgent)?android:ios);"
        sdk = '<script src="mraid.js"></script>'
        if network == "unity":
            sdk = ""
            action = "if(window.playableEngaged && window.playableActive){" + action + "}"
            lifecycle = """
window.playableActive=false;
function setViewable(value){window.playableActive=!!value;window.dispatchEvent(new Event('playable-view'));}
function mraidReady(){mraid.addEventListener('viewableChange',setViewable);setViewable(mraid.isViewable());}
if(window.mraid){if(mraid.getState()==='loading')mraid.addEventListener('ready',mraidReady);else mraidReady();}
"""
    elif network == "mintegral":
        sdk = ""
        action = "window.install?.();"
        lifecycle = """
window.playableActive=false;
window.gameStart=function(){window.playableActive=true;window.dispatchEvent(new Event('playable-view'));};
window.gameClose=function(){window.playableActive=false;window.dispatchEvent(new Event('playable-view'));};
window.addEventListener('playable-ready',()=>window.gameReady?.(),{once:true});
window.addEventListener('playable-end',()=>window.gameEnd?.(),{once:true});
"""
    elif network == "google":
        sdk = ""
        head = '<meta name="ad.orientation" content="portrait"><script src="https://tpc.googlesyndication.com/pagead/gadgets/html5/api/exitapi.js"></script>'
        action = "window.ExitApi?.exit();"
    elif network == "pangle":
        action = "window.openAppStore?.();"
        sdk = '<script src="' + PANGLE + '"></script>'
    if html is None:
        html = compile_project()
    if network != "web":
        bridge = ('<script id="studio-network">'+lifecycle+
                  'window.playableInstall=function(){'+action+'};'+
                  """document.addEventListener('click',function(e){
if(!e.target.closest('#download,#endCTA,[data-playable-cta]'))return;
e.preventDefault();e.stopImmediatePropagation();window.playableInstall();},true);</script>""")
        html = re.sub(r"(<head\b[^>]*>)",lambda m:m[1]+sdk+bridge,html,count=1,flags=re.I).replace('href="./sand-bucket.html" download', 'href="#"')
    html = html.replace("</head>", head + "</head>", 1)
    data = html.encode()
    html_size = len(data)
    ext = "html"
    if network in ("pangle", "mintegral", "google"):
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            z.writestr("sand_bucket/sand_bucket.html" if network == "mintegral" else "index.html", data)
            if network == "pangle":
                z.writestr("config.json", '{"Playable_orientation":1}')
        ext, data = "zip", archive.getvalue()
    size = len(data)
    key = uuid.uuid4().hex
    name = f"sand-bucket-{network}.{ext}"
    name = {"unity":"index.html", "mintegral":"sand_bucket.zip"}.get(network, name)
    folder = OUTPUT / key
    folder.mkdir()
    (folder / name).write_bytes(data)
    record = dict(id=key, source=source_name, variant=variant, network=network, name=name, size=size, htmlSize=html_size,
                  created=datetime.now(timezone.utc).isoformat(), limit=0 if network=="web" else 5000000,
                  fits=(None if network=="web" else size < 5000000 if network in ("unity","pangle") else size <= 5000000))
    pending = folder / "record.tmp"
    pending.write_text(json.dumps(record), encoding="utf8")
    pending.replace(folder / "record.json")
    return record


class Handler(BaseHTTPRequestHandler):
    def send(self, data, mime, code=200, attachment=None):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if attachment:
            self.send_header("Content-Disposition", f'attachment; filename="{attachment}"')
        self.end_headers()
        self.wfile.write(data)

    def reply(self, obj, code=200):
        self.send(json.dumps(obj).encode(), "application/json", code)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/library":
            return self.reply({k:v for k,v in library.read().items() if k!="packages"})
        if path == "/api/sources":
            _,meta=pg.source("workspace")
            sources=[dict(id="workspace",**meta)]
            sources.extend(dict(id=p.parent.name,**json.loads(p.read_text())) for p in pg.UPLOADS.glob("*/meta.json"))
            return self.reply(sources)
        if path == "/api/builds":
            rows = [json.loads(p.read_text()) for p in OUTPUT.glob("*/record.json")]
            return self.reply(sorted(rows, key=lambda r:r["created"], reverse=True))
        bundle=re.fullmatch(r"/bundle/([a-f0-9]{32}(?:,[a-f0-9]{32}){1,5})",path)
        if bundle:
            output=io.BytesIO()
            with zipfile.ZipFile(output,"w",zipfile.ZIP_DEFLATED) as archive:
                for key in dict.fromkeys(bundle[1].split(",")):
                    folder=OUTPUT/key
                    if not (folder/"record.json").is_file():return self.send_error(404)
                    row=json.loads((folder/"record.json").read_text())
                    archive.write(folder/row["name"],row["network"]+"/"+row["name"])
            return self.send(output.getvalue(),"application/zip",attachment="playable-networks.zip")
        match = re.fullmatch(r"/download/([a-f0-9]{32})", path)
        if match:
            folder = OUTPUT / match[1]
            if (folder / "record.json").exists():
                name = json.loads((folder / "record.json").read_text())["name"]
                return self.send((folder/name).read_bytes(), "application/octet-stream", attachment=name)
        files = {"/": ROOT/"library.html", "/editor": ROOT/"index.html", "/library.js": ROOT/"library.js", "/library.css": ROOT/"library.css", "/studio.js": ROOT/"studio.js", "/studio.css": ROOT/"studio.css",
                 "/preview": PROJECT/"dist/sand-bucket.html", "/logo.png": PROJECT/"public/art/SandBucketTitle.png"}
        file = files.get(path)
        if file and file.is_file():
            return self.send(file.read_bytes(), mimetypes.guess_type(file.name)[0] or "application/octet-stream")
        self.send_error(404)

    def do_POST(self):
        origin = f"http://127.0.0.1:{PORT}"
        if self.path not in ("/api/build","/api/import","/api/preview","/api/export","/api/replay","/api/library","/api/packages") or self.headers.get("Host") != origin[7:] or self.headers.get("Origin") != origin:
            return self.reply({"error":"YÃªu cáº§u khÃ´ng há»£p lá»‡."}, 403)
        locking=self.path in ("/api/build","/api/export","/api/packages")
        if locking and not LOCK.acquire(blocking=False):
            return self.reply({"error":"Má»™t build khÃ¡c Ä‘ang cháº¡y."}, 409)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= (46*1024*1024 if self.path=="/api/import" else 8*1024*1024):
                raise ValueError("Dá»¯ liá»‡u build khÃ´ng há»£p lá»‡.")
            params = json.loads(self.rfile.read(length))
            if not isinstance(params, dict):
                raise ValueError("Dá»¯ liá»‡u build khÃ´ng há»£p lá»‡.")
            if self.path=="/api/library":
                if params.get("action")=="version" and params.get("source")=="workspace":
                    with LOCK: compile_project()
                return self.reply(library.mutate(params,store_link))
            if self.path=="/api/packages":
                return self.reply(library.prepare(params["id"],build))
            if self.path=="/api/replay":
                key=params.get("id","")
                if not re.fullmatch(r"[a-f0-9]{32}",key): raise ValueError("Build ID không hợp lệ.")
                folder=OUTPUT/key
                record=json.loads((folder/"record.json").read_text())
                artifact=folder/record["name"]
                if artifact.suffix==".zip":
                    with zipfile.ZipFile(artifact) as archive:
                        entry=next(n for n in archive.namelist() if n.endswith(".html"))
                        html=archive.read(entry).decode("utf8")
                else: html=artifact.read_text(encoding="utf8")
                # Preview the recorded creative with simulated host callbacks in its sandbox.
                html=re.sub(r'<script src="(?:mraid\.js|https://sf16-muse-va\.ibytedtos\.com/[^"]+|https://tpc\.googlesyndication\.com/[^"]+)"></script>',"",html)
                mock="""<script>let ended=false;
const eventReport=kind=>parent.postMessage({type:'studio-sdk-check',kind},'*');
window.addEventListener('playable-end',()=>{ended=true;eventReport('end')});
const previewClick=()=>eventReport(ended?'endCTA':'earlyCTA');
window.mraid={getState:()=>'default',isViewable:()=>true,addEventListener:()=>{},open:previewClick};
window.install=window.openAppStore=previewClick;window.ExitApi={exit:previewClick};
window.gameReady=()=>window.gameStart?.();window.gameEnd=()=>{ended=true;eventReport('gameEnd')};</script>"""
                html=re.sub(r"(<head\b[^>]*>)",lambda m:m[1]+mock,html,count=1,flags=re.I)
                return self.reply({"html":html})
            if self.path=="/api/import":
                return self.reply(pg.import_source(params),201)
            if self.path=="/api/build":
                return self.reply(build(params),201)
            key=params.get("source","workspace")
            if key=="workspace" and self.path=="/api/export":
                compile_project()
            html,meta=pg.source(key)
            html=pg.configure(html,meta,params.get("values",{}))
            if self.path=="/api/preview":
                return self.reply({"html":html})
            nets=params.get("networks",[])
            if not isinstance(nets,list) or not nets or len(nets)>6 or any(n not in ("pangle","unity","applovin","mintegral","google","web") for n in nets):
                raise ValueError("Ch?n ?t nh?t m?t network h?p l?.")
            if set(nets)&{"unity","applovin"}:
                store_urls(params)
            records=[build(dict(params,network=n),html,meta["name"],str(params.get("variant",""))[:100]) for n in dict.fromkeys(nets)]
            return self.reply(records,201)
        except (ValueError, OSError, KeyError, TypeError, AttributeError, zipfile.BadZipFile, RuntimeError, subprocess.TimeoutExpired) as error:
            self.reply({"error":str(error)}, 400)
        finally:
            if locking: LOCK.release()


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
