import base64
from email.message import Message
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from publish import ALIASES, Storage, check_production, check_response, deploy, metadata, read_bundle


def release(tag):
    return {name: (tag + name).encode() for name in (*ALIASES, f"runtime-{tag}.js", f"payment-{tag}.css")}


class MemoryStorage:
    """In-memory origin with an observable edge and conditional writes."""
    def __init__(self, files):
        self.files = files.copy()
        self.generations = dict.fromkeys(files, "1")
        self.writes = []
        self.checked = []

    def lookup(self, name):
        if name in self.files:
            return dict(metadata(name, self.files[name]), generation=self.generations[name], metageneration="1")

    def put(self, name, data, previous):
        if previous != self.lookup(name):
            raise ValueError("Generation conflict")
        self.files[name] = data
        self.generations[name] = str(int(self.generations.get(name, 0)) + 1)
        self.writes.append(name)
        return self.lookup(name)

    def verify(self, name, data):
        if self.files.get(name) != data:
            raise ValueError("Stale CDN")
        self.checked.append(name)


class PackageTest(unittest.TestCase):
    def test_package_verifies_hashes_and_excludes_private_files(self):
        with TemporaryDirectory() as tmp:
            dist = Path(tmp) / "dist"
            dist.mkdir()
            assets = {"start.js": b"start", "lazy.css": b"lazy"}
            manifest = {
                "appVersion": "1.2.3", "js": ["start.js"], "css": [],
                "dynamicChunks": {"js": [], "css": ["lazy.css"]},
                "integrity": {},
            }
            for name, body in assets.items():
                (dist / name).write_bytes(body)
                manifest["integrity"][name] = " ".join(
                    algo + "-" + base64.b64encode(hashlib.new(algo, body).digest()).decode()
                    for algo in ("sha256", "sha384", "sha512"))
            for alias in ALIASES:
                base, ext = alias.split(".")
                body = json.dumps(manifest).encode() if ext == "json" else b"loader"
                (dist / alias).write_bytes(body)
                (dist / f"{base}-1.2.3.{ext}").write_bytes(body)
            (dist / "start.js.map").write_text("source map")
            tool = Path(__file__).with_name("package_checkout.py")

            def package(output):
                return subprocess.run([sys.executable, str(tool), str(dist), str(output)],
                                      capture_output=True, text=True)

            bundle = Path(tmp) / "bundle"
            result = package(bundle)
            self.assertEqual(result.returncode, 0, result.stderr)
            files = read_bundle(bundle)
            self.assertNotIn("start.js.map", files)
            self.assertEqual(files["lazy.css"], b"lazy")
            (dist / ".env").write_text("test")
            self.assertNotEqual(package(Path(tmp) / "unknown").returncode, 0)
            (dist / ".env").unlink()
            (dist / "lazy.css").write_bytes(b"wrong hash")
            self.assertNotEqual(package(Path(tmp) / "corrupt").returncode, 0)
            (bundle / "aliases" / "loader.js").write_bytes(b"tampered")
            with self.assertRaises(ValueError):
                read_bundle(bundle)


class PilotTest(unittest.TestCase):
    @patch("publish.subprocess.check_output", return_value="fixture")
    def test_release_never_touches_shared_paths(self, _):
        with self.assertRaises(ValueError):
            Storage("autoffl-static-prod", "../bad")
        store = Storage("autoffl-static-prod", "pilot-1")
        with patch.object(store, "api") as api:
            store.lookup("auto-loader.js")
            self.assertTrue(api.call_args.args[0].endswith("big-commerce-checkout%2Freleases%2Fpilot-1%2Fauto-loader.js"))
            with self.assertRaises(ValueError):
                store.put("auto-loader.js", b"change", {"generation": "1", "metageneration": "1"})
            self.assertEqual(api.call_count, 1)


