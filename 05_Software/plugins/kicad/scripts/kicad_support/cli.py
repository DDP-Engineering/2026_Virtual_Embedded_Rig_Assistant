"""The command line of kicad-tool and the order of a run (spec REQ-DATA-c32834e3 §2, §5, §7).

Read, then run, then write: what cannot run at all is refused (exit 2) before kicad-cli runs; anything missing or
oddly spelled is read tolerantly, with a default recorded as an assumption or a warning. kicad-cli works on a
copy in a temporary folder; the sources are hashed again; only then is the run folder created exclusively in the
working directory, and a failure while writing removes it (exit 3).
"""

from __future__ import annotations

import argparse
import hashlib
import io
import os
import secrets
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path
from typing import Any

from . import (
    TOOL,
    VERSION,
    discovery,
    document,
    exports,
    fab,
    jobset,
    kicad,
    operations,
    project,
    query,
    review,
    workspace,
)

DEFAULT_RESULTS = "electronics-results"
OPERATIONS = {
    "inspect": "the sheet hierarchy, symbol instances, nets (from KiCad's netlist), variants and board facts and statistics",
    "erc": "KiCad's electrical rules check on a copy, every severity and exclusion, with objects and positions",
    "drc": "KiCad's design rules check on a copy (zones refilled first), with unconnected items and schematic parity",
    "bom": "a BOM grouped by value, footprint, manufacturer, MPN and DNP (bom.csv for parts-search, bom.json)",
    "netlist": "KiCad's netlist (netlist.net) and its nets as JSON (nets.json)",
    "export": "inspection, fabrication or 3D files (PDF, SVG, Gerber, drill, position, fab package, STEP, GLB, IPC-2581, ODB++, DXF), each checked",
    "review-report": "inspect, ERC and DRC in one run folder, with review facts and report.md",
    "pinmap": "the pin table of a part (pin, name, type, net) and a C header for firmware",
    "diff": "what changed against another revision of the project (a path, or a git revision)",
    "jobset": "a KiCad jobset of the project, run on a copy with its outputs in the run folder",
    "query": "one page of a list of an earlier run's result.json (no KiCad needed)",
}
DESCRIPTION = """Analyse a KiCad 10 project without changing it (program kicad-tool of the kicad plugin).

  kicad-tool <operation> --project FILE|FOLDER [--results-dir DIR] [--run-id ID] [options]
  kicad-tool query --run RUN [--section NAME] [--filter TEXT] [--offset N]
  kicad-tool <operation> --help

kicad-cli runs on a copy of the project in a temporary folder, never on the project itself. Each operation
creates <results-dir>/<run-id>/ with result.json (everything), report.md and KiCad's own files, and prints a
brief JSON document: counts and the top items first, then the sections `query` pages through. Missing or oddly
spelled data never stops a run: defaults are listed under assumptions, problems under warnings. Exit codes:
0 completed (violations are results), 2 refused (nothing to run), 3 KiCad or a write failed (nothing kept)."""
EXPORT_HELP = "kinds:\n" + "\n".join(f"  {kind:<8} {text}" for kind, (_, text) in exports.KINDS.items()) + (
    "\n\n--layers takes KiCad's layer names (F.Cu, In1.Cu, F.Silkscreen or F.SilkS, Edge.Cuts, a board's own user"
    " names); without it each kind plots its default set. --variant picks a KiCad 10 design variant."
)
NEEDS = {
    "inspect": project.Needs(schematic=True, board="scan"),
    "erc": project.Needs(schematic=True, libraries=True, erc=True, require_schematic=True),
    "drc": project.Needs(schematic=True, board="copy", libraries=True, rules=True, require_board=True),
    "bom": project.Needs(schematic=True, require_schematic=True),
    "netlist": project.Needs(schematic=True, require_schematic=True),
    "pinmap": project.Needs(schematic=True, require_schematic=True),
    "review-report": project.Needs(schematic=True, board="scan", libraries=True, rules=True, erc=True),
    "diff": project.Needs(schematic=True, board="scan"),
    "jobset": project.Needs(schematic=True, board="scan", libraries=True, rules=True, drawing=True, models=True),
}


