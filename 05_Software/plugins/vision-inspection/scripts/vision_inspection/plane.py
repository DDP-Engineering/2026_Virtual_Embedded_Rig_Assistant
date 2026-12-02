"""From image pixels to the fixture plane (spec REQ-DATA-945323e2 section 2).

Pixels are those of the image as captured. With a calibration a pixel is first undistorted (the camera matrix kept),
then the plane homography maps it to millimetres. The reference region is where that mapping was established: the
convex hull of the reference points, grown; an object outside it is not measured.
"""

from __future__ import annotations

import cv2
import numpy as np


class Space:
    """Measurement space: millimetres on a plane, or the image's own pixels (`units: px`)."""

    def __init__(self, matrix: np.ndarray | None, distortion: np.ndarray | None, homography: np.ndarray | None,
                 region: np.ndarray | None, source: dict[str, object]) -> None:
        self.matrix = matrix
        self.distortion = distortion
        self.homography = homography
        self.region = region
        self.source = source
        self.unit = "mm" if homography is not None else "px"

    def undistort(self, points: np.ndarray) -> np.ndarray:
        points = np.asarray(points, np.float64).reshape(-1, 1, 2)
        if self.matrix is None:
            return points.reshape(-1, 2)
        return cv2.undistortPoints(points, self.matrix, self.distortion, P=self.matrix).reshape(-1, 2)

    def map(self, points: np.ndarray) -> np.ndarray:
        """Image pixels (N x 2) -> plane mm, or the pixels themselves without a plane."""
        points = np.asarray(points, np.float64).reshape(-1, 2)
        if self.homography is None:
            return points
        return cv2.perspectiveTransform(self.undistort(points).reshape(-1, 1, 2), self.homography).reshape(-1, 2)

    def area_scale(self, point: tuple[float, float]) -> float:
        """mm2 per image pixel at `point`: the determinant of the mapping's Jacobian (1 in pixel units)."""
        if self.homography is None:
            return 1.0
        x, y = point
        a, b, c = self.map(np.array([[x, y], [x + 1.0, y], [x, y + 1.0]]))
        return float(abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])))

    def inside(self, points_mm: np.ndarray) -> bool:
        if self.region is None:
            return True
        contour = self.region.reshape(-1, 1, 2).astype(np.float32)
        return all(cv2.pointPolygonTest(contour, (float(x), float(y)), False) >= 0 for x, y in points_mm)


def oriented(corners: np.ndarray, image: np.ndarray, cols: int, rows: int) -> np.ndarray:
    """Chessboard corners in a fixed order: x along the `cols` corners, y along the `rows` corners, right-handed as
    seen in the image, origin at the inner corner diagonally next to a black corner square. OpenCV may return the
    same board starting at another corner; the frame of a recipe must not depend on that."""
    grid = corners.reshape(rows, cols, 2).astype(np.float64)
    x_axis, y_axis = grid[0, 1] - grid[0, 0], grid[1, 0] - grid[0, 0]
    if x_axis[0] * y_axis[1] - x_axis[1] * y_axis[0] < 0:  # mirrored order: reverse the rows
        grid = grid[::-1]
    grey = image if image.ndim == 2 else cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    if _outer_level(grid, grey) > _outer_level(grid[::-1, ::-1], grey):  # the origin's outer square is the lighter
        grid = grid[::-1, ::-1]
    return grid.reshape(-1, 2)


def _outer_level(grid: np.ndarray, grey: np.ndarray) -> float:
    """Grey level at the centre of the square diagonally outside the first corner."""
    point = grid[0, 0] - (grid[0, 1] - grid[0, 0]) / 2 - (grid[1, 0] - grid[0, 0]) / 2
    x = int(round(min(max(point[0], 0), grey.shape[1] - 1)))
    y = int(round(min(max(point[1], 0), grey.shape[0] - 1)))
    return float(grey[y, x])


def homography(image_points: np.ndarray, plane_points: np.ndarray, space: Space) -> np.ndarray:
    undistorted = space.undistort(image_points)
    matrix, _ = cv2.findHomography(undistorted.astype(np.float64), plane_points.astype(np.float64), 0)
    if matrix is None:
        raise ValueError("no homography")
    return matrix


def grown_hull(points: np.ndarray, factor: float) -> np.ndarray:
    hull = cv2.convexHull(points.astype(np.float32)).reshape(-1, 2).astype(np.float64)
    centre = hull.mean(axis=0)
    return centre + (hull - centre) * factor
