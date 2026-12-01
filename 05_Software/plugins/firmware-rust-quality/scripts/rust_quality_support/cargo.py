"""The Cargo project and cargo itself (spec REQ-DATA-47799708 sections 1 and 2).

The project is read with tomllib, never by running cargo. Every cargo argument list is built by the callers from fixed
parts; this module locates cargo, runs it with the offline environment and a timeout that ends its whole process tree,
and reads the toolchain versions.
"""

from __future__ import annotations

import fnmatch
import json
import os
import re
import signal
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import tomllib

from . import workspace
from .errors import refuse

WINDOWS = os.name == "nt"
NO_STD = re.compile(r"^\s*#!\[(no_std|cfg_attr\([^\]]*\bno_std\b[^\]]*\))\]", re.MULTILINE)
SKIPPED_FOLDERS = {"target", ".git", "node_modules", "firmware-quality-results"}
SOURCES_LIMIT = 5000
INSTALL_HINT = ("Install Rust with rustup (https://rustup.rs), then `rustup component add clippy` and `rustup target add "
                "<target>`; for fuzzing on Linux also `rustup toolchain install nightly` and `cargo install cargo-fuzz`.")


@dataclass
class Project:
    manifest: Path
    folder: Path
    root: Path
    lock: Path | None
    packages: list[dict[str, Any]] = field(default_factory=list)
    virtual: bool = False


def _toml(path: Path, what: str) -> dict[str, Any]:
    try:
        return tomllib.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError) as error:
        raise refuse("manifest", f"{what} cannot be read as TOML: {type(error).__name__}: {str(error)[:200]}.") from error


def _readable(cwd: Path, path: Path) -> bool:
    return workspace.filesystem_scope() or workspace.inside(cwd, path)


def _member_dirs(root: Path, table: dict[str, Any]) -> list[Path]:
    out: list[Path] = []
    excluded = [str(x) for x in table.get("exclude") or []]
    for pattern in table.get("members") or []:
        for folder in sorted(root.glob(str(pattern))):
            rel = folder.relative_to(root).as_posix()
            if (folder / "Cargo.toml").is_file() and not any(fnmatch.fnmatchcase(rel, x) for x in excluded) and folder not in out:
                out.append(folder)
    return out


def _workspace_root(cwd: Path, folder: Path, document: dict[str, Any]) -> Path:
    """The folder whose Cargo.toml has the [workspace] this package belongs to (or the package's own folder)."""
    if "workspace" in document:
        return folder
    parent = folder.parent
    for _ in range(12):
        candidate = parent / "Cargo.toml"
        if not _readable(cwd, parent):
            break
        if candidate.is_file():
            try:
                table = tomllib.loads(candidate.read_text(encoding="utf-8-sig")).get("workspace")
            except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError):
                table = None
            if isinstance(table, dict) and folder in _member_dirs(parent, table):
                return parent
        if parent.parent == parent:
            break
        parent = parent.parent
    return folder


def _crate_roots(folder: Path, document: dict[str, Any]) -> list[Path]:
    roots = []
    lib = document.get("lib")
    roots.append(folder / (str(lib["path"]) if isinstance(lib, dict) and lib.get("path") else "src/lib.rs"))
    roots.append(folder / "src" / "main.rs")
    for item in document.get("bin") or []:
        if isinstance(item, dict) and item.get("path"):
            roots.append(folder / str(item["path"]))
    return [r for r in roots if r.is_file()]


def _package(cwd: Path, folder: Path, document: dict[str, Any], root_document: dict[str, Any]) -> dict[str, Any]:
    package = document.get("package") or {}
    version = package.get("version", "0.0.0")
    if isinstance(version, dict):
        version = ((root_document.get("workspace") or {}).get("package") or {}).get("version", "workspace")
    no_std = False
    for crate_root in _crate_roots(folder, document):
        if not _readable(cwd, Path(os.path.realpath(crate_root))):
            continue  # a [lib] or [[bin]] path outside the workbench is not read
        try:
            no_std = no_std or bool(NO_STD.search(crate_root.read_text(encoding="utf-8", errors="replace")))
        except OSError:
            pass
    build = package.get("build")
    build_script = (folder / "build.rs").is_file() if build is None else (build is not False and bool(build))
    return {"name": str(package.get("name", "")), "version": str(version), "folder": folder, "edition": str(package.get("edition", "2015")),
            "noStd": no_std, "buildScript": build_script}