class Usage(Exception):
    """A command line the parser refuses."""


class Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        raise Usage(message)


def _run_id(value: str) -> str:
    if not workspace.valid_run_id(value):
        raise argparse.ArgumentTypeError(
            "use 1..64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit; device names such as NUL are not accepted"
        )
    return value


def _count(value: str) -> int:
    try:
        number = int(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("use a whole number") from error
    return max(number, 0)


def _parser() -> Parser:
    formatter = argparse.RawDescriptionHelpFormatter
    parser = Parser(prog=TOOL, description=DESCRIPTION, formatter_class=formatter)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    sub = parser.add_subparsers(dest="operation", metavar="<operation>", parser_class=Parser, title="operations")
    sub.required = True
    for name, text in OPERATIONS.items():
        epilog = EXPORT_HELP if name == "export" else None
        command = sub.add_parser(name, help=text, description=text, formatter_class=formatter, epilog=epilog)
        if name == "query":
            command.add_argument("--run", required=True, metavar="RUN", help="a run id under --results-dir, a run folder or its result.json")
            command.add_argument("--results-dir", default=DEFAULT_RESULTS, metavar="DIR", help=f"where run ids are looked up (default: {DEFAULT_RESULTS})")
            command.add_argument("--section", metavar="NAME", help="a list of result.json, e.g. nets, instances, violations, summary.drc.unconnected; without it the sections are listed")
            command.add_argument("--filter", metavar="TEXT", help="keep items holding TEXT anywhere (any case)")
            command.add_argument("--ref", action="append", default=[], metavar="REF", help="keep items naming this reference (or REF.pin)")
            command.add_argument("--net", action="append", default=[], metavar="NET", help="keep items naming this net")
            command.add_argument("--match", action="append", default=[], metavar="VALUE", help="keep items holding this exact value")
            command.add_argument("--offset", type=_count, default=0, metavar="N")
            command.add_argument("--limit", type=_count, default=query.DEFAULT_LIMIT, metavar="N")
            continue
        command.add_argument("--project", required=True, metavar="FILE", help="a .kicad_pro, .kicad_sch or .kicad_pcb file, or a project folder, inside the working directory")
        command.add_argument("--results-dir", default=DEFAULT_RESULTS, metavar="DIR", help=f"folder for run folders, inside the working directory (default: {DEFAULT_RESULTS})")
        command.add_argument("--run-id", type=_run_id, metavar="ID", help="name of the new run folder (default: UTC time and 8 random hex digits)")
        if name in ("drc", "review-report"):
            command.add_argument("--refill-zones", dest="refill", action="store_true", default=True, help="refill the zones of the work copy before DRC (the default)")
            command.add_argument("--no-refill-zones", dest="refill", action="store_false", help="run DRC on the zone fills as saved")
        if name in ("inspect", "bom", "netlist", "export", "pinmap"):
            command.add_argument("--variant", metavar="NAME", help="a KiCad 10 design variant (default: the default variant)")
        if name == "bom":
            command.add_argument("--fields", metavar="LIST", help="extra fields as columns and grouping keys, e.g. LCSC,Tolerance")
        if name == "export":
            command.add_argument("--kind", required=True, choices=list(exports.KINDS), help="what to export (see below)")
            command.add_argument("--layers", metavar="LIST", help="comma-separated layer names (default: the kind's own set)")
            command.add_argument("--include-dnp", action="store_true", help="keep DNP parts in position files and fab packages")
            command.add_argument("--per-sheet", action="store_true", help="sch-pdf: also one PDF per sheet instance")
            command.add_argument("--preset", choices=fab.PRESETS, default="generic", help="fab: the board house's BOM and placement columns (default: generic)")
        if name == "pinmap":
            command.add_argument("--ref", metavar="LIST", help="parts, e.g. U1 or U1,U3 (default: the IC with the most pins)")
            command.add_argument("--no-header", action="store_true", help="write no C header")
        if name == "diff":
            command.add_argument("--against", metavar="FILE", help="the other revision: a project file or folder inside the working directory")
            command.add_argument("--against-rev", metavar="REV", help="the other revision: a git revision of the project's repository")
        if name == "jobset":
            command.add_argument("--jobset", metavar="FILE", help="a .kicad_jobset file (default: the only one in the project folder)")
            command.add_argument("--output", metavar="ID", help="only this output (destination) of the jobset")
    return parser


def _emit(text: str) -> None:
    sys.stdout.write(text)
    sys.stdout.flush()


def _refused(operation: str | None, run_id: str | None, code: str, message: str) -> int:
    _emit(document.fitted(document.error_document(operation, run_id, "refused", [(code, message)])))
    return 2


def _failed(operation: str | None, run_id: str | None, code: str, message: str) -> int:
    _emit(document.fitted(document.error_document(operation, run_id, "failed", [(code, message)])))
    return 3


class OutputFailure(Exception):
    """The run folder could not be written (exit 3, problem `output`)."""


def _write_run(cwd: Path, results_dir: Path, run_id: str, files: list[tuple[str, Path | bytes, str]]) -> list[dict[str, Any]]:
    """Creates the run folder exclusively and writes `files`; removes what it created when anything fails."""
    run_dir = results_dir / run_id
    made: list[Path] = []
    folder = results_dir
    while not folder.exists() and folder != folder.parent:
        made.insert(0, folder)
        folder = folder.parent
    created_run = False
    try:
        results_dir.mkdir(parents=True, exist_ok=True)
        try:
            run_dir.mkdir()
        except FileExistsError as error:
            raise OutputFailure(f"The run folder '{workspace.relative(cwd, run_dir)}' appeared during the run; run folders are never overwritten.") from error
        created_run = True
        if not workspace.allowed_output(cwd, run_dir):
            raise OutputFailure("The results directory moved out of the working directory during the run; nothing was kept.")
        artifacts = []
        for name, data, kind in files:
            target = run_dir / name
            target.parent.mkdir(parents=True, exist_ok=True)
            if isinstance(data, Path):
                shutil.copyfile(data, target)
                digest = hashlib.sha256(target.read_bytes()).hexdigest()
                size = target.stat().st_size
            else:
                with open(target, "xb") as handle:
                    handle.write(data)
                digest, size = hashlib.sha256(data).hexdigest(), len(data)
            artifacts.append({"path": workspace.relative(cwd, target), "kind": kind, "bytes": size, "sha256": digest})
        return artifacts
    except (OSError, OutputFailure) as error:
        if created_run:
            shutil.rmtree(run_dir, ignore_errors=True)
        for path in reversed(made):
            try:
                path.rmdir()
            except OSError:
                pass
        if isinstance(error, OutputFailure):
            raise
        raise OutputFailure(f"The run folder '{workspace.relative(cwd, run_dir)}' could not be written: {error.strerror or error}.") from error


def _needs(operation: str, kind: str | None) -> project.Needs:
    if operation != "export":
        return NEEDS[operation]
    assert kind is not None
    if kind in ("sch-pdf", "sch-svg"):
        return project.Needs(schematic=True, drawing=True, require_schematic=True)
    if kind in ("ipc2581", "odb"):
        return project.Needs(board="copy", require_board=True, drawing=kind == "ipc2581")
    return project.Needs(
        schematic=kind == "fab",
        board="scan",
        drawing=kind in ("pcb-pdf", "pcb-svg", "dxf"),
        models=kind in exports.MODEL_KINDS,
        require_board=True,
    )


def _query(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    try:
        raw = args.run
        candidates = [raw] if ("/" in raw or "\\" in raw or raw.endswith(".json")) else [f"{args.results_dir}/{raw}"]
        found: Path | None = None
        for candidate in candidates:
            path = workspace.confined(cwd, candidate, "--run", spelled)
            path = path / "result.json" if path.is_dir() else path
            if path.is_file():
                found = path
        if found is None:
            raise workspace.PathRefused(f"--run '{raw[:120]}' names no run folder with a result.json (looked in {args.results_dir}).")
    except workspace.PathRefused as error:
        return _refused("query", None, "path", str(error))
    exact = [*args.ref, *args.net, *args.match]
    try:
        page = query.run(found, args.section, args.filter, exact, args.offset, args.limit or query.DEFAULT_LIMIT)
    except (OSError, ValueError) as error:
        return _refused("query", None, "path", f"'{workspace.relative(cwd, found)}' cannot be read: {error}")
    _emit(document.fitted(page))
    return 0


def _git_revision(cwd: Path, named: Path, revision: str, work: Path) -> Path:
    """The project at a git revision, extracted into `work`; returns its file there."""
    git = shutil.which("git")
    if git is None:
        raise project.ProjectError("--against-rev needs git, which is not on PATH; give the other revision as a folder with --against.")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    top = subprocess.run([git, "-C", str(named.parent), "rev-parse", "--show-toplevel"], capture_output=True, text=True, creationflags=flags, check=False)
    if top.returncode != 0:
        raise project.ProjectError(f"'{workspace.relative(cwd, named.parent)}' is not in a git repository: {top.stderr.strip()[:300]}")
    root = Path(top.stdout.strip())
    inside = Path(os.path.relpath(os.path.realpath(named.parent), os.path.realpath(root))).as_posix()
    done = subprocess.run([git, "-C", str(root), "archive", "--format=tar", revision, "--", inside], capture_output=True, creationflags=flags, check=False)
    if done.returncode != 0:
        raise project.ProjectError(f"git could not give revision '{revision[:80]}': {done.stderr.decode('utf-8', 'replace').strip()[:300]}")
    target = work / "revision"
    with tarfile.open(fileobj=io.BytesIO(done.stdout)) as archive:
        for member in archive.getmembers():
            path = Path(os.path.abspath(target / member.name))
            if not workspace.inside(target, path) or not (member.isfile() or member.isdir()):
                continue
            if member.isdir():
                path.mkdir(parents=True, exist_ok=True)
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            handle = archive.extractfile(member)
            if handle is not None:
                path.write_bytes(handle.read())
    return target / inside / named.name


def main(argv: list[str]) -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="backslashreplace", newline="\n")  # type: ignore[union-attr]
    operation: str | None = argv[0] if argv and argv[0] in OPERATIONS else None
    try:
        args = _parser().parse_args(argv)
    except Usage as error:
        return _refused(operation, None, "usage", f"{error}. Run 'kicad-tool --help'.")
    except SystemExit as stop:  # --help or --version printed their text.
        return int(stop.code or 0)
    operation = str(args.operation)
    spelled = workspace.entered_directory()
    cwd = Path(os.path.realpath(spelled))
    if operation == "query":
        return _query(args, cwd, spelled)
    started = document.now()
    run_id: str = args.run_id or f"{started.strftime('%Y%m%dT%H%M%SZ')}-{secrets.token_hex(4)}"
    kind: str | None = getattr(args, "kind", None)
    notes: list[str] = []  # Warnings about the command line.
    chosen_notes: list[str] = []  # Defaults kicad-tool chose (assumptions).
    try:
        named = workspace.confined(cwd, args.project, "--project", spelled)
        results_dir = workspace.results_directory(cwd, args.results_dir, spelled)
        run_dir = results_dir / run_id
        if run_dir.exists():
            raise workspace.PathRefused(f"The run folder '{workspace.relative(cwd, run_dir)}' already exists; run folders are never overwritten. Use another --run-id.")
    except workspace.PathRefused as error:
        return _refused(operation, run_id, "path", str(error))
    except OSError as error:
        return _refused(operation, run_id, "path", f"--project '{args.project[:120]}' cannot be used: {error.strerror or error}.")
    requested: list[str] | None = None
    if operation == "export":
        if args.layers is not None:
            if kind in exports.LAYER_KINDS:
                requested = exports.layer_list(args.layers) or None
            else:
                notes.append(f"--layers {args.layers[:80]} does not apply to --kind {kind}; it was ignored.")
        for flag, kinds in (("include_dnp", ("pos", "fab")), ("per_sheet", ("sch-pdf",))):
            if getattr(args, flag) and kind not in kinds:
                notes.append(f"--{flag.replace('_', '-')} applies to --kind {' and '.join(kinds)}; it was ignored for {kind}.")
        if args.preset != "generic" and kind != "fab":
            notes.append(f"--preset applies to --kind fab; it was ignored for {kind}.")
    if operation == "diff" and not (args.against or args.against_rev):
        return _refused(operation, run_id, "usage", "diff needs the other revision: --against FILE|FOLDER or --against-rev REV.")
    needs = _needs(operation, kind)
    try:
        named, chosen = project.resolve_named(cwd, named)
        if chosen:
            chosen_notes.append(chosen)
        if not named.is_file():
            raise project.ProjectError(f"'{workspace.relative(cwd, named)}' does not exist or is not a file.")
        loaded = project.load(cwd, named, needs)
        if operation in ("inspect", "review-report", "diff", "jobset") and loaded.schematic is None and loaded.board is None:
            raise project.ProjectError(f"The project '{loaded.folder_rel}/{loaded.name}' has neither a schematic nor a board.")
    except project.ProjectError as error:
        return _refused(operation, run_id, "project", str(error))
    except (OSError, ValueError, RecursionError) as error:
        return _refused(operation, run_id, "project", f"The project cannot be read: {type(error).__name__}: {str(error)[:300]}")
    variant = getattr(args, "variant", None)
    if variant and variant not in loaded.variant_names:
        notes.append(f"The project defines no variant '{variant[:60]}' (variants: {', '.join(loaded.variant_names) or 'none'}); the default variant was used.")
        variant = None
    jobset_file: Path | None = None
    jobset_data: dict[str, Any] | None = None
    if operation == "jobset":
        try:
            if args.jobset:
                jobset_file = workspace.regular_file(cwd, args.jobset, "--jobset", spelled)
            else:
                found = sorted(loaded.folder.glob("*.kicad_jobset"))
                if not found:
                    raise workspace.PathRefused(f"The project folder '{loaded.folder_rel}' holds no .kicad_jobset file; name one with --jobset.")
                jobset_file = found[0]
                if len(found) > 1:
                    chosen_notes.append(f"No --jobset: kicad-tool ran '{found[0].name}' (also there: {', '.join(item.name for item in found[1:])[:200]}).")
            jobset_data = jobset.load(jobset_file)
        except workspace.PathRefused as error:
            return _refused(operation, run_id, "path", str(error))
        except (OSError, ValueError, TypeError) as error:
            return _refused(operation, run_id, "project", f"The jobset cannot be read: {str(error)[:300]}")
    found_kicad: discovery.Kicad | None = None
    try:
        found_kicad = discovery.find_kicad()
    except discovery.KicadMissing as error:
        if operation != "inspect":
            return _refused(operation, run_id, "kicad", str(error))
        notes.append(
            f"{error} inspect ran without KiCad: the hierarchy, instances, variants and board facts come from the "
            "files; nets and KiCad's board dimensions and counts need KiCad 10."
        )
    try:
        base = None
        if found_kicad is not None and found_kicad.flatpak:  # A Flatpak KiCad has its own /tmp; a folder in the home folder is shared.
            base = Path.home() / ".cache" / "kicad-tool"
            base.mkdir(parents=True, exist_ok=True)
        work = Path(tempfile.mkdtemp(prefix="kicad-tool-", dir=base))
    except OSError as error:
        return _failed(operation, run_id, "output", f"No temporary work folder could be created: {error.strerror or error}.")
    try:
        copy, out = work / "project", work / "out"
        out.mkdir()
        loaded.materialize(copy)
        run = operations.Run(loaded, found_kicad, copy, out, workspace.relative(cwd, run_dir), variant)
        other: operations.Run | None = None
        against = ""
        if operation == "diff":
            try:
                if args.against_rev:
                    other_named = _git_revision(cwd, named, args.against_rev, work)
                    against = f"git revision {args.against_rev}"
                    other_cwd = work / "revision"
                else:
                    other_named, _ = project.resolve_named(cwd, workspace.confined(cwd, args.against, "--against", spelled))
                    against = workspace.relative(cwd, other_named)
                    other_cwd = cwd
                other_project = project.load(other_cwd, other_named, needs)
            except (project.ProjectError, workspace.PathRefused) as error:
                shutil.rmtree(work, ignore_errors=True)
                return _refused(operation, run_id, "project", str(error))
            (work / "other").mkdir()
            other_project.materialize(work / "other" / "project")
            (work / "other" / "out").mkdir()
            other = operations.Run(other_project, found_kicad, work / "other" / "project", work / "other" / "out", run.run_rel, variant)
        if operation == "inspect":
            summary = operations.inspect(run)
        elif operation == "erc":
            summary = operations.erc(run)
        elif operation == "drc":
            summary = operations.drc(run, args.refill)
        elif operation == "bom":
            summary = operations.bom_operation(run, exports.layer_list(args.fields) if args.fields else [])
        elif operation == "netlist":
            summary = operations.netlist_operation(run)
        elif operation == "export":
            assert kind is not None
            summary = operations.export(run, kind, requested, args.include_dnp, args.per_sheet, args.preset)
        elif operation == "pinmap":
            summary = operations.pinmap_operation(run, exports.layer_list(args.ref) if args.ref else [], not args.no_header)
        elif operation == "diff":
            assert other is not None
            summary = operations.diff_operation(run, other, against)
        elif operation == "jobset":
            assert jobset_file is not None and jobset_data is not None
            summary = operations.jobset_operation(run, jobset_file, jobset_data, args.output)
        else:
            summary = operations.review_report(run, args.refill)
        loaded.verify()
        result = document.base(operation, run_id, started)
        result.update(
            {
                "finished": document.stamp(document.now()),
                "kicad": {"executable": str(found_kicad.executable), "version": found_kicad.version} if found_kicad else None,
                "project": {"folder": loaded.folder_rel, "name": loaded.name, "files": [source.entry() for source in loaded.files]},
                "summary": summary,
                "warnings": [*notes, *loaded.warnings, *run.warnings],
                "assumptions": [*chosen_notes, *loaded.assumptions, *run.assumptions],
                "limits": run.limits,
                "result": f"{run.run_rel}/result.json",
                "report": f"{run.run_rel}/report.md",
            }
        )
        if loaded.libraries:
            result["libraries"] = loaded.libraries
        files: list[tuple[str, Path | bytes, str]] = [(name, path, kind_) for path, name, kind_ in run.keeps]
        report = review.markdown(result).encode("utf-8")
        files.append(("report.md", report, "report-markdown"))
        result["artifacts"] = [
            *[{"path": f"{run.run_rel}/{name}", "kind": kind_, "bytes": (data.stat().st_size if isinstance(data, Path) else len(data))} for name, data, kind_ in files],
        ]
        stored = (document.dumps(result, indent=2) + "\n").encode("utf-8")
        files.append(("result.json", stored, "result-json"))
        result["artifacts"] = _write_run(cwd, results_dir, run_id, files)
        _emit(document.printed(result))
        return 0
    except kicad.RunFailure as error:
        return _failed(operation, run_id, "run", str(error))
    except project.SourceChanged as error:
        return _failed(operation, run_id, "source", str(error))
    except OutputFailure as error:
        return _failed(operation, run_id, "output", str(error))
    except OSError as error:
        return _failed(operation, run_id, "output", f"The work folder could not be used: {error.strerror or error}.")
    except Exception as error:  # noqa: BLE001 - a run ends in a document, never in a traceback.
        return _failed(operation, run_id, "run", f"kicad-tool could not complete the run: {type(error).__name__}: {str(error)[:300]}")
    finally:
        shutil.rmtree(work, ignore_errors=True)
