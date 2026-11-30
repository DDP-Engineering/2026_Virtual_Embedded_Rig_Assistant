# Local workbench retrieval

Local CPU inference uses the workbench's registered embedding model (BGE by default): 384
L2-normalized float32 values, passage batches of 32, cosine top50 with numeric chunk-id ties and
one-based RRF60 for hybrid. KeywordSearch supplies persisted top50 lexical rows; the Ingester owns
source/abort/lock checks and a single atomic publication transaction; the processor retains full
extraction in a verified content-addressed cache.

Search defaults to the workbench retrieval settings, else hybrid/k8; k1..20, query 1..1000. pathGlob is validated with the file-tool
glob policy and filters candidates before top50 ranking. Results carry exact
chunk locator/ref, snippet<=300 UTF16 characters and finite score. An unsettled
index without published chunks suggests grep. Empty/punctuation lexical queries
return empty candidates. Search-time coverage, bounded revision conflicts and local
keyword fallback follow [the retrieval metadata contract](REQ-FUNC-b5c2fe1e.md).

The workbench selects the model for indexing, semantic query encoding and vector lookup.
Model identity covers model/revision/dtype, the embedding descriptor and its pinned files.
Intake counts full prefixes and special tokens with the configured tokenizer, rejecting
inputs>=512 before inference. Model changes cause unchanged indexed documents
to be reprocessed; replacement commits chunks, extraction and vectors together.
A database with any schema_version other than 1 is invalid and does not open.
Tools never write SQL schema changes.

read_doc selects PDF page/pageEnd, presentation slides through page/pageEnd,
Markdown/HTML/document/spreadsheet heading slug or text lineStart/lineEnd. Families
cannot mix; bounds are positive integers within the extracted source. Defaults: PDF
page1, text lines1..end, heading documents first section. It verifies confined current
source hash before returning persisted full extraction. Return complete locator units
up to12000 characters; reduce page/line ranges to fit and report the actual ref. A
single heading section, page, slide or line over the budget is returned in consecutive
`part`s that each cite the whole unit (see [document search](../knowledge/document-search.md)).
Issued references are validated against the current source and extraction bounds.

CLI index opens an owned writable workbench, awaits reindex and reports status;
search opens through the same lock policy and searches the current snapshot.
Both close workbench and worker resources on all exits. eval:retrieval uses
production storage/rank/search/embedding paths over the frozen ordered demo corpus,
raw questions and expected locators, reports all three modes and gates hybrid recall@5
at 0.85 overall (24/28), 0.95 English (14/14) and 0.75 Romanian (11/14). Each run writes
`evaluation-outputs/retrieval/<date>_<time>_<platform>_demo-board_<model>/run.json` and
`report.html`.
