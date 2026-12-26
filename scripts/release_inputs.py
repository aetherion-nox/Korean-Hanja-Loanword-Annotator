"""Download byte-pinned build inputs from the verified stable product releases."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess

BASELINES = {
    "web": ("web-v2.0.13-stable", "Korean-Web-Annotator-v2.0.13.zip", "47483491b1b8e9d26e922063f1ebaf386622978a386bd8b5ae12b3a5a332d9e7"),
    "epub": ("epub-v2.0.7", "Korean-EPUB-Annotator-v2.0.7.zip", "a9c756a672f209bd30ad9057894a1f49548ecc1556379cec68a2e0fa938dc713"),
    "srt": ("srt-v2.0.7", "Korean-SRT-Annotator-v2.0.7.zip", "118e828d9105c761eb3036bb2289b1dbb6482f0f7953ef9eb6f7436db171dc1c"),
    "hanja": ("web-v2.0.13-stable", "hanja_dict.zip", "d41b9ac1fb9119d9fe5cd2db7c7e6bf77a4563240e75c2f5ea0ccf85c490fb6d"),
}


def download(kind, destination):
    tag, asset, expected = BASELINES[kind]
    if destination.exists():
        raise FileExistsError(destination)
    command = ["gh", "release", "download", tag]
    if repo := os.environ.get("GITHUB_REPOSITORY"):
        command.extend(("--repo", repo))
    command.extend(("--pattern", asset, "--output", str(destination)))
    try:
        subprocess.run(command, check=True)
        with destination.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != expected:
            raise ValueError(f"Unexpected SHA-256 for {asset}: {digest}")
    except Exception:
        destination.unlink(missing_ok=True)
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=BASELINES)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    download(args.kind, args.destination)
