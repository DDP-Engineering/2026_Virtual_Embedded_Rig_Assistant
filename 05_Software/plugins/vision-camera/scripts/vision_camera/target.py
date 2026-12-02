"""An exact-scale chessboard target as SVG (spec REQ-DATA-2be517ef section 3).

The SVG gives its width and height in millimetres and draws in a millimetre user space, so a viewer printing at
100 % scale reproduces the squares exactly; the printed square should still be measured with a caliper and that
value given to calibrate. C x R are inner corners (OpenCV's pattern size): the board has (C+1) x (R+1) squares.
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path
from typing import Any

from . import report
from .errors import Refused
from .result import Result

PAGES = {"a4": (210.0, 297.0), "a3": (297.0, 420.0), "letter": (215.9, 279.4)}
BOARD = re.compile(r"(\d{1,2})x(\d{1,2})")


def chessboard(text: str | None, option: str = "--chessboard") -> tuple[int, int]:
    """Inner corners C x R: 3-30 each, one even and one odd."""
    if text is None:
        raise Refused("target-undefined", f"{option} is required: the inner corners CxR of the chessboard (9x6 for "
                                          "a board of 10 x 7 squares).")
    found = BOARD.fullmatch(text)
    if not found:
        raise Refused("request", f"{option} {text[:20]!r} is not CxR, such as 9x6.")
    cols, rows = int(found.group(1)), int(found.group(2))
    if not (3 <= cols <= 30 and 3 <= rows <= 30):
        raise Refused("request", f"{option} counts inner corners from 3 to 30 each.")
    if cols % 2 == rows % 2:
        raise Refused("request", f"{option} {cols}x{rows}: use one even and one odd count, so the board's orientation "
                                 "is unambiguous (9x6, 7x4 ...).")
    return cols, rows


def square(value: float | None) -> float:
    if value is None:
        raise Refused("target-undefined", "--square-mm is required: the measured side of one square in millimetres.")
    if not (0.5 <= value <= 500):
        raise Refused("request", "--square-mm must be from 0.5 to 500.")
    return value


def svg(cols: int, rows: int, size: float, width: float, height: float, x0: float, y0: float, caption: str | None) -> str:
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width:g}mm" height="{height:g}mm" '
             f'viewBox="0 0 {width:g} {height:g}">',
             f'<rect x="0" y="0" width="{width:g}" height="{height:g}" fill="#ffffff"/>', '<g fill="#000000">']
    for row in range(rows + 1):
        for col in range(cols + 1):
            if (row + col) % 2 == 0:
                parts.append(f'<rect x="{x0 + col * size:g}" y="{y0 + row * size:g}" width="{size:g}" '
                             f'height="{size:g}"/>')
    parts.append("</g>")
    if caption:
        parts.append(f'<text x="{x0:g}" y="{y0 + (rows + 1) * size + 5:g}" font-family="sans-serif" font-size="3" '
                     f'fill="#000000">{caption}</text>')
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def target(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    cols, rows = chessboard(args.chessboard)
    size = square(args.square_mm)
    margin = args.margin_mm
    if not (0 <= margin <= 100):
        raise Refused("request", "--margin-mm must be from 0 to 100.")
    board = ((cols + 1) * size, (rows + 1) * size)
    need = (board[0] + 2 * margin, board[1] + 2 * margin)
    page: dict[str, Any]
    if args.page == "fit":
        page = {"name": "fit", "widthMm": need[0], "heightMm": need[1], "orientation": "none"}
    else:
        short, long = PAGES[args.page]
        for orientation, (width, height) in (("portrait", (short, long)), ("landscape", (long, short))):
            if need[0] <= width + 1e-9 and need[1] <= height + 1e-9:
                page = {"name": args.page, "widthMm": width, "heightMm": height, "orientation": orientation}
                break
        else:
            raise Refused("request", f"A {cols + 1} x {rows + 1} board of {size:g} mm squares with {margin:g} mm margins "
                                     f"needs {need[0]:g} x {need[1]:g} mm and does not fit {args.page.upper()}; use "
                                     "smaller squares, another page or --page fit.")
    x0 = (page["widthMm"] - board[0]) / 2
    y0 = (page["heightMm"] - board[1]) / 2
    caption = (f"{cols}x{rows} inner corners, {size:g} mm squares - print at 100 % (no fit to page), then measure a "
               "square" if (page["heightMm"] - board[1]) / 2 >= 7 else None)
    result = Result("target", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    document = {"format": 1, "kind": "camera-target", "type": "chessboard", "inner": [cols, rows],
                "squares": [cols + 1, rows + 1], "squareMm": size, "boardMm": list(board), "page": page,
                "originMm": [x0, y0]}
    result.write("target.svg", svg(cols, rows, size, page["widthMm"], page["heightMm"], x0, y0, caption))
    result.write_json("target.json", document)
    result["target"] = document
    return result.finish(report.target)
