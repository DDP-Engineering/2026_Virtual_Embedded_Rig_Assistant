"""Cameras of the workbench registry `lab/resources.json` (spec REQ-DATA-2be517ef section 2).

VERA validates the whole document and reserves the camera before the helper starts; the helper reads the same file
(from $VISION_CAMERA_REGISTRY), checks it is the approved one ($VERA_REGISTRY_SHA256) and takes the camera entry it
was given. Entries of other kinds belong to other plugins and are not interpreted here.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path

from .errors import Refused

LIMIT_BYTES = 256 * 1024
ALIAS = re.compile(r"[a-z][a-z0-9-]{0,31}")
RESOURCE = re.compile(r"usb:([0-9A-Fa-f]{4}):([0-9A-Fa-f]{4})|name:([\x20-\x7e]{1,128})")
MATCH = re.compile(r"[\x20-\x7e]{1,128}")


@dataclass(frozen=True)
class Camera:
    alias: str
    resource: str
    vid: int | None
    pid: int | None
    name: str | None
    match: str | None

    def describe(self) -> str:
        return self.resource + (f" (path containing {self.match!r})" if self.match else "")


def _document() -> tuple[list[object] | None, str | None, str | None]:
    """The registry's entries and SHA-256, or a reason it cannot be used."""
    location = os.environ.get("VISION_CAMERA_REGISTRY")
    if not location:
        return None, None, "VISION_CAMERA_REGISTRY does not name lab/resources.json; run camera through VERA."
    try:
        data = Path(location).read_bytes()[: LIMIT_BYTES + 1]
    except FileNotFoundError:
        return None, None, "lab/resources.json is missing; declare the camera there first."
    except OSError as error:
        return None, None, f"lab/resources.json cannot be read: {error.strerror or error}."
    if len(data) > LIMIT_BYTES:
        return None, None, "lab/resources.json is larger than 256 KiB."
    digest = hashlib.sha256(data).hexdigest()
    approved = os.environ.get("VERA_REGISTRY_SHA256")
    if approved and approved.lower() != digest:
        return None, digest, "lab/resources.json changed after the approval; ask again."
    try:
        document = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return None, digest, "lab/resources.json is not valid UTF-8 JSON."
    resources = document.get("resources") if isinstance(document, dict) else None
    if not isinstance(resources, list):
        return None, digest, "lab/resources.json has no resources list."
    return resources, digest, None


def read(alias: str) -> tuple[Camera, str]:
    """The camera entry `alias` and the registry's SHA-256."""
    if not ALIAS.fullmatch(alias):
        raise Refused("request", f"--camera {alias[:40]!r} is not a registry alias.")
    resources, digest, reason = _document()
    if reason is not None or resources is None or digest is None:
        raise Refused("request", reason or "lab/resources.json cannot be used.")
    for entry in resources:
        if isinstance(entry, dict) and entry.get("alias") == alias:
            return camera(entry), digest
    raise Refused("request", f"The alias {alias} is not declared in lab/resources.json.")


def cameras() -> tuple[list[Camera], list[str]]:
    """Every valid camera entry, and a note for the registry or each entry that cannot be used (for `list`)."""
    resources, _, reason = _document()
    if reason is not None or resources is None:
        return [], [reason or "lab/resources.json cannot be used."]
    found: list[Camera] = []
    notes: list[str] = []
    for entry in resources:
        if isinstance(entry, dict) and entry.get("kind") == "camera":
            try:
                found.append(camera(entry))
            except Refused as error:
                notes.append(error.message)
    return found, notes


def camera(entry: dict[str, object]) -> Camera:
    alias = str(entry.get("alias"))[:40]
    if entry.get("kind") != "camera":
        raise Refused("request", f"The alias {alias} is a {str(entry.get('kind'))[:20]} resource, not a camera.")
    if not set(entry) <= {"alias", "kind", "resource", "match", "note"}:
        raise Refused("request", f"lab/resources.json entry {alias} has unknown fields.")
    resource, match = entry.get("resource"), entry.get("match")
    found = RESOURCE.fullmatch(resource) if isinstance(resource, str) else None
    if not found:
        raise Refused("request", f"lab/resources.json entry {alias} needs a resource usb:VVVV:PPPP or name:<device name>.")
    if match is not None and not (isinstance(match, str) and MATCH.fullmatch(match)):
        raise Refused("request", f"lab/resources.json entry {alias} has a match that is not 1-128 printable characters.")
    if found.group(3) is not None:
        return Camera(alias, str(resource), None, None, found.group(3), match)  # type: ignore[arg-type]
    return Camera(alias, str(resource), int(found.group(1), 16), int(found.group(2), 16), None,
                  match)  # type: ignore[arg-type]
