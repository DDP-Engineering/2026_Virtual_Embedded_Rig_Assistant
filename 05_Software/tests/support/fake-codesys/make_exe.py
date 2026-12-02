"""Packs fake_codesys.py into an executable named CODESYS.exe for tests/plugins/codesys.test.ts.

Usage: python make_exe.py <launcher t64.exe> <output CODESYS.exe>

On Windows the output is pip's distlib console launcher followed by a shebang naming this Python and a zip whose
__main__.py runs the stand-in: a real executable that CreateProcess starts like CODESYS.exe. Elsewhere the output is
the zip behind a `#!` line, made executable.
"""

import io
import os
import stat
import sys
import zipfile
from pathlib import Path

here = Path(__file__).resolve().parent
launcher, output = Path(sys.argv[1]), Path(sys.argv[2])
archive = io.BytesIO()
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as bundle:
    bundle.writestr("__main__.py", "import sys\nimport fake_codesys\nsys.exit(fake_codesys.main())\n")
    bundle.write(here / "fake_codesys.py", "fake_codesys.py")
shebang = f'#!"{sys.executable}"\n' if os.name == "nt" else f"#!{sys.executable}\n"
head = launcher.read_bytes() if os.name == "nt" else b""
output.parent.mkdir(parents=True, exist_ok=True)
output.write_bytes(head + shebang.encode("utf-8") + archive.getvalue())
if os.name != "nt":
    output.chmod(output.stat().st_mode | stat.S_IXUSR)
