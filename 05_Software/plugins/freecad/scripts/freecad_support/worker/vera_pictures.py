import math
import os
import struct
import time
import zlib

import MeshPart
import numpy as np
import Part

SIZE = (1024, 768)
SAMPLES = 2
MAX_TRIANGLES = 500_000
FINENESS = ((0.001, 0.2), (0.002, 0.5), (0.008, 0.8))
SECONDS_PER_FACE = 0.005
CAMERAS = {
    "iso": ((1, -1, 1), (1, 1, 0), "seen from the front right, above"),
    "iso-back": ((-1, 1, -1), (-1, -1, 0), "seen from the back left, below"),
    "top": ((0, 0, 1), (1, 0, 0), "seen from above, front at the bottom"),
}
COLOURS = ((196, 202, 212), (226, 186, 140), (158, 200, 164), (214, 164, 170), (166, 186, 226), (212, 206, 140))
EDGE = (20, 20, 20)
CHUNK = 2_000_000
EDGE_LIFT, MAX_LIFT = 0.5, 2.5


class PictureError(Exception):
    pass


def _mesh(shape, deflection, angle):
    """Points, triangles and edge lines of one shape; a line also says how far its mesh may lie from it."""
    size = max(shape.BoundBox.DiagonalLength, 1e-6)
    points, facets = MeshPart.meshFromShape(Shape=shape, LinearDeflection=size * deflection, AngularDeflection=angle, Relative=False).Topology
    lines = []
    for edge in shape.Edges:
        try:
            sag = 0 if isinstance(edge.Curve, Part.Line) else min(size * deflection, edge.Length / (2 * math.pi) * angle ** 2 / 8)
            lines.append((np.array([tuple(p) for p in edge.discretize(Angular=angle, Curvature=size * deflection, Minimum=2)], float), sag))
        except Exception:  # noqa: BLE001 - a degenerate edge (the tip of a cone) has no curve to draw
            continue
    return np.array([tuple(p) for p in points], float).reshape(-1, 3), np.array(facets, int).reshape(-1, 3), lines


def _meshes(shapes, clock):
    """Meshes every shape with one fineness: fine for a small model, coarser for a large one."""
    faces = sum(len(shape.Faces) for shape in shapes)
    clock.need(faces * SECONDS_PER_FACE)
    for deflection, angle in FINENESS[0 if faces < 1000 else 1:]:
        meshes, triangles = [], 0
        for shape in shapes:
            clock.need(0)
            meshes.append(_mesh(shape, deflection, angle))
            triangles += len(meshes[-1][1])
            if triangles > MAX_TRIANGLES:
                break
        else:
            return meshes
    raise PictureError(f"the model needs more than {MAX_TRIANGLES} triangles")


class _Clock:
    def __init__(self, seconds):
        self.end = time.monotonic() + seconds

    def need(self, seconds):
        """A mesh and a picture cannot be interrupted, so work that would not fit is not started."""
        if time.monotonic() + seconds > self.end:
            raise PictureError("there was not enough time to draw them")


def _axes(camera):
    view, right, _text = CAMERAS[camera]
    n, r = np.array(view, float), np.array(right, float)
    n, r = n / np.linalg.norm(n), r / np.linalg.norm(r)
    return np.stack([r, np.cross(n, r), n], 1)


def frame(meshes, camera):
    """Bounds of all meshes as the camera sees them; two pictures with one frame have one scale."""
    seen = np.concatenate([points for points, _facets, _lines in meshes]) @ _axes(camera)
    return seen.min(0), seen.max(0)


def render(parts, camera, bounds, path):
    """parts: [(mesh, colour)]. Draws shaded faces and visible edges on white, with a depth buffer."""
    width, height = SIZE[0] * SAMPLES, SIZE[1] * SAMPLES
    axes = _axes(camera)
    low, high = bounds
    scale = 0.9 * min(width / max(high[0] - low[0], 1e-9), height / max(high[1] - low[1], 1e-9))
    centre = (low + high) / 2

    def screen(points):
        seen = (points @ axes - centre) * scale
        return np.stack([width / 2 + seen[:, 0], height / 2 - seen[:, 1], seen[:, 2]], 1)

    depth = np.full(height * width, -np.inf)
    image = np.full((height * width, 3), 255, np.uint8)
    light = axes @ np.array([-0.35, 0.45, 1.0])
    light /= np.linalg.norm(light)
    for (points, facets, _lines), colour in parts:
        if not len(facets):
            continue
        corners = points[facets]
        normals = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
        normals /= np.maximum(np.linalg.norm(normals, axis=1), 1e-12)[:, None]
        shade = 0.42 + 0.58 * np.abs(normals @ light)
        shades = np.clip(shade[:, None] * np.array(colour, float), 0, 255).astype(np.uint8)
        _faces(screen(points)[facets], shades, depth, image, width, height)
    lines = [(screen(line), min(EDGE_LIFT + sag * scale, MAX_LIFT)) for (_points, _facets, lines), _colour in parts for line, sag in lines if len(line) > 1]
    if lines:
        lift = np.concatenate([np.full(len(line) - 1, room) for line, room in lines])
        _strokes(np.concatenate([line[:-1] for line, _ in lines]), np.concatenate([line[1:] for line, _ in lines]), lift, depth, image, width, height)
    _png(image.reshape(height, width, 3), path)


