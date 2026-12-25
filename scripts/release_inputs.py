"""Download byte-pinned build inputs from the verified stable product releases."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess

BASELINES = {
    "web": ("web-v2.0.7-stable", "Korean-Web-Annotator-v2.0.7.zip", "4e9c5e6b3f03274083679038559adad87ca4346b570b6ee4d801da50d074371e"),
    "epub": ("epub-v2.0.1", "Korean-EPUB-Annotator-v2.0.1.zip", "003fd15bfbd3f9c41d339da7733cf0e5cd7adeb4bb817678470864c42df1e947"),
    "srt": ("srt-v2.0.1", "Korean-SRT-Annotator-v2.0.1.zip", "c7ab6559e8eca751e63f59fe8bc69d20b7d18310cbf9cc14795565d5093375e9"),
    "hanja": ("web-v2.0.7-stable", "hanja_dict.zip", "d41b9ac1fb9119d9fe5cd2db7c7e6bf77a4563240e75c2f5ea0ccf85c490fb6d"),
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
