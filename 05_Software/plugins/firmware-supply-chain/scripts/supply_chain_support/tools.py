"""Syft and Grype: where they are and how they run (spec REQ-DATA-fdc4b47f section 2).

Every argument list is built here, never taken from the user; each run uses a generated config file, the run folder as
working directory and an environment that switches off update checks, automatic database updates and remote lookups.
Only `db update` may download.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

from .errors import refuse

OFFLINE = {
    "SYFT_CHECK_FOR_APP_UPDATE": "false",
    "SYFT_GOLANG_SEARCH_REMOTE_LICENSES": "false",
    "SYFT_GOLANG_USE_PACKAGES_LIB": "false",
    "SYFT_JAVA_USE_NETWORK": "false",
    "SYFT_JAVA_RESOLVE_TRANSITIVE_DEPENDENCIES": "false",
    "SYFT_JAVASCRIPT_SEARCH_REMOTE_LICENSES": "false",
    "SYFT_PYTHON_SEARCH_REMOTE_LICENSES": "false",
    "SYFT_CPP_VCPKG_ALLOW_GIT_CLONE": "false",
    "SYFT_ENRICH": "",
    "GRYPE_CHECK_FOR_APP_UPDATE": "false",
    "GRYPE_DB_AUTO_UPDATE": "false",
    "GRYPE_DB_VALIDATE_AGE": "false",
    "GRYPE_DB_REQUIRE_UPDATE_CHECK": "false",
    "GRYPE_EXTERNAL_SOURCES_ENABLE": "false",
}
TAIL = 64 * 1024
PINNED = {"syft": "1.57.2", "grype": "0.122.1"}


def locate(name: str) -> list[str]:
    """The tool's argv prefix from VERA_PROGRAM_<NAME> (a path, or a JSON argv in tests)."""
    variable = f"VERA_PROGRAM_{name.upper()}"
    given = os.environ.get(variable)
    if not given:
        raise refuse("tool-missing", f"{name} is not available ({variable} is not set); choose Install dependencies on the plugin page.")
    if given.startswith("["):
        try:
            argv = json.loads(given)
        except json.JSONDecodeError as error:
            raise refuse("tool-missing", f"{variable} is not a JSON argv.") from error
        if isinstance(argv, list) and argv and all(isinstance(a, str) for a in argv):
            return argv
        raise refuse("tool-missing", f"{variable} is not a JSON argv.")
    if not Path(given).is_file():
        raise refuse("tool-missing", f"{variable} does not name a file.")
    return [given]


def db_home(raw: str | None, resolved: Path | None) -> Path:
    if resolved is not None:
        return resolved
    if os.name == "nt" and os.environ.get("LOCALAPPDATA"):
        return Path(os.environ["LOCALAPPDATA"]) / "vera" / "firmware-supply-chain" / "grype-db"
    return Path(os.environ.get("HOME") or Path.home()) / ".cache" / "vera" / "firmware-supply-chain" / "grype-db"


def environment(database: Path | None, online: bool = False) -> dict[str, str]:
    # No inherited SYFT_*/GRYPE_* setting (an update URL, an enrichment switch) applies: only the helper's own.
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("SYFT_", "GRYPE_"))}
    env.update(OFFLINE)
    if database is not None:
        env["GRYPE_DB_CACHE_DIR"] = str(database)
    if online:
        env.pop("GRYPE_DB_REQUIRE_UPDATE_CHECK", None)
    return env


def config_file(folder: Path, name: str) -> Path:
    """An explicit, empty-by-design config: no .syft.yaml or .grype.yaml of the project or the user applies."""
    path = folder / f"{name}-config.yaml"
    path.write_text("# Written by supply-chain: every setting comes from its command line and environment.\nquiet: false\n", encoding="utf-8", newline="\n")
    return path


def tail(path: Path) -> str:
    try:
        with path.open("rb") as handle:
            handle.seek(max(0, path.stat().st_size - TAIL))
            return handle.read().decode("utf-8", errors="replace")
    except OSError:
        return ""


def run(argv: list[str], cwd: Path, env: dict[str, str], timeout: float, log: Path, stdout: Path | None = None) -> int:
    """Run a tool; stderr (and stdout unless captured to a file) goes to `log`. Raises subprocess.TimeoutExpired."""
    with log.open("ab") as err:
        if stdout is not None:
            with stdout.open("wb") as out:
                return subprocess.run(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=out, stderr=err, timeout=timeout, check=False).returncode
        return subprocess.run(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=err, stderr=err, timeout=timeout, check=False).returncode


def version(argv: list[str], cwd: Path, env: dict[str, str]) -> str:
    try:
        done = subprocess.run([*argv, "version", "-c", str(config_file(cwd, "version"))], cwd=cwd, env=env, capture_output=True, timeout=60, check=False, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise refuse("tool-missing", f"{Path(argv[-1]).name} did not start: {type(error).__name__}.") from error
    found = re.search(r"^Version:\s*(\S+)", done.stdout.decode("utf-8", errors="replace"), re.M)
    if done.returncode != 0 or not found:
        raise refuse("tool-missing", f"{Path(argv[-1]).name} version gave no version.")
    return found.group(1)
