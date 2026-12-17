import base64
import hmac
import hashlib
import secrets
import time
from http.cookies import SimpleCookie, CookieError
from urllib.parse import parse_qs, quote
import audio_export
import playground as pg
import library
from html import escape
import io
import json
import mimetypes
import os
import sys
import re
import shutil
import subprocess
import threading
import tempfile
import uuid
import zipfile
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parent / "pixi-scene"
OUTPUT = pg.DATA / "builds"
OUTPUT.mkdir(exist_ok=True)
PORT = int(os.environ.get("PORT", "8011"))
ORIGIN = os.environ.get("STUDIO_PUBLIC_ORIGIN") or os.environ.get("RENDER_EXTERNAL_URL") or f"http://127.0.0.1:{PORT}"
PASSWORD = os.environ.get("STUDIO_PASSWORD")
LOCK = threading.Lock()
PANGLE = "https://sf16-muse-va.ibytedtos.com/obj/union-fe-nc-i18n/Playable/sdk/Playable-sdk.js"


def compile_project():
    node = shutil.which("node")
    if not node:
        raise ValueError("Cáº§n cÃ i Node.js Ä‘á»ƒ build.")
    for args in [["node_modules/vite/bin/vite.js", "build"], ["standalone.mjs"]]:
        result = subprocess.run([node, *args], cwd=PROJECT, stdin=subprocess.DEVNULL,
                                capture_output=True, encoding="utf8", errors="replace", timeout=180,
                                env={**os.environ,"PYTHON":sys.executable})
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


def google_lazy_load(html):
    # Keep module imports at top level. ES modules evaluate the game once,
    # after both the document and its viewport become visible.
    gate = """<script>
window.studioAdVisible = new Promise(resolve => {
    let inView = !('IntersectionObserver' in window);
    let observer;
    function check() {
        if (document.hidden || !inView) return;
        document.removeEventListener('visibilitychange', check);
        if (observer) observer.disconnect();
        resolve();
    }
    document.addEventListener('visibilitychange', check);
    if (!inView) {
        observer = new IntersectionObserver(entries => {
            inView = entries[entries.length - 1].isIntersecting;
            check();
        });
        observer.observe(document.documentElement);
    }
    check();
});
</script>"""
    html = re.sub(r'(<head\b[^>]*>)', lambda m: m[1]+gate, html, count=1, flags=re.I)
    return defer_modules(html, "studioAdVisible")


def defer_modules(html, gate):
    def defer_module(match):
        tag = match[1]
        if re.search(r"""\btype\s*=\s*["']module["']""", tag, re.I) and not re.search(r'\ssrc\s*=', tag, re.I):
            return tag + f"\nawait window.{gate};\n" + match[2]
        return match[0]
    return re.sub(r'(<script\b[^>]*>)(.*?</script\s*>)', defer_module, html, flags=re.I|re.S)


def creative_stem(variant, source):
    raw = variant.strip() or re.sub(r"\.(html?|zip)$", "", source, flags=re.I)
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', "_", raw).strip(" .")
    stem = stem.encode()[:200].decode("utf8", "ignore").rstrip(" .") or "Creative"
    if re.match(r"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)", stem, re.I):
        stem = "_" + stem
    return stem


def download_name(row):
    suffix = "_Luna.zip" if row["network"] == "luna" else Path(row["name"]).suffix
    return creative_stem(row.get("variant",""), row["source"]) + suffix


