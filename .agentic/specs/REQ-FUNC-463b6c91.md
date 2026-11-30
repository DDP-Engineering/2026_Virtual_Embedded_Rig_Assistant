# Persisted keyword search

The workbench schema (schema_version 1) contains external-content chunks_fts
(unicode61 remove_diacritics 2, underscore token character) and chunks_tri
(trigram), created with the database. SQLite triggers synchronize both with
chunk insert/update/delete. There is no migration or backfill.

DocumentsRepository deletes chunks once; triggers own FTS removal, including
document FK cascades. Derived embedding cleanup remains repository-owned.
Replacement and explicit derived cleanup/removal are transactions; ingest's
outer transaction also publishes metadata atomically.

KeywordSearch.search(query, filter?, limit?) returns ranked candidates with id, docId,
ordinal, path, typed locator, complete chunk text, bm25 and one-based rank.
Tokenize query into Unicode letters/numbers/underscore (including combining
marks attached to tokens), quote literals and OR terms; punctuation alone yields
an empty list. MATCH is bound as a parameter; query syntax is never executed.
Word candidates rank by ascending bm25 then numeric chunk id. Trigram candidates
use terms of at least three Unicode code points containing an ASCII digit or
underscore, or made only of capital letters, ranked by ascending bm25 then id.
Each list is capped at max(50, limit). An optional path predicate or document ID
list is resolved to indexed document IDs and applied in the MATCH query before
the cap. When fragments exist, combine these two lists with RRF60 (one-based ranks,
deduplicated ids, descending score then numeric id) and cap the union at max(50, limit).
Without fragments preserve word
bm25 order. bm25 is the best available raw lexical score; rank is the downstream
fusion interface. Search is a synchronous read of persisted indexed chunks and
their document paths/locators. Read-only snapshots query the same persisted
indexes.

Embeddings, semantic/hybrid services, snippets, refs/tools/CLI/UI and retrieval
gates are outside this contract.
