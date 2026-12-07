"""Drawing kit shared by the paseo-pstack diagram generators.

Each gen_*.py script imports this module, places cards, decisions and arrows
at absolute pixel positions, and writes one HTML page next to itself. The
module uses the Python 3 standard library only. Icons and logos are read from
icons/ and logos/ (sources and licenses in NOTICE.md) and inlined. The page
names only locally installed fonts, so it loads nothing from the network.

The text width check is an estimate: about 0.56 em per character for the sans
font and 0.61 em for the mono font. A generator exits with status 1 when a
line overflows its box by that estimate.
"""

import html
import re
import sys
from pathlib import Path

ASSETS = Path(__file__).resolve().parent

PAPER = "#f7f7f5"
INK = "#1b2130"
MUTED = "#566173"
RULE = "#d0d5dd"
CARD = "#ffffff"
SLATE = "#475467"
TEAL = "#0e7066"
VIOLET = "#6440bf"
AMBER = "#a85a06"
CRIMSON = "#b42318"
GREEN = "#2b7a4b"

TINT = {
    SLATE: "#f2f4f7",
    TEAL: "#eef7f6",
    VIOLET: "#f4f1fb",
    AMBER: "#fdf6ec",
    CRIMSON: "#fcf1f0",
    GREEN: "#eef6f1",
}

SANS = "'Noto Sans', 'DejaVu Sans', Arial, sans-serif"
MONO = "'DejaVu Sans Mono', 'Noto Sans Mono', Menlo, monospace"

LOGO_FILES = {
    "github": "github.svg",
    "paseo": "paseo-favicon-light.svg",
    "claude": "claude-color.svg",
    "codex": "codex-color.svg",
    "antigravity": "antigravity-color.svg",
}


def measure(text, size, mono=False, bold=False):
    per_char = 0.61 if mono else (0.6 if bold else 0.56)
    return len(text) * size * per_char


def _svg_parts(path):
    src = path.read_text()
    src = re.sub(r"<!--.*?-->", "", src, flags=re.S)
    src = re.sub(r"<title>.*?</title>", "", src, flags=re.S)
    match = re.search(r"<svg([^>]*)>(.*)</svg>", src, flags=re.S)
    inner = re.sub(r"\s*\n\s*", " ", match.group(2)).strip()
    return match.group(1), inner


