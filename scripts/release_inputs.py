"""Download byte-pinned build inputs from the verified stable product releases."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess

BASELINES = {
    "web": ("web-v2.0.8-stable", "Korean-Web-Annotator-v2.0.8.zip", "7549ed8624996ca99a25933e5f1ff35af4c7e23174c79f9634d5874e1e5c94ab"),
    "epub": ("epub-v2.0.2", "Korean-EPUB-Annotator-v2.0.2.zip", "1df8084d682112557102dc7bce295db51d9f41122eaca9d6fe110fbf5074ef00"),
    "srt": ("srt-v2.0.2", "Korean-SRT-Annotator-v2.0.2.zip", "d7795ce5ecc63f453d8c2b296328bc8b8eef38d07077b657f77ce7c0153b5881"),
    "hanja": ("web-v2.0.8-stable", "hanja_dict.zip", "d41b9ac1fb9119d9fe5cd2db7c7e6bf77a4563240e75c2f5ea0ccf85c490fb6d"),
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
