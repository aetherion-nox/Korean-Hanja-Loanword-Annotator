"""Download byte-pinned build inputs from the verified stable product releases."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess

BASELINES = {
    "web": ("web-v2.0.12-stable", "Korean-Web-Annotator-v2.0.12.zip", "6db9351f6d6f0fc4b583a88e18f546b912c4fae184339a29daea239e52d1e519"),
    "epub": ("epub-v2.0.6", "Korean-EPUB-Annotator-v2.0.6.zip", "4c3c3351b136970bb6db3a4bb070fa1d01ee8fde685b2fee89de1b51cb6db57f"),
    "srt": ("srt-v2.0.6", "Korean-SRT-Annotator-v2.0.6.zip", "62fcb0c35f2c750394ea39aa11f49948be4a55a4381afcf94e6a5f49a11afbdf"),
    "hanja": ("web-v2.0.12-stable", "hanja_dict.zip", "d41b9ac1fb9119d9fe5cd2db7c7e6bf77a4563240e75c2f5ea0ccf85c490fb6d"),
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
