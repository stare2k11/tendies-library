"""GitHub Actions only. Never print HTTP bodies, Telegram URLs or file IDs."""
import hashlib
import hmac
import io
import json
import os
import plistlib
import re
import secrets
import sys
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

NAME = "tendies-library"
LIMIT = 19_000_000


def env(key):
    value = os.getenv(key, "").strip()
    if not value:
        raise ValueError("Missing " + key)
    return value


def secret(purpose):
    return hmac.new(env("BOT_TOKEN").encode(), purpose.encode(), hashlib.sha256).hexdigest()


def request(url, method="GET", body=None, token=None, content="application/json", raw=False):
    headers = {"User-Agent": "TendiesLibrary", "Content-Type": content}
    if token:
        headers["Authorization"] = "Bearer " + token
    if isinstance(body, dict):
        body = json.dumps(body).encode()
    req = urllib.request.Request(url, body, headers, method=method)
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read(LIMIT+1)
        if len(data) > LIMIT:
            raise ValueError("oversize")
        if raw:
            return data
        return json.loads(data) if data else None


def telegram(method, **params):
    result = request("https://api.telegram.org/bot" + env("BOT_TOKEN") + "/" + method, "POST", params)
    if not result.get("ok"):
        raise ValueError(method)
    return result["result"]


def download(file_id):
    path = telegram("getFile", file_id=file_id)["file_path"]
    return request(f"https://api.telegram.org/file/bot{env('BOT_TOKEN')}/{path}", raw=True)