def load(cwd: Path, spelled: Path, raw: str) -> Project:
    """The project of --manifest: a Cargo.toml or its folder, confined like every path."""
    path = workspace.confined(cwd, raw, "--manifest", spelled)
    if path.is_dir():
        path = path / "Cargo.toml"
    if path.name != "Cargo.toml" or not path.is_file():
        raise refuse("manifest", f"--manifest '{raw[:120]}' is neither a Cargo.toml nor a folder with one.")
    path = Path(os.path.realpath(path))
    folder = path.parent
    document = _toml(path, "Cargo.toml")
    if "package" not in document and "workspace" not in document:
        raise refuse("manifest", "Cargo.toml has neither [package] nor [workspace].")
    root = _workspace_root(cwd, folder, document)
    root_document = document if root == folder else _toml(root / "Cargo.toml", "The workspace's Cargo.toml")
    lock = root / "Cargo.lock"
    project = Project(manifest=path, folder=folder, root=root, lock=lock if lock.is_file() else None)
    if "package" in document:
        project.packages = [_package(cwd, folder, document, root_document)]
    else:
        project.virtual = True
        table = document["workspace"]
        defaults = [folder / str(d) for d in table.get("default-members") or []]
        for member in defaults or _member_dirs(folder, table):
            member = Path(os.path.realpath(member))
            if not _readable(cwd, member):
                raise refuse("manifest", f"The workspace member {member.name} lies outside the workbench.")
            if (member / "Cargo.toml").is_file():
                project.packages.append(_package(cwd, member, _toml(member / "Cargo.toml", f"{member.name}/Cargo.toml"), root_document))
    return project


def require_lock(project: Project, cwd: Path) -> Path:
    if project.lock is None:
        raise refuse("lock-missing", f"{workspace.relative(cwd, project.root / 'Cargo.lock')} is missing. The helper runs cargo with --locked so "
                                     "that it never resolves or rewrites dependencies: run `rust-quality fetch`, which creates it "
                                     "(network) and downloads the dependencies, then commit it.")
    return project.lock


def lock_packages(lock: Path) -> int:
    try:
        return len(tomllib.loads(lock.read_text(encoding="utf-8-sig")).get("package") or [])
    except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError):
        return 0


def fuzz_folder(project: Project) -> dict[str, Any] | None:
    folder = project.folder / "fuzz"
    manifest = folder / "Cargo.toml"
    if not manifest.is_file():
        return None
    try:
        document = tomllib.loads(manifest.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError):
        return None
    metadata = ((document.get("package") or {}).get("metadata") or {})
    if metadata.get("cargo-fuzz") is not True:
        return None
    targets = [str(b.get("name")) for b in document.get("bin") or [] if isinstance(b, dict) and b.get("name")]
    return {"folder": folder, "targets": targets, "lock": folder / "Cargo.lock" if (folder / "Cargo.lock").is_file() else None}


def _configs(project: Project) -> list[dict[str, Any]]:
    """The `.cargo/config(.toml)` documents cargo reads for the project folder, nearest first (unreadable ones empty)."""
    out = []
    base = project.folder
    for _ in range(16):
        for name in ("config.toml", "config"):
            path = base / ".cargo" / name
            if path.is_file():
                try:
                    out.append(tomllib.loads(path.read_text(encoding="utf-8-sig")))
                except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError):
                    out.append({})
                break
        if base.parent == base:
            break
        base = base.parent
    return out


def configured_target(project: Project) -> str | None:
    for document in _configs(project):
        target = (document.get("build") or {}).get("target")
        if isinstance(target, str):
            return target
    return None


