"""Render each diagram HTML page in this folder to a PNG beside it.

Usage: python3 docs/assets/render_png.py /path/to/chrome-headless-shell

The browser argument is any Chromium build that accepts --headless and
--screenshot, such as chrome-headless-shell or chromium. Each page states its
size in a <meta name="diagram-size"> tag, so the screenshot matches the SVG.
PNGs are drawn at twice that size. The browser runs with --no-sandbox,
because some Linux hosts refuse its sandbox, so give it only these local pages. Unlike the HTML, the PNG bytes depend on
the browser and fonts, so a rerun may change them.
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path

ASSETS = Path(__file__).resolve().parent


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    browser = sys.argv[1]
    for page in sorted(ASSETS.glob("*.html")):
        size = re.search(r'name="diagram-size" content="(\d+)x(\d+)"', page.read_text())
        width, height = size.groups()
        png = page.with_suffix(".png")
        with tempfile.TemporaryDirectory() as profile:
            subprocess.run([
                browser, "--headless", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
                f"--user-data-dir={profile}", "--force-device-scale-factor=2",
                f"--window-size={width},{height}", f"--screenshot={png}",
                page.as_uri(),
            ], check=True, capture_output=True)
        print(f"{png.name}: {width}x{height} at 2x")


if __name__ == "__main__":
    main()
