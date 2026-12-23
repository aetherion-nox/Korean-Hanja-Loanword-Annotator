"""Download byte-pinned build inputs from the first official product releases."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess

BASELINES = {
    "web": ("web-v2.0.5", "Korean-Web-Annotator-v2.0.5.zip", "5cfe4d0a5027e9ba613f4d515fe4c54c32b2b55fae42e91367a81a430162e032"),
    "epub": ("epub-v2.0.0", "Korean-EPUB-Annotator-v2.0.0.zip", "476bf63dd7e0ffc7c3e3cfc77313d8c7b5d5ede7bc6c66b5023992d475379aad"),
    "srt": ("srt-v2.0.0", "Korean-SRT-Annotator-v2.0.0.zip", "c26b6caa600a48aaa5440c84f24b3f7f5bdd592be65161f201ac7a76f6fa1eb5"),
    "hanja": ("web-v2.0.5", "hanja_dict.zip", "d41b9ac1fb9119d9fe5cd2db7c7e6bf77a4563240e75c2f5ea0ccf85c490fb6d"),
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
