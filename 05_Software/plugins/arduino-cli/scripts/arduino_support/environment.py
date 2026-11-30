"""VERA's own Arduino environment and the way arduino-tool runs arduino-cli (spec REQ-DATA-e444904d).

The environment root holds arduino-cli's data, downloads and user folders, the build cache, one kept build folder
per sketch and board (so a later compile rebuilds only what changed) and one staging folder per running operation;
the Arduino IDE's folders are never named. Every arduino-cli call gets a configuration generated
into the operation's staging folder: the offline one points `network.proxy` at a dead loopback port so nothing but
`install` can download indexes, tools, cores or libraries or ask Arduino's board-identification service.
"""

from __future__ import annotations

import ctypes
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

from . import FORMAT

DEAD_PROXY = "http://127.0.0.1:9"
STATE = "environment.json"
OWNER = "owner.json"
CONFIG = "arduino-cli.yaml"
OUTPUT_LIMIT = 64 * 1024 * 1024
RECENT = 3600
BUILDS_KEPT = 12
HTTPS_URL = re.compile(r"https://[A-Za-z0-9.-]+(?::\d{1,5})?(?:/[^\s\x00-\x1f\x7f\"']*)?")


class Unusable(Exception):
    """The environment cannot be used; the message is meant for the user."""


class ToolMissing(Exception):
    """VERA_PROGRAM_ARDUINO_CLI does not name an executable file."""


class ToolFailed(Exception):
    """arduino-cli ran and failed where arduino-tool needed its answer; the message is meant for the user."""


def _home() -> Path:
    named = os.environ.get("VERA_ARDUINO_HOME")
    if named:
        if not os.path.isabs(named):
            raise Unusable("VERA_ARDUINO_HOME must be an absolute path.")
        return Path(named)
    base = os.environ.get("USERPROFILE" if os.name == "nt" else "HOME") or os.environ.get("HOME")
    if not base or not os.path.isabs(base):
        raise Unusable("The home folder is unknown, so VERA's Arduino environment cannot be located.")
    return Path(base) / ".vera-arduino"


def _yaml(value: str) -> str:
    # A JSON string is a valid YAML double-quoted scalar.
    return json.dumps(value, ensure_ascii=False)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def alive(pid: int) -> bool:
    """Whether a process with this id still runs; an unknown answer counts as running."""
    if pid <= 0:
        return False
    if os.name == "nt":
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
        handle = kernel.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return ctypes.get_last_error() == 5  # type: ignore[attr-defined]  # access denied: it exists
        try:
            code = ctypes.c_ulong()
            if not kernel.GetExitCodeProcess(handle, ctypes.byref(code)):
                return True
            return code.value == 259  # STILL_ACTIVE
        finally:
            kernel.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except OSError:
        return True
    return True