class PublishTest(unittest.TestCase):
    def setUp(self):
        self.old, self.new = release("old"), release("new")
        self.store = MemoryStorage(self.old)

    def test_aliases_last_and_old_assets_retained(self):
        deploy(self.store, self.new)
        self.assertEqual(self.store.writes[-3:], ["manifest.json", "loader.js", "auto-loader.js"])
        self.assertEqual(self.store.checked[-3:], list(ALIASES))
        self.assertTrue(self.new.items() <= self.store.files.items())
        for name in self.old.keys() - set(ALIASES):
            self.assertEqual(self.old[name], self.store.files[name])

    def test_read_only_preflight(self):
        deploy(self.store, self.new, expected=self.old, dry_run=True)
        self.assertFalse(self.store.writes)
        self.assertEqual(self.store.files, self.old)

    def test_wrong_environment(self):
        with self.assertRaises(ValueError):
            check_production({"checkout.js": b"app-stage.automaticffl.com"})

    def test_resume_and_restore_partial_switch(self):
        for target in (self.old, self.new):
            store = MemoryStorage(self.old)
            store.files["manifest.json"] = self.new["manifest.json"]
            deploy(store, target, expected=self.old if target is self.new else self.new)
            self.assertTrue(target.items() <= store.files.items())

    def test_repeat_without_rewrites(self):
        deploy(self.store, self.old)
        self.assertFalse(self.store.writes)
        self.assertCountEqual(self.old, self.store.checked)

    def test_immutable_conflict(self):
        self.new["runtime-old.js"] = b"changed"
        with self.assertRaises(ValueError):
            deploy(self.store, self.new)
        self.assertFalse(self.store.writes)

    def test_failed_upload_or_failed_edge_check(self):
        for phase in ("put", "verify"):
            store = MemoryStorage(self.old)
            with patch.object(store, phase, side_effect=OSError("offline")), self.assertRaises(OSError):
                deploy(store, self.new)
            self.assertFalse(set(store.writes).intersection(ALIASES))

    def test_failed_manifest_check_does_not_publish_loaders(self):
        check = self.store.verify

        def verify(name, data):
            if name == "manifest.json":
                raise ValueError("stale edge")
            check(name, data)

        self.store.verify = verify
        with self.assertRaises(ValueError):
            deploy(self.store, self.new)
        self.assertEqual(self.store.files["loader.js"], self.old["loader.js"])
        self.assertEqual(self.store.files["auto-loader.js"], self.old["auto-loader.js"])

    def test_concurrent_publisher(self):
        put = self.store.put

        def racing_put(name, data, previous):
            if name == "manifest.json":
                self.store.generations[name] = "7"
            return put(name, data, previous)

        self.store.put = racing_put
        with self.assertRaises(ValueError):
            deploy(self.store, self.new)
        self.assertFalse(set(self.store.writes).intersection(ALIASES))

    def test_restore_and_reject_unrelated_release(self):
        deploy(self.store, self.new)
        with self.assertRaises(ValueError):
            deploy(self.store, self.old, expected=release("other"))
        deploy(self.store, self.old, expected=self.new)
        self.assertTrue(self.old.items() <= self.store.files.items())
        self.assertEqual(self.store.files["runtime-new.js"], self.new["runtime-new.js"])

    def test_wrong_hash_type_credentials_cors_and_alias_cache(self):
        good = {"Content-Type": "text/javascript", "Access-Control-Allow-Origin": "*",
                "Cache-Control": "public,no-cache,max-age=0,must-revalidate"}
        for change in ({"Content-Type": "text/html"}, {"Cache-Control": "public,max-age=300"},
                       {"Access-Control-Allow-Origin": "https://one.example"},
                       {"Access-Control-Allow-Credentials": "true"}, {}):
            headers = Message()
            for key, value in {**good, **change}.items():
                headers[key] = value
            with self.assertRaises(ValueError):
                check_response("auto-loader.js", b"expected", b"expected" if change else b"bad", headers, "*")
        check_response("auto-loader.js", b"expected", b"expected", headers, "*")


if __name__ == "__main__":
    unittest.main()