def luna_fields(html, title):
    if not pg.FIELDS.search(html):
        return {}
    # pg.configure writes the creative's selected values back into the schema.
    groups = {}
    for order, field in enumerate(pg.catalog(html, title)['fields']):
        group = field.get('lunaClass')
        kind = {'boolean':'boolean', 'number':'int32', 'text':'string'}.get(field['type'])
        if not group:
            continue
        if not kind:
            raise ValueError("Unsupported Luna field type for " + field['key'])
        key = field['key']
        value = field['default']
        if kind == 'boolean':
            value = int(value)
        elif kind == 'string':
            value = [value]
        elif isinstance(value, float) or field.get('step', 1) < 1:
            kind = 'single'
        groups.setdefault(group, {})[key] = dict(
            title=field.get('label', key), type=kind, defaultValue=value,
            section='Game Settings', order=order, localization=0, options={})
        if field.get('slider') and field['type'] == 'number':
            groups[group][key]['constraints'] = dict(
                value_min=field['min'], value_max=field['max'], value_step=field.get('step', 1))
    return groups


def luna_package(data, title, params):
    default = dict(applicationName=title, iosLink=params.get("ios") or "",
                   androidLink=params.get("android") or "", orientation="unspecified",
                   supportedLanguages=["en"])
    packages = dict(default=default, facebook=dict(assetID="", packageType=0),
                    tiktok=dict(orientation=0))
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.writestr("source.html", data)
        z.writestr("luna.json", json.dumps({"unity": {"packages": packages}}))
        z.writestr("playground.json", json.dumps(dict(title=title, icon="", fields=luna_fields(data.decode(), title))))
    return archive.getvalue()