def aliases(project: Project) -> dict[str, str]:
    """cargo aliases the project's configuration defines (an alias can replace a subcommand with project code)."""
    out: dict[str, str] = {}
    for document in _configs(project):
        for name, value in (document.get("alias") or {}).items():
            out.setdefault(str(name), " ".join(value) if isinstance(value, list) else str(value))
    return out


def refuse_alias(project: Project, subcommands: tuple[str, ...]) -> None:
    shadowed = sorted(set(aliases(project)) & set(subcommands))
    if shadowed:
        raise refuse("alias", f"The project's .cargo/config.toml defines an alias for `cargo {shadowed[0]}`, which would replace the command the "
                              "helper runs; remove the alias to use this plugin.")


def toolchain_file(project: Project) -> dict[str, str] | None:
    """The project's rust-toolchain(.toml), as text: rustup selects (and may install) the toolchain it names."""
    for base in dict.fromkeys((project.folder, project.root)):
        for name in ("rust-toolchain.toml", "rust-toolchain"):
            path = base / name
            if path.is_file():
                try:
                    return {"file": name, "text": path.read_text(encoding="utf-8", errors="replace")[:400]}
                except OSError:
                    return {"file": name, "text": ""}
    return None


def sources(project: Project, results: Path) -> list[Path]:
    """The project's .rs files (target folders, VCS data and the results folder left out)."""
    out: list[Path] = []
    skip = {os.path.normcase(str(results))}
    for folder, dirs, files in os.walk(project.folder):
        dirs[:] = sorted(d for d in dirs if d not in SKIPPED_FOLDERS and os.path.normcase(os.path.join(folder, d)) not in skip)
        for name in sorted(files):
            if name.endswith(".rs"):
                out.append(Path(folder) / name)
                if len(out) >= SOURCES_LIMIT:
                    return out
    return out


def locate() -> list[str]:
    """cargo's argv prefix from VERA_PROGRAM_CARGO (a path, or a JSON argv in tests)."""
    given = os.environ.get("VERA_PROGRAM_CARGO") or ""
    if given.startswith("["):
        try:
            argv = json.loads(given)
        except json.JSONDecodeError:
            argv = None
        if isinstance(argv, list) and argv and all(isinstance(x, str) for x in argv):
            return argv
    elif given and Path(given).is_file():
        return [given]
    raise refuse("cargo-missing", f"No cargo is available (VERA_PROGRAM_CARGO). {INSTALL_HINT}")


def sibling(cargo: list[str], name: str) -> list[str] | None:
    """rustc or rustup next to a cargo path (a rustup install puts its proxies in one folder)."""
    if len(cargo) != 1:
        return None
    folder = Path(cargo[0]).parent
    for candidate in (folder / f"{name}.exe", folder / name):
        if candidate.is_file():
            return [str(candidate)]
    return None


def environment(offline: bool = True) -> dict[str, str]:
    env = dict(os.environ)
    env["CARGO_TERM_COLOR"] = "never"
    env.pop("RUSTC_WRAPPER", None)
    env.pop("RUSTC_WORKSPACE_WRAPPER", None)
    if offline:
        env["CARGO_NET_OFFLINE"] = "true"
        env["RUSTUP_AUTO_INSTALL"] = "0"  # a rust-toolchain file must not make rustup download a toolchain
    else:
        env.pop("CARGO_NET_OFFLINE", None)
    return env


def _descendants(pid: int) -> list[int]:
    """Linux: the process ids below pid (rustc, clippy-driver, the fuzz binary), read from /proc."""
    children: dict[int, list[int]] = {}
    for entry in Path("/proc").iterdir():
        if entry.name.isdigit():
            try:
                stat = (entry / "stat").read_text(encoding="utf-8", errors="replace")
                ppid = int(stat.rsplit(")", 1)[1].split()[1])
            except (OSError, ValueError, IndexError):
                continue
            children.setdefault(ppid, []).append(int(entry.name))
    out, stack = [], [pid]
    while stack:
        for child in children.get(stack.pop(), []):
            out.append(child)
            stack.append(child)
    return out


def _signal(pid: int, number: int) -> None:
    try:
        os.kill(pid, number)
    except OSError:
        pass  # already gone


