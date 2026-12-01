"""A stand-in for cppcheck in the firmware-static-analysis tests (STATIC_ANALYSIS_CPPCHECK as a JSON argv).

It answers --version, copies the project file it was given to <run>/cppcheck-project.seen.json, writes a checkers report
and prints XML version 2 on stderr: parser.c gets a deallocret (with a second location) and a missingIncludeSystem note;
board.c gets missingInclude when no -I of its entry ends with boards/a. Standard library only.
"""

import json
import os
import sys
from pathlib import Path
from xml.sax.saxutils import quoteattr


def error(id_: str, severity: str, msg: str, cwe: str, locations: list[tuple[str, int]]) -> str:
    locs = "".join(f"<location file={quoteattr(f)} line=\"{line}\" column=\"3\"/>" for f, line in locations)
    return f"<error id=\"{id_}\" severity=\"{severity}\" msg={quoteattr(msg)} verbose={quoteattr(msg)} cwe=\"{cwe}\">{locs}</error>"


def main(argv: list[str]) -> int:
    if "--version" in argv:
        print("Cppcheck 2.22.0")
        return 0
    if "--errorlist" in argv:
        print('<?xml version="1.0"?><results version="2"><errors><error id="nullPointer" severity="warning" msg="x"/>'
              '<error id="deallocret" severity="error" msg="x"/></errors></results>')
        return 0
    project = Path(next(a.split("=", 1)[1] for a in argv if a.startswith("--project=")))
    report = Path(next(a.split("=", 1)[1] for a in argv if a.startswith("--checkers-report=")))
    entries = json.loads(project.read_text(encoding="utf-8"))
    (project.parent / "cppcheck-project.seen.json").write_text(json.dumps({"argv": argv, "entries": entries}), encoding="utf-8")
    report.write_text("Critical errors\n---------------\nNo critical errors encountered.\n\nOpen source checkers\n--------------------\n"
                      "Yes  CheckMemoryLeakInFunction::checkReallocUsage\nYes  CheckNullPointer::nullPointer\nNo   CheckOther::checkMisra\n",
                      encoding="utf-8")
    build = Path(next(a.split("=", 1)[1] for a in argv if a.startswith("--cppcheck-build-dir=")))
    skip = os.environ.get("FAKE_CPPCHECK_SKIP", "")
    listing = []
    for index, entry in enumerate(entries):
        source = Path(entry["file"])
        if source.name != skip:
            (build / f"unit{index}.a1").write_text("dump", encoding="utf-8")
            listing.append(f"unit{index}.a1:::{source}")
    (build / "files.txt").write_text("\n".join(listing) + "\n", encoding="utf-8")
    errors = []
    if os.environ.get("FAKE_CPPCHECK_HEADER"):
        header = Path(entries[0]["directory"]) / "include" / "fw_libc.h"
        errors.append(error("missingInclude", "information", "Include file: \"missing_cfg.h\" not found.", "0", [(str(header), 3)]))
    if os.environ.get("FAKE_CPPCHECK_GARBAGE"):
        errors.append('<error id="nullPointer" severity="error" msg="x" cwe="476"><location file="a.c" line="many" column="1"/></error>')
    for entry in entries:
        source = Path(entry["file"]) if os.path.isabs(entry["file"]) else Path(entry["directory"]) / entry["file"]
        name = source.name
        if name == "parser.c":
            text = source.read_text(encoding="utf-8").splitlines()
            line = next(i + 1 for i, row in enumerate(text) if "PLANT use after free" in row)
            if os.environ.get("FAKE_CPPCHECK_PLANT") != "0":
                errors.append(error("deallocret", "error", "Returning/dereferencing 'tmp' after it is deallocated / released", "672",
                                    [(str(source), line), (str(source), line - 1)]))
            null_line = next(i + 1 for i, row in enumerate(text) if "PLANT null dereference" in row)
            errors.append(error("nullPointerRedundantCheck", "warning", "Either the condition 'f' is redundant or there is possible null pointer dereference: f.",
                                "476", [(str(source), null_line)]))
            errors.append(error("missingIncludeSystem", "information", "Include file: <stdint.h> not found.", "0", [(str(source), 1)]))
        if name == "board.c" and not any(a.replace("\\", "/").endswith("boards/a") for a in entry["arguments"]):
            errors.append(error("missingInclude", "information", "Include file: \"fw_board.h\" not found.", "0", [(str(source), 2)]))
    print('<?xml version="1.0" encoding="UTF-8"?>\n<results version="2"><cppcheck version="2.22.0"/><errors>' + "".join(errors) + "</errors></results>",
          file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
