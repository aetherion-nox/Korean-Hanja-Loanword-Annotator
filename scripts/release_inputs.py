"""Download byte-pinned build inputs from the verified stable product releases."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess

BASELINES = {
    "web": ("web-v2.0.11-stable", "Korean-Web-Annotator-v2.0.11.zip", "1a3982f20042fdc01b64fec13dac8f3b4bcd14822ad2dbc357281af8cbc00ec4"),
    "epub": ("epub-v2.0.5", "Korean-EPUB-Annotator-v2.0.5.zip", "9280e59683f9b5fa51d4776c5b40df4a25d90f429ef366ec906cc1c9e80e11f8"),
    "srt": ("srt-v2.0.5", "Korean-SRT-Annotator-v2.0.5.zip", "fb4ca72a8d412ae61a7e7d74ce602d8308d92e1862ffabc78564ac14f735e60a"),
    "hanja": ("web-v2.0.11-stable", "hanja_dict.zip", "d41b9ac1fb9119d9fe5cd2db7c7e6bf77a4563240e75c2f5ea0ccf85c490fb6d"),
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