class Environment:
    def __init__(self) -> None:
        self.root = _home()
        self.data = self.root / "data"
        self.downloads = self.root / "downloads"
        self.user = self.root / "user"
        self.cache = self.root / "cache"
        self.staging = self.root / "staging"
        self.builds = self.root / "builds"

    def ensure(self) -> None:
        for folder in (self.data, self.downloads, self.user, self.cache, self.staging, self.builds):
            folder.mkdir(parents=True, exist_ok=True)

    def build(self, name: str, key: str) -> "Path | None":
        """The kept build folder of one sketch and board, claimed for this process; None while another run holds it."""
        self.ensure()
        folder = self.builds / f"{name}-{sha256_bytes(key.encode('utf-8'))[:16]}"
        folder.mkdir(exist_ok=True)
        owner = folder / OWNER
        try:
            pid = int(json.loads(owner.read_text(encoding="utf-8")).get("pid", 0))
        except (OSError, ValueError, TypeError, AttributeError):
            pid = 0
        if pid and pid != os.getpid() and alive(pid):
            return None
        owner.write_text(json.dumps({"format": FORMAT, "pid": os.getpid()}) + "\n", encoding="utf-8")
        os.utime(folder)
        # Only the most recently used build folders stay.
        others = sorted((entry for entry in self.builds.iterdir() if entry.is_dir() and entry != folder), key=lambda entry: entry.stat().st_mtime, reverse=True)
        for old in others[BUILDS_KEPT - 1 :]:
            if not self._held(old):
                shutil.rmtree(old, ignore_errors=True)
        return folder

    def release(self, folder: Path) -> None:
        try:
            (folder / OWNER).unlink()
        except OSError:
            pass

    @staticmethod
    def _held(folder: Path) -> bool:
        try:
            pid = int(json.loads((folder / OWNER).read_text(encoding="utf-8")).get("pid", 0))
        except (OSError, ValueError, TypeError, AttributeError):
            return False
        return bool(pid) and alive(pid)

    def index_urls(self) -> list[str]:
        path = self.root / STATE
        if not path.exists():
            return []
        try:
            state = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            raise Unusable(f"{STATE} of VERA's Arduino environment cannot be read: {error}.") from error
        urls = state.get("indexUrls") if isinstance(state, dict) and state.get("format") == FORMAT else None
        if not isinstance(urls, list) or not all(isinstance(url, str) and HTTPS_URL.fullmatch(url) for url in urls):
            raise Unusable(f"{STATE} of VERA's Arduino environment is not a format 1 document.")
        return urls

    def save_index_urls(self, urls: list[str]) -> None:
        path = self.root / STATE
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps({"format": FORMAT, "indexUrls": urls}, indent=2) + "\n", encoding="utf-8")
        os.replace(temporary, path)

    def config(self, online: bool, urls: list[str] | None = None) -> str:
        """The arduino-cli configuration of one operation."""
        lines = [
            "directories:",
            f"  data: {_yaml(self.data.as_posix())}",
            f"  downloads: {_yaml(self.downloads.as_posix())}",
            f"  user: {_yaml(self.user.as_posix())}",
            "build_cache:",
            f"  path: {_yaml(self.cache.as_posix())}",
            "board_manager:",
            "  additional_urls: [" + ", ".join(_yaml(url) for url in (urls if urls is not None else self.index_urls())) + "]",
            "library:",
            "  enable_unsafe_install: false",
            "updater:",
            "  enable_notification: false",
            "output:",
            "  no_color: true",
        ]
        if not online:
            lines += ["network:", f"  proxy: {_yaml(DEAD_PROXY)}"]
        return "\n".join(lines) + "\n"

    def redact(self, text: str) -> str:
        """Writes the environment root as `<arduino-home>`, in either slash form and, on Windows, any letter case."""
        for form in {str(self.root), self.root.as_posix()}:
            pattern = re.escape(form)
            text = re.sub(pattern, "<arduino-home>", text, flags=re.IGNORECASE if os.name == "nt" else 0)
        return text

    def platform_folder(self, vendor: str, arch: str, version: str) -> Path:
        return self.data / "packages" / vendor / "hardware" / arch / version

    def stage(self, run_id: str) -> "Stage":
        """A new staging folder that appears under its final name only with its owner.json inside, so a concurrent
        clean never sees it without an owner."""
        self.ensure()
        name = f"{run_id}-{secrets.token_hex(3)}"
        starting = self.staging / f".starting-{name}"
        starting.mkdir()
        (starting / OWNER).write_text(json.dumps({"format": FORMAT, "pid": os.getpid()}) + "\n", encoding="utf-8")
        folder = self.staging / name
        os.replace(starting, folder)
        return Stage(self, folder)

    def clean(self) -> dict[str, Any]:
        removed: list[str] = []
        busy: list[str] = []
        failed: list[str] = []
        if self.staging.is_dir():
            for entry in sorted(self.staging.iterdir()):
                if entry.is_symlink() or not entry.is_dir():
                    continue
                try:
                    owner = json.loads((entry / OWNER).read_text(encoding="utf-8"))
                    pid = int(owner.get("pid", 0))
                except (OSError, ValueError, TypeError, AttributeError):
                    pid = 0
                try:
                    recent = time.time() - entry.stat().st_mtime < RECENT
                except OSError:
                    recent = True
                # A folder whose owner runs, or a recent one without a readable owner (still being created), stays.
                if (pid and alive(pid)) or (not pid and recent):
                    busy.append(entry.name)
                    continue
                shutil.rmtree(entry, ignore_errors=True)
                (failed if entry.exists() else removed).append(entry.name)
        builds = 0
        if self.builds.is_dir() and not self.builds.is_symlink():
            for entry in sorted(self.builds.iterdir()):
                if entry.is_dir() and not entry.is_symlink() and not self._held(entry):
                    shutil.rmtree(entry, ignore_errors=True)
                    builds += 0 if entry.exists() else 1
        # A running compile uses the cache: it stays until no staging folder is in use.
        cache = self.cache.is_dir() and not self.cache.is_symlink() and not busy
        if cache:
            shutil.rmtree(self.cache, ignore_errors=True)
        return {"staging": {"removed": removed, "inUse": busy, "failed": failed}, "buildsRemoved": builds, "cacheRemoved": bool(cache and not self.cache.exists())}


