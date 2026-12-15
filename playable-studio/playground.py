import os
import cloud
import base64
import io
import json
import math
import re
import struct
import uuid
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parent / "pixi-scene"
DATA = Path(os.environ.get("STUDIO_DATA_DIR", ROOT))
DATA.mkdir(parents=True, exist_ok=True)
UPLOADS = DATA / "uploads"
MAX_BYTES = 32 * 1024 * 1024
FIELDS = re.compile(r'<script\b(?=[^>]*\bid=["\']playground-fields["\'])[^>]*>(.*?)</script>', re.I | re.S)


# Existing Studio snapshots predate the quality selector. Keep their bytes immutable.
# Pixi application, queue map, tutorial overlay and end flag in each frozen bundle.
PERFORMANCE_SOURCES = {
    "65825cf93f6a459db3bc14a44512a0fe": ("Nt","pi","Je","je","vh"),
    "125df852e77c4d6f8c0100d82b6a8900": ("Gt","gi","Ze","He","Vh"),
    "489e99090a394926952b3b49cc54f024": ("Yt","yi","_e","Ze","Mh"),
    "64638c4110bb49afa8ae708c318779ce": ("YA","hB","Zt","qt","Ms"),
}
PERCENTAGES = (PROJECT/"percentages.js").read_text(encoding="utf8").removeprefix("export ")
BUCKET_LAYER = (ROOT/"bucket-layer.js").read_text(encoding="utf8")


def front_row_only(html, key):
    # Frozen Pixi builds use two minifier layouts. Keep lower hit areas disabled
    # and re-enable each front slot only when its vertical slide finishes.
    if key == "64638c4110bb49afa8ae708c318779ce":
        target, row, bucket = "AQ.children[e*$B+Q]", "Q", "A"
        guard, index = "!dB[B][A]", "A"
        pos = "r"
    else:
        target, guard = {
            "65825cf93f6a459db3bc14a44512a0fe": ("Zi.children[r*Hi+s]", "!Or[i][t]"),
            "125df852e77c4d6f8c0100d82b6a8900": ("_i.children[r*Xi+s]", "!Pr[i][t]"),
            "489e99090a394926952b3b49cc54f024": ("Xi.children[r*Hi+s]", "!Br[i][t]"),
        }[key]
        row, bucket, index, pos = "s", "t", "t", "a"
    changes = [
        ('.cursor="pointer",', '.cursor="default",'),
        ('.view.style.cursor="grabbing"', '.view.style.cursor="default"'),
        (target+".y="+pos, f'{target}.eventMode={row}===0&&!({bucket}.shift?.age<.25)?"static":"none"'),
        (guard+"||", f"{index}!==0||{guard}||{guard[1:]}.shift?.age<.25||"),
    ]
    if key == "489e99090a394926952b3b49cc54f024":
        changes.append(("||le.innerColors.has(Br[i][t].c)&&Qe.some(u=>u.outer)", ""))
    for old, new in changes:
        if html.count(old)!=1:
            raise ValueError("Unexpected PixiJS queue layout")
        html=html.replace(old,new,1)
    return html


def sharpen_queue(html,key,quality):
    app,queue,guide,ended,docks=PERFORMANCE_SOURCES[key]
    ready='window.dispatchEvent(new Event("playable-ready"))'
    if html.count(ready)!=1:
        return html
    init=PERCENTAGES+f"\nstudioPercentages({app},{docks},()=>{guide}.visible||{ended});"
    if quality!="High":
        init+=BUCKET_LAYER+f"\nstudioBucketLayer({app},{queue},()=>{guide}.visible||{ended});"
    return html.replace(ready,init+ready,1)
RENDER_OPTIONS = {
    "High": "antialias:!0,resolution:Math.min(devicePixelRatio,2)",
    "Balanced": "antialias:!1,resolution:Math.min(devicePixelRatio,1.5)",
    "Performance": "antialias:!1,resolution:Math.min(devicePixelRatio,1)",
}
DEPTH_SORT = (ROOT/"depth-sort.js").read_text(encoding="utf8")


