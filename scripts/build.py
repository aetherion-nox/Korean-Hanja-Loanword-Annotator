"""Build one standalone extension from a fresh staging directory and verified runtime ZIP."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED

from materialize import ROOT, PRODUCTS, materialize
from release_inputs import BASELINES
from kiwi_runtime import install as install_kiwi, verify_zip as verify_kiwi_zip

INPUTS = {
    "web": ("Korean-Web-Annotator", "fda598596012679eb33cd7229447372e604f398ca14295e2b4dd9784b96a0c86"),
    "epub": ("Korean-EPUB-Annotator", "b34a62b4392ab6eb08000b1bd4e49d34ce29fd3b2700f9e60198c9dd64b91267"),
    "srt": ("Korean-SRT-Annotator", "750b00deec682e91003e1a57da327aa271606c2b14091823510c82e81c37c6af"),
}

def hydrate(archive, expected, stage):
    with archive.open("rb") as handle:
        actual = hashlib.file_digest(handle, "sha256").hexdigest()
    if actual not in expected:
        raise ValueError(f"Expected a trusted runtime ZIP digest from {expected}, got {actual}")
    with ZipFile(archive) as source:
        for member in source.infolist():
            parts = PurePosixPath(member.filename).parts
            if len(parts) < 3 or parts[0] == "/" or ".." in parts or member.is_dir():
                continue
            if parts[1] not in ("runtime", "icons"):
                continue
            target = stage.joinpath(*parts[1:])
            if target.exists():
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with source.open(member) as source_file, target.open("wb") as target_file:
                shutil.copyfileobj(source_file, target_file)
    packed = stage / "runtime" / "python-sources.json"
    if not packed.is_file():
        raise ValueError("Runtime does not contain the Python source manifest")
    sources = json.loads(packed.read_text())
    for path in sorted((stage / "python").rglob("*.py")):
        key = "/project/" + path.relative_to(stage / "python").as_posix()
        sources[key] = path.read_text()
    packed.write_text(json.dumps(sources, ensure_ascii=False, separators=(",", ":")))


def prepare(product, runtime, stage):
    _, expected = INPUTS[product]
    materialize(product, stage)
    hydrate(runtime, (BASELINES[product][2], expected), stage)
    install_kiwi(stage)
    if product == "epub":
        args = ["npm", "ci", "--no-audit", "--no-fund", "--ignore-scripts"]
        if os.environ.get("KRA_NPM_CACHE"):
            args.extend(["--cache", os.environ["KRA_NPM_CACHE"]])
        subprocess.run(args, cwd=stage, check=True)
        for script in ("prepare:epub", "prepare:epub-icons"):
            subprocess.run(["npm", "run", script], cwd=stage, check=True)
        shutil.copyfile(stage / "node_modules" / "fflate" / "LICENSE",
                        stage / "epub-fflate-LICENSE.txt")


def build(product, stage, output):
    prefix, _ = INPUTS[product]
    manifest = json.loads((stage / "manifest.json").read_text())
    version = manifest["version"]
    intended = json.loads((ROOT / "versions.json").read_text())[product]
    assert version == intended == json.loads((stage / "package.json").read_text())["version"]
    if product == "epub":
        assert "content_scripts" not in manifest and "default_popup" not in manifest.get("action", {})
    excludes = {"tests", "scripts", "verification", "node_modules", "__pycache__", "dist", ".github"}
    dest = output / f"{prefix}-v{version}.zip"
    output.mkdir(parents=True, exist_ok=True)
    with ZipFile(dest, "w", ZIP_DEFLATED, compresslevel=6) as release:
        for path in sorted(stage.rglob("*")):
            rel = path.relative_to(stage)
            if not path.is_file() or any(part in excludes or part.startswith(".") for part in rel.parts):
                continue
            if rel.name in {"restore_distribution.py", "package-lock.json"}:
                continue
            if product == "epub" and len(rel.parts) == 1 and rel.name in {"content.js", "content.css", "popup.js", "popup.css", "popup.html"}:
                # EPUB content and popup are legacy test fixtures, not website injection.
                continue
            release.write(path, f"{prefix}/{rel.as_posix()}")
    with ZipFile(dest) as release:
        assert release.testzip() is None
        files = set(release.namelist())
        required = {
            "manifest.json", "service-worker.js", "annotation-pipeline.js", "choice-review.js",
            "personal-dictionary.js", "personal-dictionary-settings.js", "runtime/python-sources.json",
            "runtime/models/cong.mdl", "runtime/kiwi/kiwi-wasm.wasm", "runtime/pyodide/pyodide.asm.wasm",
        }
        required.update({"web": {"content.js", "popup.html"}, "epub": {"epub.html", "epub-fflate.js", "epub-fflate-LICENSE.txt"}, "srt": {"srt.html", "srt-page.js"}}[product])
        required.update(manifest.get("icons", {}).values())
        required.update(manifest.get("action", {}).get("default_icon", {}).values())
        missing = required - {file.removeprefix(prefix+"/") for file in files}
        assert not missing, missing
        verify_kiwi_zip(release, prefix)
        assert json.loads(release.read(f"{prefix}/manifest.json"))["version"] == version
    with dest.open("rb") as artifact:
        print(dest, hashlib.file_digest(artifact, "sha256").hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("product", choices=PRODUCTS)
    parser.add_argument("--runtime", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    parser.add_argument("--stage", type=Path)
    args = parser.parse_args()
    if args.stage:
        prepare(args.product, args.runtime.resolve(), args.stage)
        build(args.product, args.stage, args.output)
    else:
        with TemporaryDirectory(prefix="kra-") as tmp:
            stage = Path(tmp) / args.product
            prepare(args.product, args.runtime.resolve(), stage)
            build(args.product, stage, args.output)

if __name__ == "__main__":
    main()
