"""Publish one packaged checkout. Default to a read-only preflight."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import subprocess
import time
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
import uuid

ALIASES = ("manifest.json", "loader.js", "auto-loader.js")
PREFIX = "big-commerce-checkout/"
# Each environment reads its own public delivery URL. Only production serves all origins.
TARGETS = {
    "autoffl-static-prod": ("https://static.automaticffl.com", "*"),
    "autoffl-static-stage": ("https://static-stage.automaticffl.com", "https://ffl-install-test.mybigcommerce.com"),
    "autoffl-static-test": ("https://storage.googleapis.com/autoffl-static-test", None),
}
TYPES = {".js": "text/javascript", ".css": "text/css", ".json": "application/json",
         ".txt": "text/plain", ".svg": "image/svg+xml", ".png": "image/png",
         ".webp": "image/webp", ".woff": "font/woff", ".woff2": "font/woff2"}


def read_bundle(folder):
    files = {}
    for group in ("dependencies", "aliases"):
        root = (folder / group).resolve()
        for line in (folder / (group + ".sha256")).read_text().splitlines():
            digest, name = line.split("  ", 1)
            path = root / name
            if (name in files or not re.fullmatch(r"(static/)?[a-zA-Z0-9_@~-][a-zA-Z0-9_@.~\-]*", name)
                    or path.resolve() != path or path.suffix not in TYPES
                    or (name in ALIASES) != (group == "aliases")):
                raise ValueError(f"Unexpected release path {name}")
            files[name] = path.read_bytes()
            if hashlib.sha256(files[name]).hexdigest() != digest:
                raise ValueError(f"Corrupt release file {name}")
    if not set(ALIASES) <= files.keys():
        raise ValueError("Incomplete entry points")
    manifest = json.loads(files["manifest.json"])
    required = set(manifest["js"] + manifest["css"])
    for group in manifest["dynamicChunks"].values():
        required.update(group)
    if "integrity" in manifest:
        required.update(manifest["integrity"])
        for alias in ALIASES:
            base, extension = alias.rsplit(".", 1)
            versioned = f"{base}-{manifest['appVersion']}.{extension}"
            if files.get(versioned) != files[alias]:
                raise ValueError(f"Broken alias {alias}")
    if not required or required.intersection(ALIASES) or not required <= files.keys():
        raise ValueError("Incomplete release dependencies")
    return files


def check_production(files):
    scripts = b"\n".join(data for name, data in files.items() if name.endswith(".js"))
    if (b"app.automaticffl.com" not in scripts
            or b"static.automaticffl.com/big-commerce-enhanced-checkout" not in scripts
            or b"app-stage.automaticffl.com" in scripts or b"static-stage.automaticffl.com" in scripts
            or b"ffl-install-test.mybigcommerce.com" in scripts):
        raise ValueError("Check production build settings before publishing")


def metadata(name, data):
    return {
        "md5Hash": base64.b64encode(hashlib.md5(data).digest()).decode(),
        "contentType": TYPES[Path(name).suffix],
        "cacheControl": ("no-cache,max-age=0,must-revalidate" if name in ALIASES
                         else "public,max-age=31536000,immutable"),
    }


def check_response(name, data, received, headers, cors):
    types = {TYPES[Path(name).suffix]}
    if name.endswith(".js"):
        types.add("application/javascript")
    if data != received or headers.get_content_type() not in types:
        raise ValueError(f"CDN bytes or MIME mismatch for {name}")
    if cors and (name.endswith((".js", ".css")) or name == "manifest.json"):
        if headers.get_all("Access-Control-Allow-Origin") != [cors] or "Access-Control-Allow-Credentials" in headers:
            raise ValueError(f"Unexpected CORS policy for {name}")
    if name in ALIASES:
        cache = {item.strip().lower() for item in headers.get("Cache-Control", "").split(",")}
        if not {"no-cache", "max-age=0", "must-revalidate"} <= cache:
            raise ValueError(f"Missing revalidation policy for {name}")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Storage:
    def __init__(self, bucket, release=None):
        if release is not None and not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*", release):
            raise ValueError("Release ID must be one directory name")
        self.prefix = PREFIX + (f"releases/{release}/" if release else "")
        self.public, self.cors = TARGETS[bucket]
        self.path = "storage/v1/b/" + bucket + "/o"
        self.token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()

    def api(self, path, body=None, headers=None):
        request = Request("https://storage.googleapis.com/" + path, data=body, headers=headers or {})
        request.add_header("Authorization", "Bearer " + self.token)
        with build_opener(NoRedirect).open(request, timeout=60) as response:
            return json.load(response)

    def lookup(self, name):
        try:
            return self.api(self.path + "/" + quote(self.prefix + name, safe=""))
        except HTTPError as error:
            if error.code == 404:
                return None
            raise

    def put(self, name, data, previous):
        # Commit metadata and bytes atomically. Never retry an ambiguous write.
        conditions = {"uploadType": "multipart", "ifGenerationMatch": "0"}
        if previous:
            if self.prefix != PREFIX or name not in ALIASES:
                raise ValueError(f"Cannot replace immutable {self.prefix}{name}")
            conditions.update(ifGenerationMatch=previous["generation"],
                              ifMetagenerationMatch=previous["metageneration"])
        info = dict(metadata(name, data), name=self.prefix + name)
        boundary = uuid.uuid4().hex
        body = (f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"
                f"{json.dumps(info)}\r\n--{boundary}\r\nContent-Type: {info['contentType']}\r\n\r\n"
                ).encode() + data + f"\r\n--{boundary}--\r\n".encode()
        saved = self.api("upload/" + self.path + "?" + urlencode(conditions), body,
                         {"Content-Type": "multipart/related; boundary=" + boundary})
        if saved["md5Hash"] != info["md5Hash"] or saved["name"] != info["name"]:
            raise ValueError(f"Storage verification failed for {name}")
        return saved

    def verify(self, name, data):
        origin = self.cors if self.cors and self.cors != "*" else "https://new-store.invalid"
        request = Request(f"{self.public}/{self.prefix}{name}", headers={"Origin": origin, "Cache-Control": "no-cache"})
        for delay in (1, 2, 4, 8, 0):
            try:
                with build_opener(NoRedirect).open(request, timeout=30) as response:
                    check_response(name, data, response.read(), response.headers, self.cors)
                return
            except (OSError, ValueError):
                if not delay:
                    raise
                time.sleep(delay)


def matches(name, data, current):
    return current is not None and current.get("md5Hash") == metadata(name, data)["md5Hash"]


def deploy(store, files, *, expected=None, dry_run=False):
    dependencies = sorted(set(files) - set(ALIASES))
    # Snapshot revisions before any upload, including aliases another build could change.
    with ThreadPoolExecutor(max_workers=6) as pool:
        current = dict(zip(files, pool.map(store.lookup, files)))
        if expected is not None:
            for name in ALIASES:
                # Permit a restart after a partial alias switch, never a third release.
                if not any(matches(name, bundle[name], current[name]) for bundle in (expected, files)):
                    raise ValueError(f"Unrecognized active release at {name}")
        for name in dependencies:
            if current[name] and not matches(name, files[name], current[name]):
                raise ValueError(f"Immutable collision at {name}. Use a new version.")

        def publish_dependency(name):
            if not current[name]:
                if dry_run:
                    return
                store.put(name, files[name], None)
            store.verify(name, files[name])

        # Consume every result before touching manifest, loader or auto-loader.
        list(pool.map(publish_dependency, dependencies))

    if dry_run:
        print(f"Read-only preflight: {sum(not current[n] for n in dependencies)} new dependencies")
        return
    for name in ALIASES:
        if not matches(name, files[name], current[name]):
            store.put(name, files[name], current[name])
        store.verify(name, files[name])
        print(f"Verified {name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("destination", choices=[f"gs://{b}/{PREFIX[:-1]}" for b in TARGETS])
    parser.add_argument("--release", help="Create a separate immutable releases/<id>/ pilot")
    parser.add_argument("--expect", type=Path, help="Only switch from this known release or resume it")
    parser.add_argument("--apply", action="store_true", help="Write to the selected bucket")
    args = parser.parse_args()
    files = read_bundle(args.bundle)
    expected = read_bundle(args.expect) if args.expect else None
    bucket = args.destination.split("/")[2]
    if bucket == "autoffl-static-prod":
        check_production(files)
    store = Storage(bucket, args.release)
    deploy(store, files, expected=expected, dry_run=not args.apply)


if __name__ == "__main__":
    main()