def optimize_depth(html):
    # The four frozen bundles have two different minifier naming schemes.
    for array, args in (("Q","r,i"), ("s","a,o")):
        left,right=args.split(",")
        original=f"return {array}.sort(({args})=>{left}.depth-{right}.depth)"
        if html.count(original)==1:
            return html.replace(original, f"return studioDepthSort({array})",1).replace(
                "</head>", "<script>"+DEPTH_SORT+"</script></head>",1)
    return html


def metadata(key):
    meta=json.loads((UPLOADS/key/"meta.json").read_text(encoding="utf8"))
    if key in PERFORMANCE_SOURCES:
        meta["studioRenderer"]="pixi-v1"
        meta["snapshot"]=key
        meta["fields"].insert(0, dict(key="studioQuality", label="Render quality",
            type="select", options=list(RENDER_OPTIONS), default="Performance"))
    return meta


def catalog(html, name):
    tag = FIELDS.search(html)
    meta = json.loads(tag[1]) if tag else {}
    fields = meta.get("fields", [])
    if not isinstance(fields, list) or len(fields) > 100:
        raise ValueError("Schema fields không hợp lệ.")
    keys = set()
    for f in fields:
        key = f.get("key", "")
        if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]{0,63}", key) or key in keys or key in ("constructor","prototype"):
            raise ValueError("Key field không hợp lệ hoặc bị trùng.")
        keys.add(key)
        if f.get("type") not in ("number","boolean","text","color","select","image") or "default" not in f:
            raise ValueError("Field thiếu kiểu hoặc giá trị mặc định.")
        if f["type"]=="select" and not isinstance(f.get("options"),list):
            raise ValueError("Select field cần options.")
        validate(f,f["default"])
    return dict(name=name, fields=fields, levelPack=meta.get("levelPack"), bytes=len(html.encode()))


def validate(f, v):
    t=f["type"]
    if t=="boolean": valid=type(v) is bool
    elif t=="number":
        valid=type(v) in (float,int) and math.isfinite(v) and f.get("min",-math.inf)<=v<=f.get("max",math.inf)
        if valid and f.get("step")==1: valid=int(v)==v
    elif t=="image":
        valid=isinstance(v,str) and (v=="" or (len(v)<2800000 and re.fullmatch(r"data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+",v)))
    else:
        valid=isinstance(v,str) and len(v)<=4096
        if valid and t=="color": valid=bool(re.fullmatch(r"#[\da-fA-F]{6}",v))
        if valid and t=="select": valid=v in f["options"]
    if not valid: raise ValueError("Giá trị không hợp lệ: "+f["key"])
    return v


def import_source(data):
    name=Path(data["name"]).name[:160]
    raw=base64.b64decode(data["data"],validate=True)
    if len(raw)>MAX_BYTES: raise ValueError("File tối đa 32 MiB.")
    if name.lower().endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            files=[f for f in archive.infolist() if not f.is_dir() and not f.filename.startswith("__MACOSX/")]
            candidates=[f for f in files if Path(f.filename).name=="sand-bucket.html"]
            if not candidates and len(files)==1: candidates=files
            if len(candidates)!=1 or not candidates[0].filename.lower().endswith((".html",".htm")) or candidates[0].file_size>MAX_BYTES:
                raise ValueError("Chọn HTML standalone hoặc ZIP có một HTML standalone.")
            raw=archive.read(candidates[0])
    elif not name.lower().endswith((".html",".htm")):
        raise ValueError("Chỉ nhận HTML standalone hoặc ZIP.")
    html=raw.decode("utf-8-sig")
    if not re.search(r"<head\b[^>]*>",html,re.I) or not re.search(r"<body\b",html,re.I):
        raise ValueError("Playable cần head và body.")
    if 'id="studio-network"' in html:
        raise ValueError("Hãy nhập bản Web offline gốc, trước khi gắn SDK.")
    meta=catalog(html,name)
    key=uuid.uuid4().hex
    folder=UPLOADS/key
    folder.mkdir(parents=True)
    (folder/"source.html").write_bytes(html.encode("utf8"))
    pending=folder/"meta.tmp"
    pending.write_text(json.dumps(meta),encoding="utf8")
    cloud.publish(folder/"source.html", pending, "meta.json")
    pending.replace(folder/"meta.json")
    return dict(id=key,**meta)


