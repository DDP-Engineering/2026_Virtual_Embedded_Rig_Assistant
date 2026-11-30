"""Image sets: a capture run folder (hash-checked) or a plain folder of images (spec REQ-DATA-2be517ef section 3).

Images are decoded from bytes (cv2.imdecode), so non-ASCII Windows paths work; a set's images share one size.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from .errors import Refused
from .workspace import PathRefused, confined

EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff"}
MAX_IMAGES = 500
MAX_BYTES = 64 * 1024 * 1024
MAX_PIXELS = 40_000_000


@dataclass
class Item:
    name: str
    path: Path
    sha256: str


@dataclass
class ImageSet:
    source: str  # capture-run or folder
    folder: Path
    shown: str
    items: list[Item]
    capture: dict[str, Any] | None = None
    size: tuple[int, int] | None = None  # width, height
    unreadable: list[dict[str, str]] = field(default_factory=list)

    def describe(self) -> dict[str, Any]:
        document: dict[str, Any] = {"path": self.shown, "source": self.source, "count": len(self.items)}
        if self.capture is not None:
            document["captureRun"] = self.capture.get("runId")
            document["camera"] = self.capture.get("camera")
        return document


def _digest(path: Path) -> str:
    with open(path, "rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def load(cwd: Path, spelled: Path, raw: str, option: str = "--images") -> ImageSet:
    try:
        folder = confined(cwd, raw, option, spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    if not folder.is_dir():
        raise Refused("request", f"{option} '{raw[:120]}' is not a folder.")
    run = folder / "result.json"
    if run.is_file():
        return _capture_run(folder, raw, run, option)
    paths = [path for path in sorted(folder.iterdir(), key=lambda p: p.name)
             if path.suffix.lower() in EXTENSIONS and path.is_file()]
    if not paths:
        raise Refused("request", f"{option} '{raw[:120]}' holds no .png, .jpg, .bmp or .tif image.")
    if len(paths) > MAX_IMAGES:
        raise Refused("request", f"{option} holds {len(paths)} images; at most {MAX_IMAGES} are read.")
    stems: dict[str, str] = {}
    for path in paths:
        if path.stem.casefold() in stems:
            raise Refused("request", f"{path.name} and {stems[path.stem.casefold()]} share a name; the run's files are "
                                     "named after the image, so rename one.")
        stems[path.stem.casefold()] = path.name
        if path.stat().st_size > MAX_BYTES:
            raise Refused("request", f"{path.name} is larger than 64 MiB.")
    return ImageSet("folder", folder, raw, [Item(path.name, path, _digest(path)) for path in paths])


def _capture_run(folder: Path, raw: str, run: Path, option: str) -> ImageSet:
    try:
        document = json.loads(run.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as error:
        raise Refused("request", f"{option}: result.json of '{raw[:120]}' cannot be read.") from error
    if not (isinstance(document, dict) and document.get("format") == 1 and document.get("kind") == "camera-result"
            and document.get("operation") == "capture" and isinstance(document.get("frames"), list)):
        raise Refused("request", f"{option} '{raw[:120]}' holds a result.json that is not a vision-camera capture.")
    items = []
    if len(document["frames"]) > MAX_IMAGES:
        raise Refused("request", f"The capture lists more than {MAX_IMAGES} frames.")
    for frame in document["frames"]:
        if not isinstance(frame, dict):
            raise Refused("request", f"{option} '{raw[:120]}' holds a malformed frame entry.")
        name = str(frame.get("file", ""))
        path = (folder / name).resolve()
        if not name or folder.resolve() not in path.parents:
            raise Refused("request", f"The capture lists a frame outside its folder: {name[:80]!r}.")
        if not path.is_file():
            raise Refused("image-changed", f"The captured frame {name} is missing.")
        digest = _digest(path)
        if digest != frame.get("sha256"):
            raise Refused("image-changed", f"The captured frame {name} changed after the capture (SHA-256 differs).")
        items.append(Item(name, path, digest))
    if not items:
        raise Refused("request", f"The capture '{raw[:120]}' holds no frame.")
    return ImageSet("capture-run", folder, raw, items, capture=document)


def decode(item: Item) -> np.ndarray | None:
    data = np.fromfile(item.path, dtype=np.uint8)
    image = cv2.imdecode(data, cv2.IMREAD_UNCHANGED)
    if image is None:
        return None
    if image.ndim == 3 and image.shape[2] == 4:
        image = cv2.cvtColor(image, cv2.COLOR_BGRA2BGR)
    if image.dtype != np.uint8:
        image = cv2.convertScaleAbs(image, alpha=255.0 / 65535.0) if image.dtype == np.uint16 else image.astype(np.uint8)
    return image


def check_sizes(images: ImageSet) -> tuple[int, int]:
    """Decode every image once: refuse undecodable, oversized or mixed sizes before any run folder exists."""
    size: tuple[int, int] | None = None
    for item in images.items:
        image = decode(item)
        if image is None:
            raise Refused("request", f"{item.name} is not a decodable image.")
        height, width = image.shape[:2]
        if width * height > MAX_PIXELS:
            raise Refused("request", f"{item.name} has more than 40 megapixels.")
        if size is None:
            size = (width, height)
        elif size != (width, height):
            raise Refused("image-size-mixed", f"{item.name} is {width}x{height}, the first image {size[0]}x{size[1]}; "
                                              "one run takes images of one size.")
    assert size is not None
    images.size = size
    return size
