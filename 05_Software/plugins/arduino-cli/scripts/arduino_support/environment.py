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
HTTPS_URL = re.compile(r"https://(?:[^\s\x00-\x1f\x7f\"'/?#@]+@)?[A-Za-z0-9.-]+(?::\d{1,5})?(?:/[^\s\x00-\x1f\x7f\"']*)?")


class Unusable(Exception):
    pass


class ToolMissing(Exception):
    pass


class ToolFailed(Exception):
    pass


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
    if pid <= 0:
        return False
    if os.name == "nt":
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
        handle = kernel.OpenProcess(0x1000, False, pid)
        if not handle:
            return ctypes.get_last_error() == 5  # type: ignore[attr-defined]
        try:
            code = ctypes.c_ulong()
            if not kernel.GetExitCodeProcess(handle, ctypes.byref(code)):
                return True
            return code.value == 259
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

    def platform_folder(self, vendor: str, arch: str, version: str) -> Path:
        return self.data / "packages" / vendor / "hardware" / arch / version

    def stage(self, run_id: str) -> "Stage":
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
        cache = self.cache.is_dir() and not self.cache.is_symlink() and not busy
        if cache:
            shutil.rmtree(self.cache, ignore_errors=True)
        return {"staging": {"removed": removed, "inUse": busy, "failed": failed}, "buildsRemoved": builds, "cacheRemoved": bool(cache and not self.cache.exists())}


class Stage:
    def __init__(self, environment: Environment, folder: Path) -> None:
        self.environment = environment
        self.folder = folder

    def remove(self) -> None:
        for _ in range(15):
            shutil.rmtree(self.folder, ignore_errors=True)
            if not self.folder.exists():
                return
            time.sleep(0.1)


class Cli:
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
        return sha256_bytes(self.text.encode("utf-8"))

    def run(self, args: list[str], timeout: float | None = None) -> tuple[int, Any, str]:
        self.calls += 1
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
            process.wait(timeout=seconds)
        except subprocess.TimeoutExpired:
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
