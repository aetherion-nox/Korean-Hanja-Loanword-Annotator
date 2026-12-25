"""Download byte-pinned build inputs from the verified stable product releases."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess

BASELINES = {
    "web": ("web-v2.0.9-stable", "Korean-Web-Annotator-v2.0.9.zip", "49b8ce26ac449c0d451cd28663a92174b2080fd7b6c3ba887c937f3118c72545"),
    "epub": ("epub-v2.0.3", "Korean-EPUB-Annotator-v2.0.3.zip", "0692c601082e863c1d9df291c0aa90d37f539a6e7502d1c5689c86162f843f8c"),
    "srt": ("srt-v2.0.3", "Korean-SRT-Annotator-v2.0.3.zip", "492f51e09d8023dad504c1ea19ff05c651cc770d09a917545c15b8cc8ad038c7"),
    "hanja": ("web-v2.0.9-stable", "hanja_dict.zip", "d41b9ac1fb9119d9fe5cd2db7c7e6bf77a4563240e75c2f5ea0ccf85c490fb6d"),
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
