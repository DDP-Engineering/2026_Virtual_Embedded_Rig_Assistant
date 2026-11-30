"""Reader for clang-tidy's --export-fixes documents.

They come from LLVM's YAML writer, which uses a small subset of YAML: block mappings and block sequences indented
by spaces, plain scalars, single-quoted scalars ('' is a quote), double-quoted scalars with C-like escapes, and the
empty flow collections [] and {}; keys may hold '/' (ESP-IDF component names). Anything else is a ValueError: the unit is then reported as failed, never
silently read as "no diagnostics".
"""

from __future__ import annotations

import re
from typing import Any

_ESCAPES = {"0": "\0", "a": "\a", "b": "\b", "t": "\t", "\t": "\t", "n": "\n", "v": "\v", "f": "\f", "r": "\r",
            "e": "\x1b", " ": " ", '"': '"', "/": "/", "\\": "\\", "N": "\x85", "_": "\xa0", "L": " ",
            "P": " "}
_HEX = {"x": 2, "u": 4, "U": 8}
_KEY = re.compile(r"([A-Za-z_][A-Za-z0-9_./-]*):(?:\s+|$)")


def _double(text: str) -> tuple[str, str]:
    """A double-quoted scalar at the start of text; returns (value, rest)."""
    out: list[str] = []
    i = 1
    while i < len(text):
        c = text[i]
        if c == '"':
            return "".join(out), text[i + 1:]
        if c == "\\":
            i += 1
            if i >= len(text):
                break
            e = text[i]
            if e in _HEX:
                digits = text[i + 1:i + 1 + _HEX[e]]
                if len(digits) != _HEX[e] or not all(d in "0123456789abcdefABCDEF" for d in digits):
                    raise ValueError("bad escape in a double-quoted scalar")
                out.append(chr(int(digits, 16)))
                i += 1 + _HEX[e]
                continue
            if e not in _ESCAPES:
                raise ValueError("unknown escape in a double-quoted scalar")
            out.append(_ESCAPES[e])
            i += 1
            continue
        out.append(c)
        i += 1
    raise ValueError("unterminated double-quoted scalar")


def _single(text: str) -> tuple[str, str]:
    out: list[str] = []
    i = 1
    while i < len(text):
        if text[i] == "'":
            if text[i + 1:i + 2] == "'":
                out.append("'")
                i += 2
                continue
            return "".join(out), text[i + 1:]
        out.append(text[i])
        i += 1
    raise ValueError("unterminated single-quoted scalar")


def _scalar(text: str) -> Any:
    text = text.strip()
    if text == "[]":
        return []
    if text == "{}":
        return {}
    if text.startswith('"'):
        value, rest = _double(text)
    elif text.startswith("'"):
        value, rest = _single(text)
    else:
        if text.startswith(("[", "{", "&", "*", "!", "|", ">")):
            raise ValueError(f"unsupported YAML construct: {text[:40]}")
        return text
    if rest.strip():
        raise ValueError("text after a quoted scalar")
    return value


class _Lines:
    def __init__(self, text: str):
        self.items: list[tuple[int, str]] = []
        for raw in text.replace("\r\n", "\n").split("\n"):
            stripped = raw.rstrip()
            if not stripped or stripped.lstrip().startswith("#") or stripped in ("---", "..."):
                continue
            if "\t" in raw[: len(raw) - len(raw.lstrip())]:
                raise ValueError("tab indentation")
            self.items.append((len(stripped) - len(stripped.lstrip(" ")), stripped.lstrip(" ")))


def _block(lines: _Lines, i: int, indent: int) -> tuple[Any, int]:
    """The node whose lines start at item i with exactly `indent` spaces."""
    if i >= len(lines.items):
        return None, i
    if lines.items[i][1] == "-" or lines.items[i][1].startswith("- "):
        return _sequence(lines, i, indent)
    return _mapping(lines, i, indent)


def _sequence(lines: _Lines, i: int, indent: int) -> tuple[list[Any], int]:
    out: list[Any] = []
    while i < len(lines.items):
        level, content = lines.items[i]
        if level != indent or not (content == "-" or content.startswith("- ")):
            break
        rest = content[1:].lstrip(" ")
        if not rest:
            if i + 1 < len(lines.items) and lines.items[i + 1][0] > indent:
                value, i = _block(lines, i + 1, lines.items[i + 1][0])
            else:
                value, i = None, i + 1
        elif _KEY.match(rest):
            # "- Key: value" opens a mapping whose keys sit where Key starts.
            inner = indent + (len(content) - len(rest))
            lines.items[i] = (inner, rest)
            value, i = _mapping(lines, i, inner)
        else:
            value, i = _scalar(rest), i + 1
        out.append(value)
    return out, i


def _mapping(lines: _Lines, i: int, indent: int) -> tuple[dict[str, Any], int]:
    out: dict[str, Any] = {}
    while i < len(lines.items):
        level, content = lines.items[i]
        if level < indent:
            break
        if level > indent:
            raise ValueError(f"unexpected indentation at '{content[:40]}'")
        if content.startswith("- "):
            break
        match = _KEY.match(content)
        if not match:
            raise ValueError(f"expected a key at '{content[:40]}'")
        key, rest = match.group(1), content[match.end():]
        if rest.strip():
            out[key] = _scalar(rest)
            i += 1
            continue
        i += 1
        if i < len(lines.items) and (lines.items[i][0] > indent or (lines.items[i][0] == indent and lines.items[i][1].startswith("- "))):
            out[key], i = _block(lines, i, lines.items[i][0])
        else:
            out[key] = None
    return out, i


def load(text: str) -> Any:
    lines = _Lines(text)
    if not lines.items:
        return None
    value, end = _block(lines, 0, lines.items[0][0])
    if end != len(lines.items):
        raise ValueError(f"unexpected content at '{lines.items[end][1][:40]}'")
    return value