def build(params, html=None, source_name="Sand Bucket", variant=""):
    network = params.get("network")
    if network not in library.NETWORKS:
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
            # Keep a literal mraid.open(...) call for Unity's creative validator.
            action = (
                "if(!window.playableEngaged || !window.playableActive || !window.mraid || "
                "typeof mraid.open !== 'function')return;"
                "const [ios,android]=" + urls + ";"
                "const url=/android/i.test(navigator.userAgent)?android:ios;"
                "mraid.open(url);"
            )
            lifecycle = """
window.playableActive=false;
function setViewable(value){window.playableActive=!!value;window.dispatchEvent(new Event('playable-view'));}
function mraidReady(){mraid.addEventListener('viewableChange',setViewable);setViewable(mraid.isViewable());}
if(window.mraid){if(mraid.getState()==='loading')mraid.addEventListener('ready',mraidReady);else mraidReady();}
"""
    elif network == "luna":
        # Keep the encoding declaration before the bridge and embedded settings.
        sdk = '<meta charset="utf-8">'
        action = "window.Luna?.Unity?.Playable?.InstallFullGame?.();"
        lifecycle = """
window.playableActive=false;
window.studioLunaReady=new Promise(resolve=>{
    function active(value){
        window.playableActive=value;
        window.dispatchEvent(new Event('playable-view'));
    }
    let started=false;
    window.startGame=function(){
        if(started)return;
        started=true;
        active(true);
        resolve();
    };
    window.addEventListener('luna:pause',()=>active(false));
    window.addEventListener('luna:resume',()=>active(started));
    window.addEventListener('load',()=>{if(!window.Luna)window.startGame();},{once:true});
});
window.addEventListener('playable-end',()=>window.Luna?.Unity?.LifeCycle?.GameEnded?.(),{once:true});
"""
    elif network == "mintegral":
        sdk = ""
        action = 'if(typeof window.install==="function")window.install();'
        lifecycle = """
window.playableActive=false;
window.gameStart=function(){window.playableActive=true;window.dispatchEvent(new Event('playable-view'));};
window.gameClose=function(){window.playableActive=false;window.dispatchEvent(new Event('playable-view'));};
window.addEventListener('playable-ready',()=>{if(typeof window.gameReady==='function')window.gameReady();},{once:true});
window.addEventListener('playable-end',()=>{if(typeof window.gameEnd==='function')window.gameEnd();},{once:true});
"""
    elif network == "google":
        sdk = ""
        head = '<meta name="ad.orientation" content="portrait"><script src="https://tpc.googlesyndication.com/pagead/gadgets/html5/api/exitapi.js"></script>'
        action = "if(typeof ExitApi!=='undefined' && typeof ExitApi.exit==='function')ExitApi.exit();"
    elif network == "pangle":
        action = "window.openAppStore?.();"
        sdk = '<script src="' + PANGLE + '"></script>'
    if html is None:
        html = compile_project()
    if network == "google":
        html = google_lazy_load(html)
    elif network == "luna":
        html = re.sub(r'<meta\s+charset=["\']?utf-8["\']?\s*/?>', '', html, count=1, flags=re.I)
        html = defer_modules(html, "studioLunaReady")
    if network != "web":
        bridge = ('<script id="studio-network">'+lifecycle+
                  'window.playableInstall=function(){'+action+'};'+
                  """document.addEventListener('click',function(e){
if(!(e.target instanceof Element))return;
if(e.target.closest('#end') && !e.target.closest('#endCTA,[data-playable-cta]')){
    e.stopImmediatePropagation();return;
}
if(!e.target.closest('#download,#endCTA,[data-playable-cta]'))return;
e.preventDefault();e.stopImmediatePropagation();window.playableInstall();},true);</script>""")
        html = re.sub(r"(<head\b[^>]*>)",lambda m:m[1]+sdk+bridge,html,count=1,flags=re.I).replace('href="./sand-bucket.html" download', 'href="#"')
    html = re.sub(r"</head\s*>", lambda m: head + m[0], html, count=1, flags=re.I)
    if network == "mintegral":
        # The standalone Sand Bucket generator puts its bundled module last in body.
        # A classic async function keeps its private scope and top-level await working on file://.
        if 'window.embeddedArt=' in html:
            before, marker, tail = html.rpartition('<script type="module">')
            code, close, after = tail.partition('</script>')
            if marker and close and after.lstrip().lower().startswith('</body>'):
                code = code.replace('Object.hasOwn(', 'Object.prototype.hasOwnProperty.call(')
                html = before + '<script>(async function(){\n"use strict";\n' + code + '\n})();</script>' + after
        # Keep encoding within the first 1024 bytes, before settings and SDK scripts.
        html = re.sub(r'<meta\s+charset=["\']?utf-8["\']?\s*/?>', '', html, count=1, flags=re.I)
        html = re.sub(r'<meta\s+name=["\']viewport["\'][^>]*>', '', html, count=1, flags=re.I)
        meta = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no">'
        html = re.sub(r'(<head\b[^>]*>)', lambda m: m[1]+meta, html, count=1, flags=re.I)
    data = audio_export.optimize(html).encode()
    html_size = len(data)
    stem = creative_stem(variant, source_name)
    ext = "html"
    if network == "luna":
        ext, data = "zip", luna_package(data, variant.strip() or stem, params)
    elif network in ("pangle", "mintegral", "google"):
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            z.writestr(f"{stem}/{stem}.html" if network == "mintegral" else "index.html", data)
            if network == "pangle":
                z.writestr("config.json", '{"Playable_orientation":1}')
        ext, data = "zip", archive.getvalue()
    size = len(data)
    key = uuid.uuid4().hex
    # Storage accepts only ASCII keys. The browser receives the full creative name.
    name = f"artifact.{ext}"
    folder = OUTPUT / key
    folder.mkdir()
    (folder / name).write_bytes(data)
    record = dict(id=key, source=source_name, variant=variant, network=network, name=name, size=size, htmlSize=html_size,
                  created=datetime.now(timezone.utc).isoformat(), limit=0 if network in ("web","luna") else 5000000,
                  fits=(None if network in ("web","luna") else size < 5000000 if network in ("unity","pangle") else size <= 5000000))
    record["downloadName"] = download_name(record)
    if network == "luna":
        record["lunaFieldsVersion"] = library.LUNA_FIELDS_VERSION
    if network == "applovin":
        record["sha256"] = hashlib.sha256(data).hexdigest()
    pending = folder / "record.tmp"
    pending.write_text(json.dumps(record), encoding="utf8")
    pg.cloud.publish(folder / name, pending, "record.json")
    pending.replace(folder / "record.json")
    return record


