"""A stand-in for clang-tidy in the firmware-static-analysis tests (STATIC_ANALYSIS_CLANG_TIDY as a JSON argv).

It answers --version and --list-checks, and for a unit writes an --export-fixes document in the form LLVM's YAML
writer produces: parser.c gets a null dereference (with a path note), a stray-semicolon fix and, with
-DCONFIG_RX_DOUBLE_FREE, a double free; board.c fails to parse without boards/a on the include path; a source
whose name holds "slow" writes its PID next to the export and sleeps for a minute so a test can stop the run;
-DFAKE_FAIL makes any unit fail to parse. Standard library only.
"""

import os
import sys
import time


def quoted(text: str) -> str:
    return "'" + text.replace("'", "''") + "'"


def diagnostic(name: str, message: str, path: str, offset: int, notes=(), replacements=(), level: str = "Warning") -> str:
    lines = [f"  - DiagnosticName:  {name}", "    DiagnosticMessage:", f"      Message:         {quoted(message)}",
             f"      FilePath:        {quoted(path)}", f"      FileOffset:      {offset}"]
    if replacements:
        lines.append("      Replacements:")
        for at, length, text in replacements:
            lines += [f"        - FilePath:        {quoted(path)}", f"          Offset:          {at}",
                      f"          Length:          {length}", f"          ReplacementText: {quoted(text)}"]
    else:
        lines.append("      Replacements:    []")
    if notes:
        lines.append("    Notes:")
        for note_message, note_offset in notes:
            lines += [f"      - Message:         {quoted(note_message)}", f"        FilePath:        {quoted(path)}",
                      f"        FileOffset:      {note_offset}", "        Replacements:    []"]
    lines += [f"    Level:           {level}", f"    BuildDirectory:  {quoted(os.getcwd())}"]
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    if "--version" in argv:
        print("LLVM (http://llvm.org/):\n  LLVM version 23.1.6\n  Optimized build.")
        return 0
    if "--list-checks" in argv:
        print("Enabled checks:\n    bugprone-suspicious-semicolon\n    clang-analyzer-core.NullDereference\n    clang-analyzer-unix.Malloc\n")
        return 0
    split = argv.index("--")
    before, after = argv[:split], argv[split + 1:]
    export = next(a.split("=", 1)[1] for a in before if a.startswith("--export-fixes="))
    source = os.path.abspath([a for a in before if not a.startswith("--")][-1])
    name = os.path.basename(source)
    if "slow" in name:
        with open(export + ".pid", "w", encoding="utf-8") as handle:
            handle.write(str(os.getpid()))
        time.sleep(60)
    if "-DFAKE_FAIL" in after:
        print(f"{source}:1:1: error: unknown type name 'fake_fail' [clang-diagnostic-error]")
        return 1
    text = open(source, encoding="utf-8").read()
    data = text.encode("utf-8")
    diagnostics: list[str] = []
    code = 0
    if name == "board.c" and not any(a.replace("\\", "/").endswith("boards/a") for a in after):
        diagnostics.append(diagnostic("clang-diagnostic-error", "'fw_board.h' file not found", source,
                                      data.index(b'"fw_board.h"'), level="Error"))
        print(f"{source}:2:10: error: 'fw_board.h' file not found [clang-diagnostic-error]")
        print("Found compiler error(s).", file=sys.stderr)
        code = 1
    if name == "parser.c":
        diagnostics.append(diagnostic("clang-analyzer-core.NullDereference", "Access to field 'len' results in a dereference of a null pointer (loaded from variable 'f')",
                                      source, data.index(b"f->len; /* PLANT null"), notes=[("Assuming 'f' is null", data.index(b"if (f)") + 4)]))
        semicolon = data.index(b"if (n > 8);") + len(b"if (n > 8)")
        diagnostics.append(diagnostic("bugprone-suspicious-semicolon", "potentially unintended semicolon", source, semicolon,
                                      replacements=[(semicolon, 1, "")]))
        if "-DCONFIG_RX_DOUBLE_FREE" in after:
            diagnostics.append(diagnostic("clang-analyzer-unix.Malloc", "Attempt to release already released memory", source,
                                          data.index(b"free(f); /* PLANT double")))
        print("Suppressed 1 warnings (1 NOLINT).", file=sys.stderr)
    document = ["---", f"MainSourceFile:  {quoted(source)}"]
    document += ["Diagnostics:", *diagnostics] if diagnostics else ["Diagnostics:     []"]
    document.append("...")
    with open(export, "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(document) + "\n")
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
