from __future__ import annotations

import json
import subprocess
import sys

import toolchain as tc


def packages_stale() -> bool:
    lock = tc.SOFTWARE / "package-lock.json"
    installed = tc.SOFTWARE / "node_modules" / ".package-lock.json"
    if not lock.exists():
        return False
    if not installed.exists():
        return True
    if installed.stat().st_mtime >= lock.stat().st_mtime:
        return False
    try:
        wanted = json.loads(lock.read_text(encoding="utf-8"))["packages"]
        have = json.loads(installed.read_text(encoding="utf-8"))["packages"]
    except (OSError, ValueError, KeyError):
        return True
    return any(
        name.startswith("node_modules/")
        and not entry.get("optional")
        and have.get(name, {}).get("version") != entry.get("version")
        for name, entry in wanted.items()
    )


def missing_node() -> str:
    others = sorted(p.name for p in tc.RUNTIME.glob("node-v*") if p.is_dir()) if tc.RUNTIME.is_dir() else []
    if others:
        return (
            f"toolchain.json pins Node.js {tc.NODE['version']}, but 02_Tools/runtime holds {', '.join(others)};"
            " run: python 02_Tools/environment/setup.py"
        )
    return "Node.js is not installed in 02_Tools/runtime; run: python 02_Tools/environment/setup.py"


def main(argv: list[str]) -> int:
    if not tc.node_exe().exists():
        print(missing_node(), file=sys.stderr)
        return 2
    tool, args = (argv[0], argv[1:]) if argv and argv[0] in ("npm", "npx", "node") else ("npm", argv)
    if not (tool == "npm" and args[:1] in (["ci"], ["install"])) and packages_stale():
        print(
            "warning: 05_Software/node_modules is missing or older than package-lock.json;"
            " run: python 02_Tools/environment/setup.py",
            file=sys.stderr,
        )
    cmd = [str(tc.node_exe())] if tool == "node" else [str(tc.node_exe()), str(tc.npm_cli(tool))]
    return subprocess.run(cmd + args, env=tc.environment()).returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
