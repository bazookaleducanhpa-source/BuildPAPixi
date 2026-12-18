"""Local creative library. All edits are serialized and published by atomic rename."""
import base64
import copy
import hashlib
import json
import re
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
import playground as pg

FILE = pg.DATA / "library-data.json"
LOCK = threading.RLock()
LOCAL_HTML_VERSION = 1
LUNA_FIELDS_VERSION = 1
NETWORKS = ("unity", "applovin", "mintegral", "google", "pangle", "web", "luna")


def now():
    return datetime.now(timezone.utc).isoformat()


def item(name, **data):
    return dict(id=uuid.uuid4().hex, name=name, updated=now(), **data)


def put(db, table, row):
    db[table][row["id"]] = row
    return row


def save(db):
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(db, ensure_ascii=False), encoding="utf8")
    pg.cloud.publish(None, tmp, FILE.name)
    tmp.replace(FILE)


def snapshot(key):
    html, _ = pg.source(key)
    if key != "workspace":
        return key
    # Imported sources are immutable; pin workspace builds to their compiled HTML.
    return pg.import_source(dict(name="Sand Bucket.html",data=base64.b64encode(html.encode()).decode()))["id"]


def add_version(db, concept, name, source, creative_name="Default"):
    version=put(db,"versions",item(name,concept=concept,source=snapshot(source)))
    put(db,"variants",item(creative_name,version=version["id"],values={},revision=1))
    return version


def read():
    with LOCK:
        if FILE.exists():
            return json.loads(FILE.read_text(encoding="utf8"))
        db={t:{} for t in ("apps","concepts","versions","variants","packages")}
        app=put(db,"apps",item("Sand Bucket: Color Jam",ios="",android="",icon="/logo.png"))
        concept=put(db,"concepts",item("Sand Bucket · PixiJS",app=app["id"]))
        add_version(db,concept["id"],"Build 1","workspace")
        save(db)
        return db


def check_queue_previews():
    """Check restored settings against the frozen builds without changing saved creatives."""
    db=read()
    for source in pg.PERFORMANCE_SOURCES:
        variants=[v for v in db["variants"].values()
                  if db["versions"][v["version"]]["source"]==source]
        checked=0
        try:
            if variants:
                html,meta=pg.source(source)
                for variant in variants:
                    pg.configure(html,meta,variant["values"])
                    checked+=1
        except (ValueError, KeyError, OSError, RuntimeError) as error:
            print("Queue preview check failed",source[:4],type(error).__name__)
        print(f"Queue previews {source[:4]}: {checked}/{len(variants)} ready")


def context(db, key):
    variant=db["variants"][key]
    version=db["versions"][variant["version"]]
    concept=db["concepts"][version["concept"]]
    return variant,version,concept,db["apps"][concept["app"]]


def title(params):
    name=str(params.get("name","")).strip()
    if not 1<=len(name)<=140: raise ValueError("Enter a name (1–140 characters).")
    return name


