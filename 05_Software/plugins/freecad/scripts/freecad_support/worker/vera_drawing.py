"""SVG drawing of result solids (runs inside FreeCAD): an A3 sheet in first-angle projection with the front, top,
right and isometric views TechDraw projects, a standard scale that fits, overall dimensions and a title block.
TechDraw's page and PDF export need the GUI; viewPartAsSvg works in the console."""
import datetime
import os
import re
from xml.sax.saxutils import escape

import TechDraw
from FreeCAD import Vector

SHEET = (420.0, 297.0)
MARGIN = 10.0
TITLE = (180.0, 46.0)
SCALES = [(10, 1), (5, 1), (2, 1), (1, 1), (1, 2), (1, 5), (1, 10), (1, 20), (1, 50), (1, 100), (1, 200)]
VIEWS = {  # name: (direction towards the viewer, x direction on the sheet)
    "front": (Vector(0, -1, 0), Vector(1, 0, 0)),
    "top": (Vector(0, 0, 1), Vector(1, 0, 0)),
    "right": (Vector(1, 0, 0), Vector(0, 1, 0)),
    "iso": (Vector(1, -1, 1), Vector(1, 1, 0)),
}
_NUMBER = re.compile(r"-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?")


def _fmt(value):
    return f"{value:.6g}"


def _bounds(svg):
    """Extent of a TechDraw view fragment from the coordinates of its path data (arcs by their end points)."""
    xs, ys = [], []
    for data in re.findall(r'd="([^"]*)"', svg):
        tokens = re.findall(r"[MLACQZ]|" + _NUMBER.pattern, data)
        command, args = None, []
        for token in tokens + ["M"]:
            if token.isalpha():
                if command in ("M", "L") and len(args) >= 2:
                    for i in range(0, len(args) - 1, 2):
                        xs.append(args[i]); ys.append(args[i + 1])
                elif command == "A" and len(args) >= 7:
                    for i in range(0, len(args) - 6, 7):
                        xs.append(args[i + 5]); ys.append(args[i + 6])
                elif command in ("C", "Q") and len(args) >= 2:
                    for i in range(0, len(args) - 1, 2):
                        xs.append(args[i]); ys.append(args[i + 1])
                command, args = token, []
            else:
                args.append(float(token))
    if not xs:
        return (0.0, 0.0, 0.0, 0.0)
    return (min(xs), min(ys), max(xs), max(ys))


def project(doc, sources):
    """{view: (svg fragment at scale 1, bounds)} for the result objects `sources`."""
    page = doc.addObject("TechDraw::DrawPage", "VeraPage")
    template = doc.addObject("TechDraw::DrawSVGTemplate", "VeraTemplate")
    page.Template = template
    views = {}
    for name, (direction, xdir) in VIEWS.items():
        view = doc.addObject("TechDraw::DrawViewPart", f"VeraView_{name}")
        view.Source = sources
        view.Direction = direction
        view.XDirection = xdir
        view.ScaleType = "Custom"
        view.Scale = 1.0
        page.addView(view)
        views[name] = view
    doc.recompute()
    out = {}
    for name, view in views.items():
        svg = TechDraw.viewPartAsSvg(view)
        out[name] = (svg, _bounds(svg))
    names = [obj.Name for obj in (*views.values(), page, template)]
    for name in names:  # removing the page may remove its views and template with it
        if doc.getObject(name) is not None:
            doc.removeObject(name)
    return out


def _size(bounds):
    return bounds[2] - bounds[0], bounds[3] - bounds[1]


def choose_scale(views):
    fw, fh = _size(views["front"][1])
    tw, th = _size(views["top"][1])
    rw, rh = _size(views["right"][1])
    iw, ih = _size(views["iso"][1])
    gap = 25.0
    width = SHEET[0] - 2 * MARGIN - 2 * gap
    height = SHEET[1] - 2 * MARGIN - TITLE[1] - 2 * gap
    for num, den in SCALES:
        s = num / den
        if (rw + max(fw, tw)) * s + iw * s <= width and (max(fh, rh) + th) * s <= height and ih * s <= height:
            return num, den
    return SCALES[-1]