def _kill(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    if WINDOWS:
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, check=False)
    else:
        # The process stays in the helper's group (VERA's Stop ends the group); a timeout ends its whole tree here:
        # freeze the tree (SIGSTOP) until no new process appears, then kill every frozen process.
        frozen = {process.pid}
        _signal(process.pid, signal.SIGSTOP)
        for _ in range(10):
            try:
                new = [pid for pid in _descendants(process.pid) if pid not in frozen]
            except OSError:
                new = []
            if not new:
                break
            for pid in new:
                _signal(pid, signal.SIGSTOP)
            frozen.update(new)
        for pid in frozen:
            _signal(pid, signal.SIGKILL)
    try:
        process.wait(timeout=20)
    except subprocess.TimeoutExpired:
        pass


def run(argv: list[str], cwd: Path, env: dict[str, str], timeout: float, stdout: Path, stderr: Path | None = None) -> tuple[int | None, bool]:
    """(exit code or None, timed out). Output goes to files; the process stays in the helper's group and tree, so
    VERA's Stop ends it too."""
    with stdout.open("wb") as out, (stderr.open("wb") if stderr is not None else open(os.devnull, "wb")) as err:
        process = subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=out,
                                   stderr=err if stderr is not None else subprocess.STDOUT)
        deadline = time.monotonic() + timeout
        try:
            while True:
                try:
                    return process.wait(timeout=0.5), False
                except subprocess.TimeoutExpired:
                    pass
                if time.monotonic() > deadline:
                    _kill(process)
                    return None, True
        except BaseException:
            _kill(process)
            raise


def capture(argv: list[str], cwd: Path, env: dict[str, str], timeout: float = 120) -> tuple[int | None, str]:
    try:
        done = subprocess.run(argv, cwd=cwd, env=env, capture_output=True, timeout=timeout, check=False, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as error:
        return None, f"{type(error).__name__}: {error}"
    return done.returncode, (done.stdout + b"\n" + done.stderr).decode("utf-8", errors="replace")


def _version(text: str, pattern: str) -> str | None:
    found = re.search(pattern, text)
    return found.group(1) if found else None


def toolchain(cargo: list[str], cwd: Path, require_clippy: bool) -> dict[str, Any]:
    env = environment()
    code, text = capture([*cargo, "--version"], cwd, env)
    version = _version(text, r"cargo (\d+\.\d+\.\d+\S*)") if code == 0 else None
    if version is None:
        raise refuse("cargo-missing", f"`cargo --version` failed: {text.strip()[:300]}. {INSTALL_HINT}")
    code, text = capture([*cargo, "clippy", "--version"], cwd, env)
    clippy = _version(text, r"clippy (\d+\.\d+\.\d+\S*)") if code == 0 else None
    if clippy is None and require_clippy:
        raise refuse("clippy-missing", f"clippy is not installed for this toolchain: run `rustup component add clippy`. ({text.strip()[:200]})")
    rustc = None
    rustc_argv = sibling(cargo, "rustc")
    if rustc_argv:
        code, text = capture([*rustc_argv, "--version"], cwd, env)
        rustc = _version(text, r"rustc (\d+\.\d+\.\d+\S*)") if code == 0 else None
    return {"cargo": version, "clippy": clippy, "rustc": rustc}


def rustup_facts(cargo: list[str], cwd: Path) -> dict[str, Any]:
    rustup = sibling(cargo, "rustup")
    if rustup is None:
        return {"rustup": False}
    env = environment()
    out: dict[str, Any] = {"rustup": True}
    code, text = capture([*rustup, "target", "list", "--installed"], cwd, env)
    out["targets"] = [line.strip() for line in text.splitlines() if re.fullmatch(r"[a-z0-9_.-]+", line.strip())] if code == 0 else None
    code, text = capture([*rustup, "toolchain", "list"], cwd, env)
    out["toolchains"] = [line.split()[0] for line in text.splitlines() if line.strip() and re.match(r"[a-z0-9]", line)] if code == 0 else None
    return out
