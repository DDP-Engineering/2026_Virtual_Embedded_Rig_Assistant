"""Unit checks of the firmware-static-analysis support package, run by tests/plugins/firmware-static-analysis.test.ts.

Usage: python -I static-analysis-units.py <plugin scripts folder>. Prints one JSON document with the Windows
command-line words, the LLVM YAML reader's results and byte-offset positions; the test compares them.
"""

import json
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True
sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]  # -I ignores PYTHONIOENCODING
sys.path.insert(0, sys.argv[1])

from static_analysis_support import compdb, exportyaml, findings  # noqa: E402

words = [compdb.split_windows(text) for text in (
    r'gcc -DV=\"1\" "C:\a b\x.c" -IC:\inc\ ',
    'a "b ""c"" d" e',
    r'x \\"y z"',
)]

document = exportyaml.load("""---
MainSourceFile:  'C:\\it''s.c'
Diagnostics:
  - DiagnosticName:  a-b
    DiagnosticMessage:
      Message:         "tab\\there \\u00e9 \\"q\\""
      Replacements:    []
    Notes:
      - Message:         plain: text
...
""")
refusals = []
for text in ("Key: &anchor x", "Key: |\n  block", "Key: 'open", "\tKey: x"):
    try:
        exportyaml.load(text)
        refusals.append("parsed")
    except ValueError:
        refusals.append("refused")

folder = Path(tempfile.mkdtemp())
path = folder / "x.c"
data = "a\r\n\u00e9\u00e9 = 1;\r\nend".encode("utf-8")
path.write_bytes(data)
sources = findings.Sources()
positions = [sources.position(path, data.index(b"=")), sources.position(path, data.index(b"end"))]
path.unlink()
folder.rmdir()

print(json.dumps({"words": words, "yaml": document, "refusals": refusals, "positions": positions}, ensure_ascii=False))