def mutate(p, check_url):
    with LOCK:
        db=read()
        op=p.get("action")
        key=p.get("id")
        if op=="app":
            row=db["apps"][key] if key else put(db,"apps",item(title(p)))
            urls={k:check_url(p[k],host) if p.get(k) else "" for k,host in (("ios","apps.apple.com"),("android","play.google.com"))}
            icon=p.get("icon",row.get("icon",""))
            if icon not in ("","/logo.png") and not re.fullmatch(r"data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]{1,1500000}",icon):
                raise ValueError("Invalid icon.")
            row.update(name=title(p),icon=icon,updated=now(),**urls)
        elif op=="concept":
            app=db["apps"][p["app"]]
            row=put(db,"concepts",item(title(p),app=app["id"]))
            app["updated"]=now()
        elif op=="renameConcept":
            row=db["concepts"][key]
            if row["name"]!=p.get("previousName"):
                raise ValueError("Concept name changed. Reload before renaming.")
            row.update(name=title(p),updated=now())
            db["apps"][row["app"]]["updated"]=row["updated"]
        elif op=="version":
            concept=db["concepts"][p["concept"]]
            row=add_version(db,concept["id"],title(p),p["source"],title(p))
            concept["updated"]=now()
        elif op=="renameBuild":
            row=db["versions"][key]
            if row["name"]!=p.get("previousName"):
                raise ValueError("Build name changed. Reload before renaming.")
            row.update(name=title(p),updated=now())
            concept=db["concepts"][row["concept"]]
            concept["updated"]=db["apps"][concept["app"]]["updated"]=row["updated"]
        elif op=="variant":
            version=db["versions"][p["version"]]
            row=put(db,"variants",item(title(p),version=version["id"],values={},revision=1))
        elif op in ("save","rename","duplicate","move","delete"):
            row,version,concept,app=context(db,key)
            if op=="save":
                if row["revision"]!=p.get("revision"): raise ValueError("Creative changed. Reload before saving.")
                _,meta=pg.source(version["source"])
                row.update(name=title(p),values={f["key"]:pg.validate(f,p["values"].get(f["key"],f["default"])) for f in meta["fields"]})
            elif op=="rename":
                if row["revision"]!=p.get("revision"): raise ValueError("Creative changed. Reload before renaming.")
                row["name"]=title(p)
            elif op=="duplicate":
                row=put(db,"variants",item(title(p) if p.get("name") else row["name"]+" Copy",version=row["version"],values=copy.deepcopy(row["values"]),revision=0))
            elif op=="move" and "concept" in p:
                if row["revision"]!=p.get("revision"):
                    raise ValueError("Creative changed. Reload before moving.")
                target=db["concepts"].get(p["concept"])
                if not target or target["id"]==concept["id"]:
                    raise ValueError("Choose a different destination concept.")
                # Keep the frozen source and settings. Other creatives may still use the original build.
                dest=next((v for v in db["versions"].values()
                           if v["concept"]==target["id"] and v["source"]==version["source"]
                           and v["name"]==version["name"]),None)
                if dest is None:
                    dest=put(db,"versions",item(version["name"],concept=target["id"],source=version["source"]))
                row["version"]=dest["id"]
                dest["updated"]=target["updated"]=db["apps"][target["app"]]["updated"]=now()
            elif op=="move":
                dest=db["versions"][p["version"]]
                _,meta=pg.source(dest["source"])
                fields={f["key"]:f for f in meta["fields"]}
                _,old_meta=pg.source(version["source"])
                current={f["key"]:row["values"].get(f["key"],f["default"]) for f in old_meta["fields"]}
                for k,v in current.items():
                    if k not in fields: raise ValueError("Destination build uses different fields.")
                    pg.validate(fields[k],v)
                row["values"]=current
                row["version"]=dest["id"]
            else:
                del db["variants"][key]
            row["revision"]+=1
            row["updated"]=now()
            version["updated"]=concept["updated"]=app["updated"]=now()
        else: raise ValueError("Unknown library operation.")
        save(db)
        return {"id":row["id"]}


def package_results(db, key, networks, rows):
    results=[dict(rows[n]) for n in networks]
    for row in results:
        if row["network"]!="applovin" or not row.get("sha256"):
            continue
        # Compare the final exported bytes, independent of download filenames.
        row["identicalExports"]=[
            other["variant"] for other_key,cache in db["packages"].items()
            if other_key!=key and other_key in db["variants"]
            for other in cache["rows"] if other["network"]=="applovin"
            and other.get("sha256")==row["sha256"]
        ]
    return results


def prepare(key, build, networks=None):
    if networks is None:
        networks=NETWORKS
    elif not isinstance(networks,list) or not networks or any(n not in NETWORKS for n in networks):
        raise ValueError("Select at least one valid network.")
    networks=list(dict.fromkeys(networks))
    with LOCK:
        db=read()
        variant,version,_,app=context(db,key)
        adapter="network-adapters-v15" if version["source"] in pg.PERFORMANCE_SOURCES else "network-adapters-v7"
        signature=hashlib.sha256(json.dumps([adapter,"creative-filenames-v1",version["source"],variant["values"],variant["name"],app["ios"],app["android"]],sort_keys=True).encode()).hexdigest()
        cache=db["packages"].get(key,{})
        rows={r["network"]:r for r in cache["rows"]} if cache.get("signature")==signature else {}
        for target in ('mintegral','luna'):
            if target in rows and rows[target].get('localHtmlVersion') != LOCAL_HTML_VERSION:
                del rows[target]
        # Rebuild legacy Luna downloads once without invalidating other networks.
        if "luna" in rows and rows["luna"].get("lunaFieldsVersion") != LUNA_FIELDS_VERSION:
            del rows["luna"]
        old=rows.get("applovin",{})
        if "applovin" in networks and old.get("id") and not old.get("sha256"):
            del rows["applovin"]
        missing=[n for n in networks if n not in rows]
        if not missing:
            return package_results(db,key,networks,rows)
        html,meta=pg.source(version["source"])
        html=pg.configure(html,meta,variant["values"])
        for n in missing:
            if n in ("unity","applovin") and not(app["ios"] or app["android"]):
                rows[n]=dict(network=n,error="Add a store URL to the app.")
            else:
                rows[n]=build(dict(network=n,ios=app["ios"],android=app["android"]),html,app["name"],variant["name"])
        db["packages"][key]={"signature":signature,"rows":list(rows.values())}
        save(db)
        return package_results(db,key,networks,rows)
