"""Render an inspection bench through a known camera: the ground truth of the vision-inspection tests.

A fixed camera (known K and distortion) looks at a tilted fixture plane. The plane's millimetre frame is that of a
9x6 chessboard of 20 mm squares lying on it (origin at its first inner corner): `reference.png` shows that board.
The parts are a bright 140 x 80 mm plate at (10..150, 10..90) mm with four 8 mm holes at (30,30), (130,30), (30,70)
and (130,70), and a small tab at (188..208, 40..60) with a 6 mm hole - outside the board's reference region.
Every image is rendered by inverse mapping (2x supersampled), so its truth is exact. The script writes:

  reference.png, calibration.json (the true model, as vision-camera writes it), recipe.json, dataset.json,
  truth.json (per image: plate shift and angle, hole centres and diameters in mm), images/*.png, extra/*.png
  (blurred, dark, occluded, resized and tab images that are not in the dataset).

Usage: python render-inspection-parts.py --out <dir>
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np

WIDTH, HEIGHT = 1280, 960
K = np.array([[1000.0, 0, WIDTH / 2 - 0.5 + 3.0], [0, 1002.0, HEIGHT / 2 - 0.5 - 2.0], [0, 0, 1]])
DIST = np.array([-0.20, 0.06, 0.0005, -0.0004, 0.0])
PX_PER_MM = 10.0
ORIGIN = (-30.0, -30.0)  # texture origin in plane mm
TEXTURE_MM = (250.0, 160.0)
HOLES = [(30.0, 30.0), (130.0, 30.0), (30.0, 70.0), (130.0, 70.0)]
PLATE = (10.0, 10.0, 150.0, 90.0)
CENTRE = (80.0, 50.0)
BACKGROUND, PLATE_LEVEL = 60, 215


def pose() -> tuple[np.ndarray, np.ndarray]:
    rx, ry, rz = math.radians(18), math.radians(-10), math.radians(3)
    rot = (cv2.Rodrigues(np.array([0, 0, rz]))[0] @ cv2.Rodrigues(np.array([0, ry, 0]))[0]
           @ cv2.Rodrigues(np.array([rx, 0, 0]))[0])
    ray = np.linalg.solve(K, np.array([WIDTH / 2, HEIGHT / 2, 1.0]))
    translation = ray * 380.0 - rot @ np.array([90.0, 50.0, 0.0])
    return rot, translation


ROT, TRANS = pose()


def canvas(level: int) -> np.ndarray:
    return np.full((round(TEXTURE_MM[1] * PX_PER_MM), round(TEXTURE_MM[0] * PX_PER_MM)), level, np.uint8)


def to_texture(points_mm: object) -> np.ndarray:
    """Plane mm -> texture pixels, fixed point with 4 fractional bits for antialiased drawing."""
    pixels = (np.asarray(points_mm, float) - np.array(ORIGIN)) * PX_PER_MM
    return np.round(pixels * 16).astype(np.int32)


def disk(texture: np.ndarray, centre: tuple[float, float], diameter: float) -> None:
    """A dark disk with exact edge coverage (8 x 8 samples per texel): cv2.circle's antialiased edge would add about
    half a texel to the radius, a bias the measurement tests would then report."""
    cx, cy = (centre[0] - ORIGIN[0]) * PX_PER_MM, (centre[1] - ORIGIN[1]) * PX_PER_MM
    radius = diameter / 2 * PX_PER_MM
    x0, x1 = int(math.floor(cx - radius)) - 1, int(math.ceil(cx + radius)) + 2
    y0, y1 = int(math.floor(cy - radius)) - 1, int(math.ceil(cy + radius)) + 2
    offsets = (np.arange(8) + 0.5) / 8
    xs = (np.arange(x0, x1)[:, None] + offsets[None, :]).ravel()
    ys = (np.arange(y0, y1)[:, None] + offsets[None, :]).ravel()
    inside = ((xs[None, :] - cx) ** 2 + (ys[:, None] - cy) ** 2) <= radius ** 2
    coverage = inside.reshape(y1 - y0, 8, x1 - x0, 8).mean(axis=(1, 3))
    patch = texture[y0:y1, x0:x1].astype(np.float64)
    texture[y0:y1, x0:x1] = np.round(patch * (1 - coverage) + BACKGROUND * coverage).astype(np.uint8)


def place(point: tuple[float, float], angle: float, shift: tuple[float, float]) -> tuple[float, float]:
    """A plate point after rotating the plate by `angle` degrees about its centre and shifting it."""
    a = math.radians(angle)
    x, y = point[0] - CENTRE[0], point[1] - CENTRE[1]
    return (CENTRE[0] + x * math.cos(a) - y * math.sin(a) + shift[0],
            CENTRE[1] + x * math.sin(a) + y * math.cos(a) + shift[1])


def draw_plate(texture: np.ndarray, angle: float, shift: tuple[float, float], diameters: list[float | None]) -> list:
    corners = [place(p, angle, shift) for p in ((PLATE[0], PLATE[1]), (PLATE[2], PLATE[1]), (PLATE[2], PLATE[3]),
                                                (PLATE[0], PLATE[3]))]
    cv2.fillPoly(texture, [to_texture(corners)], PLATE_LEVEL, cv2.LINE_AA, 4)
    holes = []
    for centre, diameter in zip(HOLES, diameters):
        moved = place(centre, angle, shift)
        if diameter is not None:
            disk(texture, moved, diameter)
        holes.append({"centre": [round(moved[0], 4), round(moved[1], 4)], "diameter": diameter})
    return holes


def draw_tab(texture: np.ndarray) -> None:
    cv2.fillPoly(texture, [to_texture([(188, 40), (208, 40), (208, 60), (188, 60)])], PLATE_LEVEL, cv2.LINE_AA, 4)
    disk(texture, (198.0, 50.0), 6.0)


def chessboard_texture() -> np.ndarray:
    texture = canvas(BACKGROUND)
    cv2.rectangle(texture, tuple(to_texture([(-28, -28)])[0] // 16), tuple(to_texture([(188, 128)])[0] // 16), 240, -1)
    for row in range(7):
        for col in range(10):
            if (row + col) % 2 == 0:
                x0, y0 = -20 + col * 20, -20 + row * 20
                cv2.fillPoly(texture, [to_texture([(x0, y0), (x0 + 20, y0), (x0 + 20, y0 + 20), (x0, y0 + 20)])], 15,
                             cv2.LINE_AA, 4)
    return texture


class Camera:
    """Inverse mapping of the plane texture into the distorted camera image (2x supersampled)."""

    def __init__(self) -> None:
        big = K.copy()
        big[0, 0] *= 2
        big[1, 1] *= 2
        big[0, 2] = K[0, 2] * 2 + 0.5
        big[1, 2] = K[1, 2] * 2 + 0.5
        us, vs = np.meshgrid(np.arange(WIDTH * 2, dtype=np.float64), np.arange(HEIGHT * 2, dtype=np.float64))
        pixels = np.stack([us.ravel(), vs.ravel()], axis=1).reshape(-1, 1, 2)
        criteria = (cv2.TERM_CRITERIA_COUNT + cv2.TERM_CRITERIA_EPS, 60, 1e-12)
        rays = cv2.undistortPoints(pixels, big, DIST, None, None, criteria=criteria).reshape(-1, 2)
        board = np.concatenate([rays, np.ones((rays.shape[0], 1))], axis=1) @ np.linalg.inv(
            np.column_stack([ROT[:, 0], ROT[:, 1], TRANS])).T
        mm = board[:, :2] / board[:, 2:3]
        self.map_x = ((mm[:, 0] - ORIGIN[0]) * PX_PER_MM - 0.5).reshape(HEIGHT * 2, WIDTH * 2).astype(np.float32)
        self.map_y = ((mm[:, 1] - ORIGIN[1]) * PX_PER_MM - 0.5).reshape(HEIGHT * 2, WIDTH * 2).astype(np.float32)

    def render(self, texture: np.ndarray, rng: np.random.Generator, noise: float = 1.2) -> np.ndarray:
        image = cv2.remap(texture, self.map_x, self.map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT,
                          borderValue=BACKGROUND)
        image = cv2.resize(image, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA).astype(np.float64)
        image += rng.normal(0, noise, image.shape)
        return cv2.cvtColor(np.clip(np.round(image), 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)


def project(points_mm: list[tuple[float, float]]) -> np.ndarray:
    objects = np.array([[x, y, 0.0] for x, y in points_mm])
    return cv2.projectPoints(objects, cv2.Rodrigues(ROT)[0], TRANS, K, DIST)[0].reshape(-1, 2)


def roi(x0: float, y0: float, x1: float, y1: float, margin: int = 3) -> list[int]:
    """The pixel rectangle that holds a plane rectangle in the distorted image (edges sampled for curvature)."""
    samples = [(x0 + (x1 - x0) * t, y) for t in np.linspace(0, 1, 21) for y in (y0, y1)]
    samples += [(x, y0 + (y1 - y0) * t) for t in np.linspace(0, 1, 21) for x in (x0, x1)]
    pixels = project(samples)
    left, top = np.floor(pixels.min(axis=0)) - margin
    right, bottom = np.ceil(pixels.max(axis=0)) + margin
    return [int(left), int(top), int(right - left), int(bottom - top)]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    out = Path(parser.parse_args().out)
    (out / "images").mkdir(parents=True, exist_ok=True)
    (out / "extra").mkdir(exist_ok=True)
    rng = np.random.default_rng(42)
    camera = Camera()
    cv2.imwrite(str(out / "reference.png"), camera.render(chessboard_texture(), rng))
    truth: dict[str, dict] = {}
    entries = []

    def plate_image(name: str, angle: float = 0.0, shift: tuple[float, float] = (0.0, 0.0),
                    diameters: list[float | None] | None = None, tab: bool = False, empty: bool = False) -> np.ndarray:
        texture = canvas(BACKGROUND)
        holes = [] if empty else draw_plate(texture, angle, shift, diameters or [8.0] * 4)
        if tab:
            draw_tab(texture)
        truth[name] = {"angle": angle, "shift": list(shift), "holes": holes, "empty": empty}
        return camera.render(texture, rng)

    goods = []
    for index in range(10):
        name = f"good-{index + 1:02d}"
        shift = (float(rng.uniform(-1.5, 1.5)), float(rng.uniform(-1.5, 1.5)))
        image = plate_image(name, float(rng.uniform(-0.4, 0.4)), shift)
        cv2.imwrite(str(out / "images" / f"{name}.png"), image)
        goods.append(image)
        entries.append({"file": f"images/{name}.png", "label": "good", "split": "tune" if index % 2 == 0 else "test"})
    defects = {
        "missing-hole": {"diameters": [8.0, 8.0, None, 8.0]},
        "small-hole": {"diameters": [8.0, 7.0, 8.0, 8.0]},
        "rotated": {"angle": 6.0},
        "empty": {"empty": True},
    }
    for defect, fields in defects.items():
        for index, split in enumerate(("tune", "test")):
            name = f"{defect}-{index + 1}"
            cv2.imwrite(str(out / "images" / f"{name}.png"), plate_image(name, **fields))
            entries.append({"file": f"images/{name}.png", "label": "defect", "defect": defect, "split": split})

    # Images outside the dataset: unfit or out-of-scope views.
    cv2.imwrite(str(out / "extra" / "blurred.png"), cv2.GaussianBlur(goods[0], (0, 0), 3))
    cv2.imwrite(str(out / "extra" / "dark.png"), (goods[0].astype(np.float64) * 0.12).astype(np.uint8))
    occluded = plate_image("occluded")
    patch = project([(19, 19), (41, 19), (41, 41), (19, 41)]).astype(np.int32)
    cv2.fillPoly(occluded, [patch], (20, 20, 20))
    cv2.imwrite(str(out / "extra" / "occluded.png"), occluded)
    cv2.imwrite(str(out / "extra" / "resized.png"), cv2.resize(goods[0], (WIDTH // 2, HEIGHT // 2)))
    cv2.imwrite(str(out / "extra" / "tab.png"), plate_image("tab", tab=True))

    sharp = min(float(cv2.Laplacian(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var()) for image in goods)
    calibration = {
        "format": 1, "kind": "camera-calibration", "runId": "TRUTH", "camera": None,
        "image": {"width": WIDTH, "height": HEIGHT}, "settings": None,
        "target": {"type": "chessboard", "inner": [9, 6], "squareMm": 20.0}, "model": "standard",
        "cameraMatrix": K.tolist(), "distortion": DIST.tolist(), "rms": 0.0,
        "stdDeviations": {"fx": 0.0, "fy": 0.0, "cx": 0.0, "cy": 0.0}, "perView": [], "coverage": 1.0, "views": 0,
        "rejected": [], "tool": {"name": "render-inspection-parts"}, "usable": True,
    }
    (out / "calibration.json").write_text(json.dumps(calibration, indent=1), encoding="utf-8")
    hole_rois = {f"hole{i + 1}": roi(x - 9, y - 9, x + 9, y + 9) for i, (x, y) in enumerate(HOLES)}
    recipe = {
        "format": 1, "kind": "inspection-recipe", "name": "plate-a", "units": "mm",
        "image": {"width": WIDTH, "height": HEIGHT},
        "calibration": "calibration.json",
        "plane": {"chessboard": {"image": "reference.png", "inner": [9, 6], "squareMm": 20}},
        "quality": {"minMean": 30, "maxMean": 225, "maxClipped": 0.2, "minSharpness": round(sharp * 0.4, 1)},
        "rois": {"plate": roi(0, 0, 160, 100), "inner": roi(20, 20, 140, 80), **hole_rois},
        "criteria": [
            {"id": "plate-present", "roi": "plate", "measure": "area", "segment": {"polarity": "bright"},
             "min": 10000},
            {"id": "plate-angle", "roi": "plate", "measure": "angle", "segment": {"polarity": "bright"},
             "min": -2, "max": 2},
            {"id": "hole-count", "roi": "inner", "measure": "count", "segment": {"polarity": "dark"}, "equals": 4},
            *({"id": f"hole{i + 1}-d", "roi": f"hole{i + 1}", "measure": "diameter",
               "segment": {"polarity": "dark"}, "nominal": 8.0, "tolerance": 0.25} for i in range(4)),
            {"id": "hole1-pos", "roi": "hole1", "measure": "position", "segment": {"polarity": "dark"},
             "nominal": [30.0, 30.0], "tolerance": 2.5},
            {"id": "pitch", "roi": "hole1", "to": "hole2", "measure": "distance", "segment": {"polarity": "dark"},
             "nominal": 100.0, "tolerance": 0.3},
        ],
    }
    (out / "recipe.json").write_text(json.dumps(recipe, indent=1), encoding="utf-8")
    (out / "dataset.json").write_text(json.dumps({"format": 1, "kind": "inspection-dataset", "images": entries},
                                                 indent=1), encoding="utf-8")
    (out / "truth.json").write_text(json.dumps({"tabRoi": roi(192, 44, 204, 56), "images": truth}, indent=1),
                                    encoding="utf-8")


if __name__ == "__main__":
    main()