def check_package(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        files = archive.infolist()
        if len(files) > 2000 or sum(f.file_size for f in files) > 128_000_000:
            raise ValueError("size")
        names = set()
        for f in files:
            name = f.filename
            if (not name.startswith("descriptors/") or ".." in name.split("/")
                    or "\\" in name or name in names or f.flag_bits & 1
                    or (f.external_attr >> 16) & 0o170000 == 0o120000):
                raise ValueError("entry")
            names.add(name)
        plists = [f for f in files if f.filename.endswith(".wallpaper/Wallpaper.plist")]
        if not plists or archive.testzip():
            raise ValueError("archive")
        for f in plists:
            prefix = f.filename.rsplit("/", 1)[0] + "/"
            if f.file_size > 1_000_000 or not isinstance(plistlib.loads(archive.read(f)), dict):
                raise ValueError("plist")
            if not any(n.startswith(prefix) and n.endswith("/main.caml") for n in names):
                raise ValueError("CAML")


def cf(path, method="GET", body=None, content="application/json"):
    url = "https://api.cloudflare.com/client/v4/accounts/" + env("CF_ACCOUNT_ID") + path
    response = request(url, method, body, env("CF_API_TOKEN"), content)
    if not response["success"]:
        raise RuntimeError("Cloudflare API")
    return response["result"]


def upload(db_id, username, admin):
    bindings = [{"type": "d1", "name": "DB", "id": db_id}]
    for name, value in {"REPO": env("GITHUB_REPOSITORY"), "BOT_NAME": username, "ADMIN_ID": admin}.items():
        bindings.append({"type": "plain_text", "name": name, "text": value})
    for name, value in {"BOT_TOKEN": env("BOT_TOKEN"), "DISPATCH_TOKEN": env("DISPATCH_TOKEN"),
                        "JOB_SECRET": secret("job"), "HOOK_SECRET": secret("telegram")}.items():
        bindings.append({"type": "secret_text", "name": name, "text": value})
    metadata = {"main_module": "worker.mjs", "bindings": bindings, "compatibility_date": "2025-04-01"}
    boundary = secrets.token_hex(24)
    payload = (f'--{boundary}\r\nContent-Disposition: form-data; name="metadata"\r\n'
               f'Content-Type: application/json\r\n\r\n{json.dumps(metadata)}\r\n'
               f'--{boundary}\r\nContent-Disposition: form-data; name="worker.mjs"; filename="worker.mjs"\r\n'
               'Content-Type: application/javascript+module\r\n\r\n').encode()
    payload += Path("worker.mjs").read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    cf("/workers/scripts/"+NAME, "PUT", payload, "multipart/form-data; boundary="+boundary)


def job(origin, action, key=None):
    return request(origin+"/job", "POST", {"action": action, "id": key}, secret("job"), raw=True)


def deploy():
    admin = os.getenv("ADMIN_ID", "").strip() or "-1"
    if not re.fullmatch(r"-1|[1-9][0-9]{0,15}", admin):
        raise ValueError("ADMIN_ID must be numeric")
    print("Checking bot and public release repository")
    user = telegram("getMe")
    repo = request("https://api.github.com/repos/"+env("GITHUB_REPOSITORY"))
    if repo["private"] or repo["default_branch"] != "main":
        raise ValueError("Use a dedicated public library repository with main branch")
    print("Checking workers.dev and D1")
    sub = cf("/workers/subdomain")["subdomain"]
    if not sub:
        raise ValueError("Register workers.dev subdomain first")
    origin = f"https://{NAME}.{sub}.workers.dev"
    db = next((r for r in cf("/d1/database?name="+NAME) if r["name"] == NAME), None)
    if not db:
        db = cf("/d1/database", "POST", {"name": NAME})
    print("Deploying worker")
    upload(db["uuid"], user["username"], admin)
    cf("/workers/scripts/"+NAME+"/subdomain", "POST", {"enabled": True})
    for attempt in range(12):
        try:
            if job(origin, "init") == b"OK" and request(origin+"/catalog.json")["bot"] == user["username"]:
                break
        except (urllib.error.URLError, TimeoutError, ValueError):
            pass
        time.sleep(5)
    else:
        raise RuntimeError("Worker not ready; check workers.dev and retry")
    print("Connecting Telegram")
    telegram("setWebhook", url=origin+"/telegram", secret_token=secret("telegram"),
             allowed_updates=["message", "callback_query"], max_connections=1)
    summary = f"LIBRARY_URL = {origin}\n\nBot: @{user['username']}\n"
    if admin == "-1":
        summary += "\nSend /id, add ADMIN_ID to Secrets and run Deploy again.\n"
    print(summary)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(env("GITHUB_STEP_SUMMARY"), "a") as out:
            out.write(summary)


def gh(path, method="GET", data=None, mime="application/json"):
    host = "uploads" if "/assets?name=" in path else "api"
    url = f"https://{host}.github.com/repos/{env('GITHUB_REPOSITORY')}/"+path
    return request(url, method, data, env("GH_TOKEN"), mime)


def lookup(tag):
    try:
        return gh("releases/tags/"+tag)
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
        return None


def remove_release(tag, release):
    if release:
        gh("releases/"+str(release["id"]), "DELETE")
    try:
        gh("git/refs/tags/"+tag, "DELETE")
    except urllib.error.HTTPError as error:
        if error.code not in (404, 422):
            raise


def release(tag, task):
    old = lookup(tag)
    if task["state"] == "removing":
        return remove_release(tag, old)
    if task["state"] != "queued":
        raise ValueError("Invalid job state")
    if old:
        if {a["name"] for a in old["assets"]} == {"preview.mp4", "wallpaper.tendies"}:
            return
        raise RuntimeError("Incomplete existing release")
    print("Validating package and preview")
    package = download(task["doc"])
    check_package(package)
    video = download(task["video"])
    if video[4:8] != b"ftyp":
        raise ValueError("Invalid MP4")
    print("Uploading release")
    draft = gh("releases", "POST", {"tag_name": tag, "name": "Tendies • "+tag[4:],
                                     "draft": True, "target_commitish": "main"})
    path = "releases/"+str(draft["id"])
    try:
        gh(path+"/assets?name=wallpaper.tendies", "POST", package, "application/octet-stream")
        gh(path+"/assets?name=preview.mp4", "POST", video, "video/mp4")
    except Exception:
        gh(path, "DELETE")
        raise
    gh(path, "PATCH", {"draft": False, "make_latest": "false"})


def publish():
    key = env("JOB")
    if not re.fullmatch("[a-f0-9]{24}", key):
        raise ValueError("Invalid job ID")
    hook = telegram("getWebhookInfo")["url"]
    if not re.fullmatch(r"https://tendies-library\.[a-z0-9-]+\.workers\.dev/telegram", hook):
        raise RuntimeError("Check webhook")
    origin = hook.removesuffix("/telegram")
    task = json.loads(job(origin, "read", key))
    try:
        release("art-"+key, task)
    except Exception:
        job(origin, "failed", key)
        raise
    for attempt in range(3):
        try:
            job(origin, "done", key)
            return
        except urllib.error.URLError:
            if attempt == 2:
                raise
            time.sleep(3)


if __name__ == "__main__":
    try:
        {"deploy": deploy, "publish": publish}[sys.argv[1]]()
    except Exception as exc:
        # Never log the full exception. A failing request may contain the bot token.
        print("Operation failed:", type(exc).__name__, getattr(exc, "code", ""))
        if isinstance(exc, (ValueError, RuntimeError)) and exc.args and str(exc).startswith(
                ("Missing ", "ADMIN_ID", "Use a dedicated", "Register workers", "Worker not ready", "Check webhook")):
            print(str(exc))
        sys.exit(1)