class Stage:
    """One operation's staging folder: its arduino-cli configuration, build folder and copies."""

    def __init__(self, environment: Environment, folder: Path) -> None:
        self.environment = environment
        self.folder = folder

    def remove(self) -> None:
        # arduino-cli's discovery tools keep the folder as their working directory for a moment after it ends.
        for _ in range(15):
            shutil.rmtree(self.folder, ignore_errors=True)
            if not self.folder.exists():
                return
            time.sleep(0.1)

    def redact(self, text: str) -> str:
        for form in {str(self.folder), self.folder.as_posix()}:
            text = re.sub(re.escape(form), "<staging>", text, flags=re.IGNORECASE if os.name == "nt" else 0)
        return self.environment.redact(text)


class Cli:
    """arduino-cli with one generated configuration; argv only, closed stdin, JSON output."""

    def __init__(self, stage: Stage, online: bool = False, urls: list[str] | None = None) -> None:
        executable = os.environ.get("VERA_PROGRAM_ARDUINO_CLI", "")
        if not executable or not os.path.isfile(executable):
            raise ToolMissing()
        self.executable = executable
        self.stage = stage
        self.text = stage.environment.config(online, urls)
        self.path = stage.folder / CONFIG
        self.path.write_text(self.text, encoding="utf-8")
        self.calls = 0

    @property
    def config_sha256(self) -> str:
        return sha256_bytes(self.stage.environment.redact(self.text).encode("utf-8"))

    def run(self, args: list[str], timeout: float | None = None) -> tuple[int, Any, str]:
        """Exit code, parsed JSON document (None when stdout is not JSON) and stderr."""
        self.calls += 1
        # Global flags first: arduino-tool refuses option-like values, and nothing after the command can turn --json off.
        argv = [self.executable, "--config-file", str(self.path), "--json", *args]
        started = time.monotonic()
        try:
            completed = subprocess.run(
                argv,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=timeout,
                cwd=self.stage.folder,
            )
        except subprocess.TimeoutExpired:
            return 124, None, f"arduino-cli {' '.join(args[:2])} did not answer within {round(time.monotonic() - started)} s."
        stdout = completed.stdout[:OUTPUT_LIMIT].decode("utf-8", "replace")
        stderr = completed.stderr[:OUTPUT_LIMIT].decode("utf-8", "replace")
        try:
            document = json.loads(stdout) if stdout.strip() else None
        except ValueError:
            document = None
        return completed.returncode, document, stderr

    def watch(self, port: str, baud: int, seconds: float) -> tuple[str, str]:
        """What the board prints on `port` for `seconds`, and arduino-cli's own message when the port did not open.

        arduino-cli's monitor ends when its standard input ends, so it gets a pipe that stays open until it is
        ended here. `communicate()` would close that pipe at once (the monitor then quits before the board prints
        anything, seen with a Leonardo), so two threads drain the output while the pipe stays open.
        """
        argv = [self.executable, "--config-file", str(self.path), "monitor", "--port", port, "--protocol", "serial", "--config", f"baudrate={baud}", "--quiet"]
        process = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=self.stage.folder)
        out: list[bytes] = []
        err: list[bytes] = []

        def drain(stream: Any, sink: list[bytes], limit: int) -> None:
            kept = 0
            for chunk in iter(lambda: stream.read1(65536), b""):
                if kept < limit:
                    sink.append(chunk[: limit - kept])
                    kept += len(sink[-1])

        readers = [
            threading.Thread(target=drain, args=(process.stdout, out, OUTPUT_LIMIT), daemon=True),
            threading.Thread(target=drain, args=(process.stderr, err, 65536), daemon=True),
        ]
        for reader in readers:
            reader.start()
        try:
            # The monitor ends by itself only when the port fails; otherwise it reads until the time is up.
            process.wait(timeout=seconds)
        except subprocess.TimeoutExpired:
            # Its input ending is how the monitor ends by itself; it is killed only when that does not work.
            if process.stdin:
                process.stdin.close()
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        for reader in readers:
            reader.join(timeout=2)
        if process.stdin and not process.stdin.closed:
            process.stdin.close()
        return b"".join(out).decode("utf-8", "replace"), b"".join(err).decode("utf-8", "replace")
