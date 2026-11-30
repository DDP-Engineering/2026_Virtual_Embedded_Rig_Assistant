"""Render chessboard views through a known camera model: the ground truth of the vision-camera calibration tests.

Each view places a printed chessboard (white paper margin around it) at a deterministic pose and renders it through
the pinhole matrix K and the distortion coefficients given, by inverse mapping: every output pixel (2x supersampled)
is undistorted to a camera ray, intersected with the board plane through the pose's homography and looked up in a
high-resolution texture; the result is reduced with area averaging and given mild noise. The true intrinsics,
distortion and each view's projected inner corners go to truth.json.

Usage: python render-chessboard-views.py --out <dir> [--size 960x540] [--board 9x6] [--square 20] [--views 15]
       [--seed 1] [--fx 700] [--distortion k1,k2,p1,p2,k3] [--cluster] [--blank <n>] [--prefix view]
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np

PX_PER_MM = 8.0
BACKGROUND = 90


def texture(cols: int, rows: int, size: float) -> np.ndarray:
    """Paper from (-2s, -2s) to ((C+1)s, (R+1)s) in board millimetres; squares from (-s, -s) to (Cs, Rs)."""
    width = round((cols + 3) * size * PX_PER_MM)
    height = round((rows + 3) * size * PX_PER_MM)
    paper = np.full((height, width), 245, np.uint8)
    step = size * PX_PER_MM
    for row in range(rows + 1):
        for col in range(cols + 1):
            if (row + col) % 2 == 0:
                x0, y0 = (col + 1) * step, (row + 1) * step
                paper[round(y0):round(y0 + step), round(x0):round(x0 + step)] = 15
    return paper


def rotation(rx: float, ry: float, rz: float) -> np.ndarray:
    vector = np.array([math.radians(rx), math.radians(ry), math.radians(rz)])
    rot_x = cv2.Rodrigues(np.array([vector[0], 0, 0]))[0]
    rot_y = cv2.Rodrigues(np.array([0, vector[1], 0]))[0]
    rot_z = cv2.Rodrigues(np.array([0, 0, vector[2]]))[0]
    return rot_z @ rot_y @ rot_x


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--size", default="960x540")
    parser.add_argument("--board", default="9x6")
    parser.add_argument("--square", type=float, default=20.0)
    parser.add_argument("--views", type=int, default=15)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--fx", type=float, default=700.0)
    parser.add_argument("--distortion", default="-0.28,0.09,0.0008,-0.0006,0")
    parser.add_argument("--cluster", action="store_true")
    parser.add_argument("--blank", type=int, default=0)
    parser.add_argument("--prefix", default="view")
    args = parser.parse_args()
    width, height = (int(part) for part in args.size.split("x"))
    cols, rows = (int(part) for part in args.board.split("x"))
    size = args.square
    distortion = np.array([float(part) for part in args.distortion.split(",")], np.float64)
    matrix = np.array([[args.fx, 0, width / 2 - 0.5 + 3.2], [0, args.fx * 1.002, height / 2 - 0.5 - 2.4], [0, 0, 1]])
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(args.seed)
    paper = texture(cols, rows, size)

    # The undistorted ray of every supersampled pixel is the same for all views: computed once.
    scale = 2
    big = matrix.copy()
    big[0, 0] *= scale
    big[1, 1] *= scale
    big[0, 2] = matrix[0, 2] * scale + (scale - 1) / 2
    big[1, 2] = matrix[1, 2] * scale + (scale - 1) / 2
    us, vs = np.meshgrid(np.arange(width * scale, dtype=np.float64), np.arange(height * scale, dtype=np.float64))
    pixels = np.stack([us.ravel(), vs.ravel()], axis=1).reshape(-1, 1, 2)
    criteria = (cv2.TERM_CRITERIA_COUNT + cv2.TERM_CRITERIA_EPS, 60, 1e-12)
    rays = cv2.undistortPoints(pixels, big, distortion, None, None, criteria=criteria).reshape(-1, 2)
    homogeneous = np.concatenate([rays, np.ones((rays.shape[0], 1))], axis=1)

    inner = np.zeros((cols * rows, 3), np.float64)
    inner[:, :2] = np.mgrid[0:cols, 0:rows].T.reshape(-1, 2) * size
    paper_corners = np.array([[-2 * size, -2 * size, 0], [(cols + 1) * size, -2 * size, 0],
                              [(cols + 1) * size, (rows + 1) * size, 0], [-2 * size, (rows + 1) * size, 0]])
    centre = np.array([(cols - 1) * size / 2, (rows - 1) * size / 2, 0])
    views = []
    index = 0
    attempts = 0
    while len(views) < args.views:
        attempts += 1
        if attempts > args.views * 200:
            raise SystemExit("could not place the views")
        if args.cluster:
            u = rng.uniform(0.12, 0.3) * width
            v = rng.uniform(0.15, 0.3) * height
            depth = rng.uniform(1300, 1500)
            angles = rng.uniform(-15, 15, 3)
        else:
            u = (0.2 + 0.6 * ((index * 0.618034) % 1.0)) * width + rng.uniform(-30, 30)
            v = (0.25 + 0.5 * ((index * 0.381966 + 0.2) % 1.0)) * height + rng.uniform(-20, 20)
            depth = rng.uniform(430, 620)
            angles = np.array([rng.uniform(-32, 32), rng.uniform(-32, 32), rng.uniform(-12, 12)])
        rot = rotation(*angles)
        ray = np.linalg.solve(matrix, np.array([u, v, 1.0]))
        translation = ray * depth - rot @ centre
        rvec = cv2.Rodrigues(rot)[0]
        projected = cv2.projectPoints(inner, rvec, translation, matrix, distortion)[0].reshape(-1, 2)
        outline = cv2.projectPoints(paper_corners, rvec, translation, matrix, distortion)[0].reshape(-1, 2)
        margin = 6
        if not (np.all(projected[:, 0] > margin) and np.all(projected[:, 0] < width - margin)
                and np.all(projected[:, 1] > margin) and np.all(projected[:, 1] < height - margin)):
            continue
        if not args.cluster and not (np.all(outline[:, 0] > -40) and np.all(outline[:, 0] < width + 40)):
            continue
        index += 1
        # Board millimetres of each pixel's ray: invert the plane homography [r1 r2 t] in normalized coordinates.
        plane = np.column_stack([rot[:, 0], rot[:, 1], translation])
        board = homogeneous @ np.linalg.inv(plane).T
        w = board[:, 2]
        with np.errstate(divide="ignore", invalid="ignore"):
            bx = np.where(w > 0, board[:, 0] / w, -1e6)
            by = np.where(w > 0, board[:, 1] / w, -1e6)
        map_x = ((bx + 2 * size) * PX_PER_MM - 0.5).reshape(height * scale, width * scale).astype(np.float32)
        map_y = ((by + 2 * size) * PX_PER_MM - 0.5).reshape(height * scale, width * scale).astype(np.float32)
        rendered = cv2.remap(paper, map_x, map_y, cv2.INTER_LINEAR,
                             borderMode=cv2.BORDER_CONSTANT, borderValue=BACKGROUND)
        image = cv2.resize(rendered, (width, height), interpolation=cv2.INTER_AREA).astype(np.float64)
        image += rng.normal(0, 1.5, image.shape)
        image = np.clip(np.round(image), 0, 255).astype(np.uint8)
        name = f"{args.prefix}-{len(views) + 1:03d}.png"
        cv2.imwrite(str(out / name), cv2.cvtColor(image, cv2.COLOR_GRAY2BGR))
        views.append({"file": name, "rvec": rvec.ravel().tolist(), "tvec": translation.tolist(),
                      "corners": projected.round(4).tolist()})
    for number in range(args.blank):
        image = np.full((height, width), BACKGROUND, np.float64) + rng.normal(0, 1.5, (height, width))
        cv2.rectangle(image, (width // 4, height // 4), (width // 2, height // 2), 200, -1)
        cv2.imwrite(str(out / f"blank-{number + 1:03d}.png"), np.clip(image, 0, 255).astype(np.uint8))
    truth = {"image": [width, height], "board": [cols, rows], "squareMm": size, "cameraMatrix": matrix.tolist(),
             "distortion": distortion.tolist(), "views": views}
    (out / "truth.json").write_text(json.dumps(truth, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