def source(key):
    if key=="workspace":
        html=(PROJECT/"dist/sand-bucket.html").read_text(encoding="utf8")
        return html,catalog(html,"Sand Bucket · workspace")
    if not isinstance(key,str) or not re.fullmatch(r"[0-9a-f]{32}",key):
        raise ValueError("Source không hợp lệ.")
    folder=UPLOADS/key
    return cloud.cached(folder/"source.html").read_text(encoding="utf8"),metadata(key)


def level_data(n):
    path=ROOT.parent/"Assets/PlayableStubs/Levels/PlaygroundLevels.txt"
    if not 1<=n<=50: raise ValueError("Level từ 1 đến 50.")
    b=base64.b64decode(path.read_text().splitlines()[n-1])
    grid=struct.unpack_from("<iii",b,20)
    count=struct.unpack_from("<i",b,44)[0]
    palette=[b[i:i+3].hex() for i in range(48,48+count*3,3)]
    offset=48+3*count
    boxes=struct.unpack_from("<i",b,offset)[0]
    buckets=[struct.unpack_from("<iid",b,offset+4+i*16) for i in range(boxes)]
    offset+=4+16*boxes
    size,runs=struct.unpack_from("<ii",b,offset)
    cells=[]
    for i in range(runs):
        length,color=struct.unpack_from("<iB",b,offset+8+i*5)
        cells.extend([color]*length)
    if len(cells)!=size: raise ValueError("Level bị lỗi.")
    return dict(grid=grid,palette=palette,buckets=buckets,cells=cells)


def configure(html,meta,settings):
    native_audio="decodeAudioData(" in html and ".backgroundMusic" in html
    if not native_audio and '<title>Sand Bucket · PixiJS</title>' in html and 'window.embeddedArt=' in html and 'window.sandAudioFiles=' not in html:
        # Older standalone Sand Bucket builds predate the Unity audio port.
        scripts = ''.join('<script>'+(PROJECT/'public'/name).read_text(encoding='utf8')+'</script>' for name in ('sand-audio-data.js','sand-audio.js'))
        html = html.replace('</head>', scripts+'</head>', 1)
    values={f["key"]:validate(f,settings.get(f["key"],f["default"])) for f in meta["fields"]}
    # The immutable bundle maps Fc to music. Leave the four effects intact.
    if (meta.get("snapshot")=="64638c4110bb49afa8ae708c318779ce"
            and values.get("backgroundMusic") is False
            and "Vc={music:Fc,sand:mc,tap:Uc,dock:yc,clear:xc}" in html):
        html=re.sub(r'Fc="data:audio/mpeg;base64,[A-Za-z0-9+/=]+"','Fc=""',html,count=1)
    if meta.get("studioRenderer")=="pixi-v1":
        html=front_row_only(html,meta["snapshot"])
        quality=values.pop("studioQuality")
        original=RENDER_OPTIONS["High"]
        if html.count(original)!=1:
            raise ValueError("Unexpected PixiJS renderer configuration")
        html=html.replace(original, RENDER_OPTIONS[quality], 1)
        if quality!="High":
            html=optimize_depth(html)
        html=sharpen_queue(html,meta["snapshot"],quality)
    encode=lambda data:json.dumps(data,separators=(",",":")).replace("<","\\u003c")
    script="window.playgroundValues="+encode(values)+";"
    if meta.get("levelPack")=="sand-bucket-v1" and "level" in values:
        script+="window.playgroundLevelData="+encode(level_data(int(values["level"])))+";"
    html=re.sub(r'<script id="studio-settings">.*?</script>',"",html,flags=re.S)
    # An exported offline variant carries its selected values when reimported.
    def selected_defaults(match):
        schema=json.loads(match[1])
        for field in schema["fields"]: field["default"]=values[field["key"]]
        return '<script type="application/json" id="playground-fields">'+encode(schema)+'</script>'
    html=FIELDS.sub(selected_defaults,html,count=1)
    return re.sub(r"(<head\b[^>]*>)",lambda m:m[1]+'<script id="studio-settings">'+script+'</script>',html,count=1,flags=re.I)