def sheet(views, facts):
    """The drawing as SVG text. `facts`: name, run, template, freecad, tool, bbox (overall, mm)."""
    num, den = choose_scale(views)
    s = num / den
    fw, fh = _size(views["front"][1])
    tw, th = _size(views["top"][1])
    rw, rh = _size(views["right"][1])
    iw, ih = _size(views["iso"][1])
    gap = 25.0
    left = MARGIN + gap
    # First angle: the right view stands left of the front view, the top view below it.
    right_x = left
    front_x = right_x + rw * s + gap
    top_y = MARGIN + gap + max(fh, rh) * s + gap
    front_y = MARGIN + gap
    placed = {"right": (right_x, front_y + (max(fh, rh) - rh) * s), "front": (front_x, front_y + (max(fh, rh) - fh) * s),
              "top": (front_x, top_y), "iso": (SHEET[0] - MARGIN - gap / 2 - iw * s, MARGIN + gap)}
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{_fmt(SHEET[0])}mm" height="{_fmt(SHEET[1])}mm" '
             f'viewBox="0 0 {_fmt(SHEET[0])} {_fmt(SHEET[1])}" font-family="sans-serif">',
             f'<rect x="{MARGIN}" y="{MARGIN}" width="{SHEET[0] - 2 * MARGIN}" height="{SHEET[1] - 2 * MARGIN}" fill="none" stroke="#000" stroke-width="0.7"/>']
    for name in ("front", "top", "right", "iso"):
        svg, bounds = views[name]
        x, y = placed[name]
        tx, ty = x - bounds[0] * s, y - bounds[1] * s
        parts.append(f'<g id="view-{name}" transform="translate({_fmt(tx)},{_fmt(ty)}) scale({_fmt(s)})">{_thin(svg, s)}</g>')
        w, h = _size(bounds)
        parts.append(f'<text x="{_fmt(x)}" y="{_fmt(y + h * s + 6)}" font-size="3.5">{name.capitalize()} view</text>')
    bb = facts["bbox"]
    length, width, height = bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]
    fx, fy = placed["front"]
    parts += _dimension(fx, fy - 6, fx + fw * s, fy - 6, length, horizontal=True)
    parts += _dimension(fx + fw * s + 6, fy, fx + fw * s + 6, fy + fh * s, height, horizontal=False)
    tx, ty = placed["top"]
    parts += _dimension(tx + tw * s + 6, ty, tx + tw * s + 6, ty + th * s, width, horizontal=False)
    bx, by = SHEET[0] - MARGIN - TITLE[0], SHEET[1] - MARGIN - TITLE[1]
    parts.append(f'<rect x="{_fmt(bx)}" y="{_fmt(by)}" width="{TITLE[0]}" height="{TITLE[1]}" fill="none" stroke="#000" stroke-width="0.5"/>')
    rows = [(facts["name"], 6), (f"Template {facts['template']}" if facts.get("template") else "Model", 3.5),
            (f"Scale {num}:{den}    Units mm    First angle projection    Sheet A3", 3.5),
            (f"Overall {_fmt(length)} x {_fmt(width)} x {_fmt(height)} mm", 3.5),
            (f"Run {facts['run']}    {datetime.date.today().isoformat()}", 3.5),
            (f"FreeCAD {facts['freecad']}    {facts['tool']}", 3.5)]
    line_y = by + 8
    for text, size in rows:
        parts.append(f'<text x="{_fmt(bx + 4)}" y="{_fmt(line_y)}" font-size="{size}">{escape(text)}</text>')
        line_y += size + 3
    parts.append("</svg>")
    return "\n".join(parts) + "\n", f"{num}:{den}"


def _thin(svg, scale):
    """TechDraw draws 0.7 wide at scale 1; keep 0.35 mm on paper whatever the scale."""
    return svg.replace('stroke-width="0.7"', f'stroke-width="{_fmt(0.35 / scale)}"')


def _dimension(x1, y1, x2, y2, value, horizontal):
    label = _fmt(value)
    out = [f'<line x1="{_fmt(x1)}" y1="{_fmt(y1)}" x2="{_fmt(x2)}" y2="{_fmt(y2)}" stroke="#000" stroke-width="0.25" '
           f'marker-start="none"/>']
    tick = 1.5
    for x, y in ((x1, y1), (x2, y2)):
        if horizontal:
            out.append(f'<line x1="{_fmt(x)}" y1="{_fmt(y - tick)}" x2="{_fmt(x)}" y2="{_fmt(y + tick)}" stroke="#000" stroke-width="0.25"/>')
        else:
            out.append(f'<line x1="{_fmt(x - tick)}" y1="{_fmt(y)}" x2="{_fmt(x + tick)}" y2="{_fmt(y)}" stroke="#000" stroke-width="0.25"/>')
    if horizontal:
        out.append(f'<text x="{_fmt((x1 + x2) / 2)}" y="{_fmt(y1 - 1.5)}" font-size="3.5" text-anchor="middle">{label}</text>')
    else:
        cx, cy = x1 + 2, (y1 + y2) / 2
        out.append(f'<text x="{_fmt(cx)}" y="{_fmt(cy)}" font-size="3.5" transform="rotate(-90 {_fmt(cx)} {_fmt(cy)})" text-anchor="middle" dy="3">{label}</text>')
    return out


def view_file(svg, bounds):
    """One view on its own, 1 user unit = 1 mm."""
    w, h = _size(bounds)
    pad = 5
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{_fmt(w + 2 * pad)}mm" height="{_fmt(h + 2 * pad)}mm" '
            f'viewBox="{_fmt(bounds[0] - pad)} {_fmt(bounds[1] - pad)} {_fmt(w + 2 * pad)} {_fmt(h + 2 * pad)}">\n'
            f'<rect x="{_fmt(bounds[0] - pad)}" y="{_fmt(bounds[1] - pad)}" width="{_fmt(w + 2 * pad)}" height="{_fmt(h + 2 * pad)}" fill="#fff"/>\n'
            f'{_thin(svg, 1.0)}</svg>\n')


def write(doc, sources, folder, facts):
    """drawing.svg and views/<name>.svg in `folder`; returns (files, scale)."""
    views = project(doc, sources)
    text, scale = sheet(views, facts)
    os.makedirs(os.path.join(folder, "views"), exist_ok=True)
    files = []
    with open(os.path.join(folder, "drawing.svg"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)
    files.append(("drawing.svg", "drawing-svg"))
    for name, (svg, bounds) in views.items():
        with open(os.path.join(folder, "views", f"{name}.svg"), "w", encoding="utf-8", newline="\n") as handle:
            handle.write(view_file(svg, bounds))
        files.append((f"views/{name}.svg", "view-svg"))
    return files, scale