def bundle_creatives(output, ids):
    if not isinstance(ids, list) or not ids or any(
        not isinstance(k, str) or not re.fullmatch(r"[a-f0-9]{32}", k) for k in ids
    ):
        raise ValueError("Select valid creative files.")
    used = set()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED, compresslevel=3) as archive:
        for key in dict.fromkeys(ids):
            folder = OUTPUT / key
            row = json.loads((folder / "record.json").read_text(encoding="utf8"))
            name = download_name(row)
            base = f'{Path(name).stem}_{row["network"]}'
            directory = base
            index = 1
            while directory.casefold() in used:
                index += 1
                directory = f"{base} ({index})"
            used.add(directory.casefold())
            archive.write(pg.cloud.cached(folder / row["name"]), f"{directory}/{name}",
                          compress_type=zipfile.ZIP_STORED if name.endswith(".zip") else zipfile.ZIP_DEFLATED)


class Handler(BaseHTTPRequestHandler):
    def signed_session(self, token):
        return hmac.digest(PASSWORD.encode(), ("studio-v1:"+token).encode(), "sha256").hex()

    def session_valid(self):
        try:
            cookies=SimpleCookie(self.headers.get("Cookie", ""))
            expires, nonce, signature=cookies["studio_session"].value.split(".")
            return (int(expires)>time.time() and
                    hmac.compare_digest(signature,self.signed_session(expires+"."+nonce)))
        except (CookieError, KeyError, ValueError, TypeError):
            return False

    def login_page(self, failed=False):
        page=(ROOT/"login.html").read_bytes()
        if failed:
            page=page.replace(b"<!--error-->", "Sai tài khoản hoặc mật khẩu.".encode())
        self.send(page,"text/html; charset=utf-8",401 if failed else 200)

    def session_action(self):
        origin=ORIGIN.rstrip("/")
        if self.headers.get("Origin")!=origin or self.headers.get("Host")!=urlsplit(origin).netloc:
            return self.send_error(403)
        cookie="studio_session=; Max-Age=0"
        if self.path=="/login":
            try:
                length=int(self.headers.get("Content-Length","0"))
                if not 0<length<=4096:
                    return self.send_error(400)
                params=parse_qs(self.rfile.read(length).decode(),max_num_fields=5)
            except ValueError:
                return self.send_error(400)
            if params.get("username")!=["studio"] or not hmac.compare_digest(
                    params.get("password",[""])[0].encode(), PASSWORD.encode()):
                return self.login_page(True)
            remember=params.get("remember")==["on"]
            lifetime=2592000 if remember else 43200
            token=f"{int(time.time())+lifetime}.{secrets.token_hex(16)}"
            cookie=f"studio_session={token}.{self.signed_session(token)}"
            if remember:
                cookie+=f"; Max-Age={lifetime}"
        self.send_response(303)
        secure="; Secure" if origin.startswith("https://") else ""
        self.send_header("Set-Cookie", cookie+"; Path=/; HttpOnly; SameSite=Lax"+secure)
        self.send_header("Cache-Control","no-store")
        self.send_header("Location","/")
        self.end_headers()

    def authorized(self):
        if not PASSWORD or self.session_valid():
            return True
        expected = b"Basic " + base64.b64encode(("studio:" + PASSWORD).encode())
        if hmac.compare_digest(self.headers.get("Authorization", "").encode(), expected):
            return True
        if self.command=="GET" and "text/html" in self.headers.get("Accept",""):
            self.login_page()
        else:
            self.reply({"error":"Sign in to Playable Studio."},401)
        return False

    def send(self, data, mime, code=200, attachment=None):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Frame-Options","SAMEORIGIN")
        self.send_header("Cache-Control", "no-store")
        if attachment:
            fallback = re.sub(r'[^a-zA-Z0-9_ .-]', "_", attachment)
            self.send_header("Content-Disposition", f"""attachment; filename="{fallback}"; filename*=UTF-8''{quote(attachment, safe='')}""")
        self.end_headers()
        self.wfile.write(data)

    def reply(self, obj, code=200):
        self.send(json.dumps(obj).encode(), "application/json", code)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/healthz":
            return self.reply({"ok": True})
        if not self.authorized():
            return
        preview = re.fullmatch(r"/preview/([a-f0-9]{32})/?", path)
        if preview:
            try:
                creative, version, _, app = library.context(library.read(), preview[1])
                source, meta = pg.source(version["source"])
                game = pg.configure(source, meta, creative["values"])
            except (KeyError, FileNotFoundError):
                return self.send_error(404, "Creative not found")
            except ValueError:
                return self.send_error(422, "Invalid creative settings")
            # Offline playables normally link back to their own HTML. Use the
            # app's store destination for the shared preview instead.
            if app.get("ios") or app.get("android"):
                ios, android = store_urls(app)
                target = android if "android" in self.headers.get("User-Agent","").lower() else ios
                game = game.replace('href="./sand-bucket.html" download',
                                    f'href="{escape(target)}" target="_blank" rel="noopener noreferrer"')
            title = escape(creative["name"])
            # Keep imported scripts in an opaque origin, as in the editor.
            page = f"""<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer"><title>{title}</title>
<style>body{{margin:0;background:#26213d}}iframe{{position:fixed;inset:0;width:100%;height:100%;border:0}}</style>
</head><body><iframe title="{title}" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
srcdoc="{escape(game)}"></iframe></body></html>"""
            return self.send(page.encode(), "text/html; charset=utf-8")
        if path == "/api/share-origin":
            return self.reply({"origin": os.environ.get("STUDIO_SHARE_ORIGIN","")})
        editor=re.fullmatch(r"/api/editor/([a-f0-9]{32})",path)
        if editor:
            db=library.read()
            try:
                v,version,concept,app=library.context(db,editor[1])
                source=version["source"]
                meta=pg.source(source)[1] if source=="workspace" else pg.metadata(source)
            except (KeyError,FileNotFoundError):
                return self.reply({"error":"Creative not found."},404)
            siblings=[dict(id=row["id"],name=row["name"]) for row in db["variants"].values()
                      if row["version"]==version["id"]]
            return self.reply(dict(creative=v,version=version,concept=concept,app={"name":app["name"]},
                                   choices=siblings, source=dict(id=source,**meta)))
        if path == "/api/library":
            return self.reply({k:v for k,v in library.read().items() if k!="packages"})
        if path == "/api/sources":
            _,meta=pg.source("workspace")
            sources=[dict(id="workspace",**meta)]
            sources.extend(dict(id=p.parent.name,**pg.metadata(p.parent.name)) for p in pg.UPLOADS.glob("*/meta.json"))
            return self.reply(sources)
        if path == "/api/builds":
            rows = [json.loads(p.read_text()) for p in OUTPUT.glob("*/record.json")]
            return self.reply(sorted(rows, key=lambda r:r["created"], reverse=True))
        bundle=re.fullmatch(r"/bundle/([a-f0-9]{32}(?:,[a-f0-9]{32}){1,6})",path)
        if bundle:
            output=io.BytesIO()
            with zipfile.ZipFile(output,"w",zipfile.ZIP_DEFLATED) as archive:
                for key in dict.fromkeys(bundle[1].split(",")):
                    folder=OUTPUT/key
                    if not (folder/"record.json").is_file():return self.send_error(404)
                    row=json.loads((folder/"record.json").read_text())
                    name=download_name(row)
                    stem=Path(name).stem
                    if not archive.filelist:
                        bundle_name=stem+".zip"
                    archive.write(pg.cloud.cached(folder/row["name"]),f'{stem}_{row["network"]}/{name}')
            return self.send(output.getvalue(),"application/zip",attachment=bundle_name)
        match = re.fullmatch(r"/download/([a-f0-9]{32})", path)
        if match:
            folder = OUTPUT / match[1]
            if (folder / "record.json").exists():
                row = json.loads((folder / "record.json").read_text())
                return self.send(pg.cloud.cached(folder/row["name"]).read_bytes(), "application/octet-stream", attachment=download_name(row))
        files = {"/golive": ROOT/"golive.html", "/": ROOT/"library.html", "/editor": ROOT/"index.html", "/library.js": ROOT/"library.js", "/library.css": ROOT/"library.css", "/studio.js": ROOT/"studio.js", "/studio.css": ROOT/"studio.css",
                 "/preview": PROJECT/"dist/sand-bucket.html", "/logo.png": PROJECT/"public/art/SandBucketTitle.png"}
        files["/monitor.js"] = ROOT/"monitor.js"
        file = files.get(path)
        if file and file.is_file():
            if path=="/" and PASSWORD:
                form=b'<form action="/logout" method="post"><button>Sign out</button></form>'
                return self.send(file.read_bytes().replace(b"<b>Local workspace</b>",b"<b>Cloud</b>").replace(b"</header>",form+b"</header>"),"text/html")
            return self.send(file.read_bytes(), mimetypes.guess_type(file.name)[0] or "application/octet-stream")
        self.send_error(404)

    def do_POST(self):
        if PASSWORD and self.path in ("/login","/logout"):
            return self.session_action()
        if not self.authorized():
            return
        origin = ORIGIN.rstrip("/")
        if self.path not in ("/api/build","/api/import","/api/preview","/api/export","/api/replay","/api/library","/api/packages","/api/bundle") or self.headers.get("Host") != urlsplit(origin).netloc or self.headers.get("Origin") != origin:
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
                return self.reply(library.prepare(params["id"],build,params.get("networks")))
            if self.path=="/api/bundle":
                with tempfile.TemporaryFile() as output:
                    bundle_creatives(output, params.get("ids"))
                    self.send_response(200)
                    self.send_header("Content-Type", "application/zip")
                    self.send_header("Content-Length", str(output.tell()))
                    self.send_header("Content-Disposition", 'attachment; filename="Creatives.zip"')
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    output.seek(0)
                    try:
                        shutil.copyfileobj(output, self.wfile)
                    except ConnectionError:
                        pass
                return
            if self.path=="/api/replay":
                key=params.get("id","")
                if not re.fullmatch(r"[a-f0-9]{32}",key): raise ValueError("Build ID không hợp lệ.")
                folder=OUTPUT/key
                record=json.loads((folder/"record.json").read_text())
                artifact=pg.cloud.cached(folder/record["name"])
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
window.gameReady=()=>window.gameStart?.();window.gameEnd=()=>{ended=true;eventReport('gameEnd');window.dispatchEvent(new Event('studio-native-end'))};</script>"""
                if record["network"] == "luna":
                    mock += """<script>
window.Luna={Unity:{Playable:{InstallFullGame:previewClick},LifeCycle:{GameEnded:()=>eventReport('gameEnd')}}};
window.addEventListener('load',()=>window.startGame(),{once:true});
</script>"""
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
            if not isinstance(nets,list) or not nets or len(nets)>len(library.NETWORKS) or any(n not in library.NETWORKS for n in nets):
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
    if os.environ.get("RENDER") or pg.cloud.enabled:
        if not PASSWORD or len(PASSWORD) < 16:
            sys.exit("Set STUDIO_PASSWORD to a random secret of at least 16 characters.")
        if not pg.cloud.enabled:
            sys.exit("Configure persistent storage before starting Studio.")
        if not ORIGIN.startswith("https://"):
            sys.exit("Configure a public domain or set STUDIO_PUBLIC_ORIGIN to the HTTPS URL.")
        pg.cloud.restore()
        threading.Thread(target=library.check_queue_previews,daemon=True).start()
    ThreadingHTTPServer((os.environ.get("STUDIO_BIND", "127.0.0.1"), PORT), Handler).serve_forever()
