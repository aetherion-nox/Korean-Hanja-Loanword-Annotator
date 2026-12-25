"""Download byte-pinned build inputs from the verified stable product releases."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess

BASELINES = {
    "web": ("web-v2.0.10-stable", "Korean-Web-Annotator-v2.0.10.zip", "1ea3b87353f9081acdb1a083b817d8748d35bbddd8a8a8666308950235994a56"),
    "epub": ("epub-v2.0.4", "Korean-EPUB-Annotator-v2.0.4.zip", "86ee54275888862024fd0da53a75be92c59650e3c1999ec6d2cbd9028d55d0c3"),
    "srt": ("srt-v2.0.4", "Korean-SRT-Annotator-v2.0.4.zip", "a58dde25b94b588187effbcce1ce383c6f2a8f33f73ccf20636843311e1e9add"),
    "hanja": ("web-v2.0.10-stable", "hanja_dict.zip", "d41b9ac1fb9119d9fe5cd2db7c7e6bf77a4563240e75c2f5ea0ccf85c490fb6d"),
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
