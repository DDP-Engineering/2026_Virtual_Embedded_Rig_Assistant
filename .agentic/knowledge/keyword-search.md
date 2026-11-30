# Persisted keyword retrieval

## Routing

Select for word/identifier fragment indexes, lexical rank and persisted chunk
candidates. Start at core knowledge/keyword.ts and storage/schema.ts.
[Storage](workbench-storage.md) owns schema initialization; [ingest](knowledge-ingest.md)
owns publication; [extraction](document-extraction.md) owns text/locators.

## Purpose and boundaries

Core supplies synchronous persisted lexical candidates for subsequent search
composition. SQLite triggers maintain both indexes in the chunk transaction.
The workbench owns database lifetime and the processor/ingester owns chunk content.
The repository records a keyword revision when searchable source content changes.
Rebuilding vectors and adjusting chunk boundaries for the same extraction preserves
that revision. DocumentKnowledge snapshots candidates before asynchronous verification.

## Public interface

KeywordSearch(db).search(query, filter?, limit=50) takes a path predicate or document ID list, resolves it to
indexed document IDs inside the SQL query before candidate limits, and returns KeywordCandidate rows: id, docId,
ordinal, path, typed locator, full text, best available raw bm25 and one-based rank.
Empty/punctuation queries return []. Only the current database schema is supported.

## Invariants

- The current schema creates external-content chunks_fts with unicode61 remove_diacritics2
  and underscore tokens, plus chunks_tri with trigram. Insert/update/delete triggers own all FTS writes, including FK cascades.
- Word queries use quoted literal Unicode letter/number/mark/underscore terms
  joined with OR through bound MATCH parameters. FTS operators are literal terms.
- Trigram terms have3+ Unicode codepoints and an ASCII digit or underscore, or are all
  capitals (MODER finds GPIOx_MODER). Each list sorts ascending bm25 then numeric id, capped at
  max(50, limit); search ranking passes its k. Fragment results
  invoke RRF60 of word/trigram lists; union sorts descending score then numeric
  id, deduplicated and capped at max(50, limit). Ordinary words retain bm25 order.
- Search joins current chunks/documents and parses stored locators; no filesystem
  reads or dev-script imports. Calls are synchronous on the owned connection.

## Change map

| Change | Start | Proof |
|---|---|---|
| rank/literal terms/locator output | keyword.ts | keyword.test.ts |
| persistent index and lifecycle | schema.ts, DocumentsRepository | keyword-schema.test.ts, ingest.test.ts |

## Key behaviors

- REQ-DATA-6c9447cb — atomic synchronized indexes.
- REQ-FUNC-463b6c91 — deterministic word/fragment candidates and locators.

## Architecture

```mermaid
flowchart LR
  Ingester --> DocumentsRepository
  DocumentsRepository --> Chunks[(chunks / documents)]
  Chunks --> Triggers
  Triggers --> FTS[(word / trigram indexes)]
  KeywordSearch --> FTS
  KeywordSearch --> Chunks
  KeywordSearch --> Candidates[ranked candidates with locators]
```

## Files

- 05_Software/src/libraries/core/src/knowledge/{keyword.ts,keyword.test.ts}
- 05_Software/src/libraries/core/src/storage/{schema.ts,keyword-schema.test.ts}
- 05_Software/src/libraries/core/src/storage/repos/documents.ts
- 05_Software/src/libraries/core/src/knowledge/ingest.test.ts
