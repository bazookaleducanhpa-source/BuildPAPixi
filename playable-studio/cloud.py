"""Private Supabase Storage for one Studio service. Only metadata loads on boot."""
import json
import os
import re
import threading
import uuid
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

url = os.environ.get("SUPABASE_URL", "").rstrip("/")
key = os.environ.get("STUDIO_STORAGE_TOKEN", "")
enabled = bool(url and key and (os.environ.get("RENDER") or os.environ.get("STUDIO_CLOUD")))
root = Path(os.environ.get("STUDIO_DATA_DIR", Path(__file__).resolve().parent))
lock = threading.Lock()
index = {}


def transfer(name, data=None, overwrite=False):
    if not re.fullmatch(r"https://[a-z0-9-]+\.supabase\.co", url) or not key:
        raise RuntimeError("Missing Supabase project URL or server key")
    headers = {"x-studio-key":key,"Content-Type":"application/octet-stream","Cache-Control":"no-store"}
    if overwrite:
        headers["x-upsert"] = "true"
    endpoint = url + "/functions/v1/studio-storage?name=" + name
    with urlopen(Request(endpoint, data=data, headers=headers), timeout=60) as response:
        return response.read()


def restore():
    global index
    index = json.loads(transfer("index.json"))
    if "library-data.json" not in index:
        raise RuntimeError("Missing Studio library")
    for name, text in index.items():
        if not re.fullmatch(r"library-data\.json|uploads/[a-f0-9]{32}/meta\.json|builds/[a-f0-9]{32}/record\.json", name):
            raise ValueError("Invalid Studio metadata path")
        json.loads(text)
        dest = root / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text, encoding="utf8")


def cached(file):
    if enabled and not file.exists():
        data = transfer(file.relative_to(root).as_posix())
        tmp = file.with_suffix("." + uuid.uuid4().hex)
        tmp.write_bytes(data)
        tmp.replace(file)
    return file


def publish(file, meta, name):
    if not enabled:
        return
    if file:
        transfer(file.relative_to(root).as_posix(), file.read_bytes())
    with lock:
        path = meta.with_name(name).relative_to(root).as_posix()
        text = meta.read_text(encoding="utf8")
        transfer("index.json", json.dumps({**index, path:text}).encode(), overwrite=True)
        index[path] = text


def seed():
    """Run locally once with an empty private bucket. Never replace an existing library."""
    from concurrent.futures import ThreadPoolExecutor
    try:
        transfer("index.json")
    except HTTPError as error:
        if error.code not in (400,404):
            raise
    else:
        raise RuntimeError("Studio already initialized")
    library = (root/"library-data.json").read_text(encoding="utf8")
    metadata = {"library-data.json":library}
    files = []
    for pattern in ("uploads/*/meta.json","builds/*/record.json"):
        for meta in root.glob(pattern):
            text = meta.read_text(encoding="utf8")
            name = "source.html" if meta.name == "meta.json" else json.loads(text)["name"]
            if not re.fullmatch(r"[\w.-]+\.(html|zip)", name):
                raise ValueError(name)
            files.append(meta.with_name(name))
            metadata[meta.relative_to(root).as_posix()] = text
    def upload(file):
        transfer(file.relative_to(root).as_posix(),file.read_bytes(),overwrite=True)
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(upload, files))
    if library != (root/"library-data.json").read_text(encoding="utf8"):
        raise RuntimeError("Library changed during copy. Retry when idle.")
    transfer("index.json",json.dumps(metadata).encode())


if __name__ == "__main__":
    seed()