def _faces(corners, shades, depth, image, width, height):
    """Fills each triangle row by row: only the pixels whose centre it covers are computed."""
    first = np.clip(np.ceil(corners[:, :, 1].min(1) - 0.5), 0, height).astype(int)
    last = np.clip(np.ceil(corners[:, :, 1].max(1) - 0.5), 0, height).astype(int)
    rows = last - first
    for part in _chunks(rows):
        which = np.repeat(part, rows[part])
        row = first[which] + _count(rows[part])
        left, right = _span(corners[which], row + 0.5)
        begin = np.clip(np.ceil(left - 0.5), 0, width).astype(int)
        cells = np.maximum(np.clip(np.ceil(right - 0.5), 0, width).astype(int) - begin, 0)
        for run in _chunks(cells):
            line = np.repeat(run, cells[run])
            _paint(corners, shades, which[line], begin[line] + _count(cells[run]), row[line], depth, image, width)


def _chunks(sizes):
    """Splits indices so that the sizes of one part add up to about CHUNK."""
    used = np.flatnonzero(sizes > 0)
    groups = np.cumsum(sizes[used]) // CHUNK
    return np.split(used, np.flatnonzero(np.diff(groups)) + 1) if len(used) else []


def _count(sizes):
    """0..n-1 for each n in sizes, one after the other."""
    return np.arange(sizes.sum()) - np.repeat(np.cumsum(sizes) - sizes, sizes)


def _span(corners, y):
    left, right = np.full(len(y), np.inf), np.full(len(y), -np.inf)
    for start, end in ((0, 1), (1, 2), (2, 0)):
        p, q = corners[:, start], corners[:, end]
        crosses = (p[:, 1] <= y) != (q[:, 1] <= y)
        x = p[:, 0] + (y - p[:, 1]) * (q[:, 0] - p[:, 0]) / np.where(crosses, q[:, 1] - p[:, 1], 1.0)
        left[crosses] = np.minimum(left, x)[crosses]
        right[crosses] = np.maximum(right, x)[crosses]
    empty = left > right
    left[empty] = right[empty] = 0
    return left, right


def _paint(corners, shades, which, column, row, depth, image, width):
    a, b, c = corners[:, 0], corners[:, 1], corners[:, 2]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
    area = np.where(np.abs(area) < 1e-12, np.inf, area)
    along_x = ((b[:, 2] - a[:, 2]) * (c[:, 1] - a[:, 1]) - (c[:, 2] - a[:, 2]) * (b[:, 1] - a[:, 1])) / area
    along_y = ((c[:, 2] - a[:, 2]) * (b[:, 0] - a[:, 0]) - (b[:, 2] - a[:, 2]) * (c[:, 0] - a[:, 0])) / area
    z = a[which, 2] + along_x[which] * (column + 0.5 - a[which, 0]) + along_y[which] * (row + 0.5 - a[which, 1])
    z = np.clip(z, corners[:, :, 2].min(1)[which], corners[:, :, 2].max(1)[which])
    pixel = row * width + column
    np.maximum.at(depth, pixel, z)
    front = z == depth[pixel]
    image[pixel[front]] = shades[which[front]]


def _strokes(starts, ends, lift, depth, image, width, height):
    """Draws the parts of the edges that no surface hides. The neighbouring pixels stand for the surface's slope."""
    steps = np.maximum(np.abs((ends - starts)[:, :2]).max(1).astype(int) + 1, 2)
    which = np.repeat(np.arange(len(steps)), steps)
    along = _count(steps) / (steps[which] - 1)
    dots = starts[which] + (ends - starts)[which] * along[:, None]
    column, row = np.clip(dots[:, 0].astype(int), 1, width - 2), np.clip(dots[:, 1].astype(int), 1, height - 2)
    pixels = [(row + dy) * width + column + dx for dx in (-1, 0, 1) for dy in (-1, 0, 1)]
    farthest = np.min([depth[pixel] for pixel in pixels], 0)
    shown = dots[:, 2] >= farthest - lift[which]
    for pixel in pixels:
        image[pixel[shown]] = EDGE


def _png(image, path):
    rows = image.reshape(SIZE[1], SAMPLES, SIZE[0], SAMPLES, 3).astype(np.uint16).sum((1, 3))
    rows = (rows // SAMPLES ** 2).astype(np.uint8)
    raw = np.concatenate([np.zeros((SIZE[1], 1), np.uint8), rows.reshape(SIZE[1], -1)], 1).tobytes()

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    with open(path, "wb") as handle:
        handle.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", *SIZE, 8, 2, 0, 0, 0))
                     + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def write(results, out, pictures, seconds, before=None):
    """results and before: [(name, shape)]. Adds {path, shows} to pictures for each one written under out."""
    clock = _Clock(seconds)
    os.makedirs(os.path.join(out, "views"), exist_ok=True)
    after = list(zip(_meshes([shape for _name, shape in results], clock), (COLOURS[i % len(COLOURS)] for i in range(len(results)))))
    names = [name for name, _shape in results]
    earlier = []
    if before:
        colours = {name: colour for name, (_mesh, colour) in zip(names, after)}
        earlier = [(m, colours.get(name, COLOURS[0])) for (name, _shape), m in zip(before, _meshes([s for _n, s in before], clock))]

    def draw(parts, camera, bounds, stem, shows):
        clock.need(1 + sum(len(facets) for (_points, facets, _lines), _colour in parts) / 200_000)
        path = f"views/{stem}.png"
        render(parts, camera, bounds, os.path.join(out, "views", f"{stem}.png"))
        pictures.append({"path": path, "shows": f"{shows}, {CAMERAS[camera][2]}"})

    for camera in CAMERAS:
        bounds = frame([m for m, _colour in [*after, *earlier]], camera)
        draw(after, camera, bounds, camera, "the changed model" if before else "the model")
        if earlier:
            draw(earlier, camera, bounds, f"before-{camera}", "the source before the change, same scale")
    if 2 <= len(results) <= 6:
        for name, part in zip(names, after):
            draw([part], "iso", frame([part[0]], "iso"), f"object-{name}", f"only {name}")
