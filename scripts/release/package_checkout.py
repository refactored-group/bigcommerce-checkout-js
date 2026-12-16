"""Check one local checkout build. Write immutable dependencies and aliases separately."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import shutil

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("dist", type=Path)
parser.add_argument("output", type=Path, help="A new, empty path outside dist")
args = parser.parse_args()
dist, output = args.dist.resolve(), args.output.resolve()
if output.exists() or dist in output.parents:
    parser.error("Choose an unused path outside dist")


def source(name):
    file = dist / name
    if (file.resolve() != file or dist not in file.parents or not file.is_file()
            or any(part.startswith(".") for part in Path(name).parts)):
        raise ValueError(f"Unexpected or missing asset {name!r}")
    return file


manifest = json.loads(source("manifest.json").read_text())
version = manifest["appVersion"]
if not re.fullmatch(r"\d+\.\d+\.\d+", version):
    raise ValueError("Review the build version")
scripts = set(manifest["js"] + manifest["dynamicChunks"]["js"])
styles = set(manifest["css"] + manifest["dynamicChunks"]["css"])
if not scripts or not styles or set(manifest["integrity"]) != scripts | styles:
    raise ValueError("All startup and lazy assets need integrity entries")
for name in scripts | styles:
    if not re.fullmatch(r"[a-zA-Z0-9._-]+\.(js|css)", name):
        raise ValueError(f"Unexpected manifest path {name!r}")
    asset = source(name).read_bytes()
    hashes = set()
    for token in manifest["integrity"][name].split():
        algorithm, expected = token.split("-", 1)
        if algorithm not in ("sha256", "sha384", "sha512"):
            raise ValueError(f"Unsupported digest for {name}")
        if base64.b64encode(hashlib.new(algorithm, asset).digest()).decode() != expected:
            raise ValueError(f"Integrity mismatch for {name}")
        hashes.add(algorithm)
    if hashes != {"sha256", "sha384", "sha512"}:
        raise ValueError(f"Incomplete integrity set for {name}")

aliases = {"manifest.json", "loader.js", "auto-loader.js"}
dependencies = scripts | styles
for alias in aliases:
    base, suffix = alias.rsplit(".", 1)
    target = f"{base}-{version}.{suffix}"
    if source(alias).read_bytes() != source(target).read_bytes():
        raise ValueError(f"Alias differs from {target}")
    dependencies.add(target)
if dependencies & aliases:
    raise ValueError("A dependency would overwrite an active alias")
for file in dist.rglob("*"):
    name = file.relative_to(dist).as_posix()
    if file.is_symlink():
        raise ValueError(f"Unexpected link {name}")
    if file.is_dir() or name in dependencies | aliases or name.endswith(".map"):
        continue
    if name in {f"manifest-{part}-{version}.json" for part in ("app", "loader")}:
        continue
    if (re.fullmatch(r"static/[a-zA-Z0-9_@.-]+-[a-f0-9]+\.(png|svg|webp|woff2?)", name)
            or name.removesuffix(".LICENSE.txt") in scripts):
        dependencies.add(name)
    else:
        raise ValueError(f"Review unexpected distribution file {name}")

output.mkdir()
for group, names in [("dependencies", dependencies), ("aliases", aliases)]:
    with (output / f"{group}.sha256").open("x") as ledger:
        for name in sorted(names):
            dest = output / group / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source(name), dest)
            ledger.write(f"{hashlib.sha256(dest.read_bytes()).hexdigest()}  {name}\n")
print(f"Verified {version} with {len(manifest['integrity'])} integrity entries")
print(f"Prepared {len(dependencies)} dependencies and {len(aliases)} aliases in {output}")
