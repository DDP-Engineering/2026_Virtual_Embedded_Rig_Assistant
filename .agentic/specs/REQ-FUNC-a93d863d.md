# Background ingest contract

The workbench owns one chokidar watcher and one serialized ingest queue while it
has writable storage. The watcher registers the literal prefixes of the include
patterns, .vera/workbench.yaml, .vera/.veraignore and, with docs.gitignore on, the .gitignore files that apply; only root-wide patterns watch the root; permanent ignored segments and links are excluded. Each
batch reconciles docs.include minus docs.exclude through confined discovery after
a trailing debounce of the resolved Indexing pause (application setting, default 1000 ms, REQ-FUNC-2fba7b9c). Config saves request reconciliation. Reopen also
reconciles stale persisted paths. Empty include means an empty selection.
File-event admission matches the same picomatch engine as tinyglobby, so writes
outside selection cannot reset document debounce. Policy edits refresh admission.
One shared normalization expands directory selectors and folds single-negated
includes into exclusions, following pinned tinyglobby semantics; discovery disables
its second expansion and consumes these same positive patterns/exclusions.
Manual reindex is admitted by the lifecycle queue and awaits ingest completion
outside that queue, allowing close/switch to abort its processor.

Eligible ordinary files are hashed with SHA-256 using bounded asynchronous reads.
An unchanged indexed, needs_ocr or unsupported record is skipped. A pending record is processed
when a processor is supplied; a failed record is tried once per opened workbench and on the retry of failed documents. Changed content invalidates derived rows before becoming pending. A file that changed in
two attempts in a row stays pending until it was unchanged for 30 s (REQ-REL-f5bf9b57). PDF
and office limit is docs.maxFileMB (100 MiB when unset, at most 500) and the Markdown, HTML and text limit
is the resolved Maximum text file size (20 MiB by default, at most 64), inclusive (REQ-FUNC-133f57ee); later checks accept
up to those largest values (REQ-FUNC-486d6a86). Larger files become unsupported with stable reason
codes. Files outside the document type set (.pdf .docx .odt .pptx .odp .xlsx .ods .md
.markdown .html .htm .txt .csv .tsv) are not selected, read or recorded, and stored rows of such
paths are removed on reconciliation (TASK-e5310cdb). Errors become failed with a scrubbed code, never raw
filesystem exception text. The existing first8KiB binary classifier makes
binary text inputs unsupported with BINARY; PDF bytes remain opaque to ingest.

Supported inputs are classified pdf, markdown, html, text (.txt, .csv, .tsv) or the office document/presentation/spreadsheet kinds. The processor seam
receives path/kind/hash and AbortSignal, and returns indexed, failed, unsupported
or needs_ocr plus optional pages/reason. The initial composition leaves supported
inputs pending until a processor is supplied. No extraction/search result is
invented. Close stops admission, aborts processing, closes the watcher and drains
the queue before lock/database disposal; synchronous mutations recheck ownership.

docs.reindex takes an optional workbenchId and failedOnly flag and has a strict empty
response; it clears derived rows and documents in its queue, then rebuilds the current
selection. failedOnly retries failed documents only, keeping unchanged successful rows. index.document has
path and document (null for removal); index.progress has pending/done/failed safe
integer batch counters. Observers cannot roll back storage. Deletion and content
invalidation delete the embeddings of the document's chunks, then the chunks, whose triggers remove the
FTS rows, then the extraction, in one transaction.

Validation uses real FS watcher and SQLite integration, size/error/hash cases,
reindex/deletion with synthetic downstream tables, config/ignore/link boundaries,
ownership loss, close/switch, and strict shared IPC/event schemas on Windows and
native Ubuntu. No extraction, FTS creation, embedding, retrieval, or Docs UI is
part of this contract.