class Canvas:
    """An SVG drawing in five layers, painted in this order."""

    LAYERS = ("zones", "wires", "cards", "labels", "front")

    def __init__(self, width, height, title, subtitle):
        self.width = width
        self.height = height
        self.title = title
        self.subtitle = subtitle
        self.layers = {name: [] for name in self.LAYERS}
        self.problems = []
        self.logos_used = set()
        self.markers_used = set()
        self.icon_cache = {}

    # Text

    def text(self, x, y, s, size=11, color=INK, weight=400, mono=False,
             anchor="start", layer="cards", spacing=0.0):
        attrs = [f'x="{x:g}"', f'y="{y:g}"', f'fill="{color}"', f'font-size="{size:g}"',
                 f'font-family="{MONO if mono else SANS}"']
        if weight != 400:
            attrs.append(f'font-weight="{weight}"')
        if anchor != "start":
            attrs.append(f'text-anchor="{anchor}"')
        if spacing:
            attrs.append(f'letter-spacing="{spacing:g}em"')
        self.layers[layer].append(f"<text {' '.join(attrs)}>{html.escape(s)}</text>")

    def check_fit(self, s, size, room, where, mono=False, bold=False):
        need = measure(s, size, mono, bold)
        if need > room:
            self.problems.append(f"{where}: '{s}' needs {need:.0f}px, has {room:.0f}px")

    # Icons and logos

    def icon(self, name, x, y, size, color, layer="cards"):
        if name not in self.icon_cache:
            self.icon_cache[name] = _svg_parts(ASSETS / "icons" / f"{name}.svg")[1]
        scale = size / 24
        self.layers[layer].append(
            f'<g transform="translate({x:g} {y:g}) scale({scale:g})" fill="none" '
            f'stroke="{color}" stroke-width="2" stroke-linecap="round" '
            f'stroke-linejoin="round">{self.icon_cache[name]}</g>')

    def logo(self, name, x, y, size, layer="cards"):
        self.logos_used.add(name)
        self.layers[layer].append(
            f'<use href="#logo-{name}" x="{x:g}" y="{y:g}" width="{size:g}" height="{size:g}"/>')

    def logo_line(self, x, y, items, size=11, color=INK, layer="cards"):
        """Logo and name pairs on one baseline. Returns the x after the last name."""
        for name, label in items:
            self.logo(name, x, y - size + 1.5, size + 1, layer)
            x += size + 6
            self.text(x, y, label, size, color, 500, layer=layer)
            x += measure(label, size) + 14
        return x

    # Shapes

    def zone(self, x, y, w, h, title, color=SLATE, logo=None, icon=None):
        """A dashed frame with its title in the top-left corner."""
        self.layers["zones"].append(
            f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="12" '
            f'fill="{TINT.get(color, PAPER)}" stroke="{color}" stroke-opacity="0.55" '
            f'stroke-width="1.2" stroke-dasharray="6 4"/>')
        tx = x + 16
        if logo:
            self.logo(logo, tx, y + 11, 15, "zones")
            tx += 21
        elif icon:
            self.icon(icon, tx, y + 11, 15, color, "zones")
            tx += 21
        self.text(tx, y + 23, title.upper(), 10.5, color, 700, layer="zones", spacing=0.08)
        self.check_fit(title.upper(), 10.5 * 1.08, w - (tx - x) - 12, f"zone {title}", bold=True)

    def chip(self, x, y, s, color, layer="cards"):
        """A small rounded tag. Returns its width."""
        w = measure(s, 8.5, mono=True) + 12
        self.layers[layer].append(
            f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="16" rx="8" fill="{CARD}" '
            f'stroke="{color}" stroke-width="1"/>')
        self.text(x + w / 2, y + 11.5, s, 8.5, color, 700, mono=True, anchor="middle", layer=layer)
        return w

    def card(self, x, y, w, h, title, body=(), color=SLATE, icon=None, logo=None,
             chip=None, planned=False, mono_body=False, body_size=10.5):
        """A white card with a coloured bar on the left, a header and body lines.

        A planned card has a dashed amber border. `chip` is a short tag drawn in
        the top-right corner.
        """
        stroke = AMBER if planned else RULE
        dash = ' stroke-dasharray="5 3"' if planned else ""
        self.layers["cards"].append(
            f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="8" fill="{CARD}" '
            f'stroke="{stroke}" stroke-width="1.1"{dash}/>')
        self.layers["cards"].append(
            f'<rect x="{x:g}" y="{y + 8:g}" width="3.5" height="{h - 16:g}" rx="1.75" fill="{color}"/>')
        tx = x + 14
        if logo:
            self.logo(logo, tx, y + 11, 16)
            tx += 23
        elif icon:
            self.icon(icon, tx, y + 11, 16, color)
            tx += 23
        room = w - (tx - x) - 12
        if chip:
            cw = measure(chip, 8.5, mono=True) + 12
            self.chip(x + w - cw - 10, y + 11, chip, AMBER if planned else color)
            room -= cw + 8
        self.text(tx, y + 24, title, 12.5, INK, 700)
        self.check_fit(title, 12.5, room, f"card {title}", bold=True)
        line_h = body_size * 1.45
        top = y + 44
        for i, line in enumerate(body):
            self.text(x + 14, top + i * line_h, line, body_size, MUTED, mono=mono_body)
            self.check_fit(line, body_size, w - 26, f"card {title}", mono=mono_body)
        bottom = top + (len(body) - 1) * line_h + 6 if body else y + 30
        if bottom > y + h:
            self.problems.append(f"card {title}: body ends at {bottom:.0f}, card ends at {y + h:g}")

    def quote(self, x, y, w, h, heading, lines, color):
        """A box that shows text word for word, in the mono font."""
        self.layers["cards"].append(
            f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="8" '
            f'fill="{TINT.get(color, CARD)}" stroke="{color}" stroke-width="1.2"/>')
        self.text(x + 14, y + 22, heading, 11, color, 700)
        self.check_fit(heading, 11, w - 28, f"quote {heading}", bold=True)
        for i, line in enumerate(lines):
            self.text(x + 14, y + 44 + i * 16, line, 10.5, INK, mono=True)
            self.check_fit(line, 10.5, w - 28, f"quote {heading}", mono=True)
        if y + 44 + (len(lines) - 1) * 16 + 6 > y + h:
            self.problems.append(f"quote {heading}: text runs past the box")

    def outcome(self, x, y, w, h, lines, color=SLATE):
        """A rounded end state of a flow."""
        self.layers["cards"].append(
            f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="{h / 2:g}" '
            f'fill="{TINT.get(color, CARD)}" stroke="{color}" stroke-width="1.2"/>')
        first = y + h / 2 + 4 - (len(lines) - 1) * 7
        for i, line in enumerate(lines):
            self.text(x + w / 2, first + i * 14, line, 11 if i == 0 else 10,
                      INK if i == 0 else MUTED, 600 if i == 0 else 400, anchor="middle")
            self.check_fit(line, 11, w - 20, f"outcome {lines[0]}", bold=i == 0)

    def decision(self, cx, cy, hw, hh, lines, color=VIOLET):
        """A diamond with its question in the middle."""
        points = f"{cx:g},{cy - hh:g} {cx + hw:g},{cy:g} {cx:g},{cy + hh:g} {cx - hw:g},{cy:g}"
        self.layers["cards"].append(
            f'<polygon points="{points}" fill="{CARD}" stroke="{color}" stroke-width="1.4"/>')
        first = cy + 4 - (len(lines) - 1) * 7
        for i, line in enumerate(lines):
            self.text(cx, first + i * 14, line, 10.5, INK, 600, anchor="middle")
            self.check_fit(line, 10.5, hw * 1.25, f"decision {lines[0]}", bold=True)

    def badge(self, n, cx, cy, color):
        self.layers["front"].append(
            f'<circle cx="{cx:g}" cy="{cy:g}" r="10" fill="{color}" stroke="{CARD}" stroke-width="2"/>')
        self.text(cx, cy + 3.8, str(n), 10.5, CARD, 700, anchor="middle", layer="front")

    # Arrows

    def _marker(self, color):
        self.markers_used.add(color)
        return f"url(#head-{color.lstrip('#')})"

    @staticmethod
    def _rounded_path(points, radius=8):
        out = [f"M{points[0][0]:g},{points[0][1]:g}"]
        for i in range(1, len(points) - 1):
            (px, py), (cx, cy), (nx, ny) = points[i - 1], points[i], points[i + 1]
            d_in = abs(cx - px) + abs(cy - py)
            d_out = abs(nx - cx) + abs(ny - cy)
            r = min(radius, d_in / 2, d_out / 2)

            def step(ax, ay, bx, by, dist):
                length = abs(bx - ax) + abs(by - ay)
                return ax + (bx - ax) * dist / length, ay + (by - ay) * dist / length

            sx, sy = step(cx, cy, px, py, r)
            ex, ey = step(cx, cy, nx, ny, r)
            out.append(f"L{sx:g},{sy:g} Q{cx:g},{cy:g} {ex:g},{ey:g}")
        out.append(f"L{points[-1][0]:g},{points[-1][1]:g}")
        return " ".join(out)

    def arrow(self, points, color=SLATE, dashed=False, label=None, at=None, head=True):
        """An arrow through right-angle points. `at` is the centre of its label."""
        dash = ' stroke-dasharray="6 4"' if dashed else ""
        end = f' marker-end="{self._marker(color)}"' if head else ""
        self.layers["wires"].append(
            f'<path d="{self._rounded_path(points)}" fill="none" stroke="{color}" '
            f'stroke-width="1.5"{dash}{end}/>')
        if label:
            if at is None:
                (ax, ay), (bx, by) = points[0], points[1]
                at = ((ax + bx) / 2, (ay + by) / 2)
            self.label(at[0], at[1], label, color)

    def label(self, cx, cy, s, color=MUTED, background=PAPER):
        w = measure(s, 9.5) + 10
        self.layers["labels"].append(
            f'<rect x="{cx - w / 2:g}" y="{cy - 8:g}" width="{w:g}" height="16" rx="3" '
            f'fill="{background}"/>')
        self.text(cx, cy + 3.5, s, 9.5, color, 600, anchor="middle", layer="labels")

    # Legend

    def legend(self, x, y, items):
        """Items are (kind, colour, text); kind is "arrow", "dashed" or "planned"."""
        self.text(x, y + 4, "LEGEND", 9.5, MUTED, 700, layer="front", spacing=0.08)
        cx = x + 64
        for kind, color, s in items:
            if kind == "planned":
                self.layers["front"].append(
                    f'<rect x="{cx:g}" y="{y - 6:g}" width="26" height="14" rx="3" fill="{CARD}" '
                    f'stroke="{AMBER}" stroke-dasharray="4 2"/>')
            else:
                dash = ' stroke-dasharray="6 4"' if kind == "dashed" else ""
                self.layers["front"].append(
                    f'<path d="M{cx:g},{y + 1:g} L{cx + 26:g},{y + 1:g}" stroke="{color}" '
                    f'stroke-width="1.5"{dash} marker-end="{self._marker(color)}"/>')
            self.text(cx + 34, y + 4.5, s, 10, INK, layer="front")
            cx += 34 + measure(s, 10) + 26

    # Output

    def _defs(self):
        out = []
        for color in sorted(self.markers_used):
            out.append(
                f'<marker id="head-{color.lstrip("#")}" viewBox="0 0 10 10" refX="9" refY="5" '
                f'markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
                f'<path d="M0,1 L9,5 L0,9 z" fill="{color}"/></marker>')
        for name in sorted(self.logos_used):
            attrs, inner = _svg_parts(ASSETS / "logos" / LOGO_FILES[name])
            view_box = re.search(r'viewBox="([^"]+)"', attrs).group(1)
            out.append(f'<symbol id="logo-{name}" viewBox="{view_box}">{inner}</symbol>')
        return "".join(out)

    def svg(self):
        head = [
            f'<rect width="{self.width}" height="{self.height}" fill="{PAPER}"/>',
            f'<text x="40" y="46" fill="{INK}" font-size="22" font-family="{SANS}" '
            f'font-weight="700">{html.escape(self.title)}</text>',
            f'<text x="40" y="70" fill="{MUTED}" font-size="12.5" font-family="{SANS}">'
            f'{html.escape(self.subtitle)}</text>',
        ]
        body = [part for name in self.LAYERS for part in self.layers[name]]
        return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.width}" '
                f'height="{self.height}" viewBox="0 0 {self.width} {self.height}" role="img" '
                f'aria-label="{html.escape(self.title)}"><defs>{self._defs()}</defs>'
                + "".join(head + body) + "</svg>")

    def write(self, name, generator):
        """Write <name>.html beside this module and stop on any layout problem."""
        page = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="diagram-size" content="{self.width}x{self.height}">
<title>{html.escape(self.title)}</title>
<style>
html, body {{ margin: 0; background: {PAPER}; }}
svg text {{ white-space: pre; }}
svg {{ display: block; margin: 0 auto; max-width: 100%; height: auto; }}
</style>
</head>
<body>
<!-- Generated by {generator}. Edit the generator, not this file. -->
{self.svg()}
</body>
</html>
"""
        (ASSETS / f"{name}.html").write_text(page)
        for problem in self.problems:
            print(f"{generator}: {problem}", file=sys.stderr)
        if self.problems:
            sys.exit(1)
