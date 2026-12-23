"""Construct a product workspace from one canonical source tree; never copy between app sources."""
from pathlib import Path
import argparse
import json
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
PRODUCTS = ("web", "epub", "srt")


def materialize(product, destination):
    app = ROOT / "apps" / product
    files = json.loads((ROOT / "shared-files.json").read_text())
    paths = {path.relative_to(app): path for path in app.rglob("*")
             if path.is_file() and "__pycache__" not in path.parts}
    for canonical, row in files.items():
        if product not in row["products"]:
            continue
        target = Path(row["target"])
        if target.is_absolute() or ".." in target.parts or target in paths:
            raise ValueError(f"{product}: duplicate or unsafe shared target {target}")
        paths[target] = ROOT / canonical
    if destination.exists():
        raise FileExistsError(f"Use a new staging directory: {destination}")
    for target, source in sorted(paths.items()):
        dst = destination / target
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, dst)

    if product == "web":
        # Keep the local scorer inside the Web offscreen page only.
        if (destination / "wsd/host.js").is_file():
            with (destination / "engine-page.html").open("a") as page:
                page.write('<script type="module" src="wsd/host.js"></script>')
            options = destination / "options.html"
            html = options.read_text()
            assert html.count("</body>") == 1
            options.write_text(html.replace("</body>", '<script type="module" src="wsd/settings.js"></script>\n</body>'))
        # The injection handshake is separate from a provider protocol version.
        # Every extension upgrade must recognize old in-tab scripts and
        # re-inject the currently packaged content script.
        version = json.loads((destination / "manifest.json").read_text())["version"]
        for script, variable in (("content.js", "VERSION"), ("popup.js", "CONTENT_SCRIPT_VERSION"),
                                 ("service-worker.js", "CONTENT_SCRIPT_VERSION")):
            target = destination / script
            source = target.read_text()
            content, count = re.subn(
                rf"(\bconst {variable}\s*=\s*')\d+\.\d+\.\d+(-[^']+')",
                lambda match: match[1] + version + match[2], source,
            )
            if count != 1:
                raise ValueError(f"{product} {script}: expected one versioned injection handshake")
            target.write_text(content)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("product", choices=PRODUCTS)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    materialize(args.product, args.destination)
