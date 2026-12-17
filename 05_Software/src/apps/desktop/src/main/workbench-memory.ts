import type { WorkbenchService } from "@vera/core";
import {
  type MemoryNote,
  type MemoryNoteMetadata,
  type Request,
  type Response,
  veraError,
} from "@vera/shared";

type Scope = Pick<Request<"workbench.memory.get">, "workbenchId" | "indexLease">;

/** Provides Desktop note management independently of the agent memory preference. */
export function workbenchMemory(
  current: () => WorkbenchService,
  mask: (id: string, text: string) => string,
  containsSecret: (value: unknown) => boolean,
  reset: (expectedCount: number) => number,
) {
  function owner({ workbenchId, indexLease }: Scope) {
    const service = current();
    const snapshot = service.getSnapshot();
    if (snapshot.config.id !== workbenchId || snapshot.indexLease !== indexLease) throw veraError("CONFLICT");
    return service;
  }
  function required(service: WorkbenchService, id: string) {
    const note = service.memoryNotes().get(id);
    if (!note) throw veraError("NOT_FOUND");
    return note;
  }
  function project(id: string, note: MemoryNote): Response<"workbench.memory.get"> {
    const title = mask(id, note.title);
    const body = mask(id, note.body);
    const tags = note.tags.map((tag) => mask(id, tag));
    const redacted =
      title !== note.title || body !== note.body || tags.some((tag, i) => tag !== note.tags[i]);
    return { ...note, title, body, tags, redacted };
  }
  return {
    "workbench.memory.list": (
      request: Request<"workbench.memory.list">,
    ): Response<"workbench.memory.list"> => {
      const { workbenchId, query, page } = request;
      const service = owner(request);
      if (containsSecret(query)) throw veraError("DENIED");
      const repo = service.memoryNotes();
      const { items, total } = query ? repo.search(query, page) : repo.list(page);
      return {
        total,
        totalNotes: query ? repo.count() : total,
        items: items.map(({ excerpt: _excerpt, ...note }: MemoryNoteMetadata & { excerpt?: string }) => ({
          ...note,
          title: mask(workbenchId, note.title),
          tags: note.tags.map((tag) => mask(workbenchId, tag)),
        })),
      };
    },
    "workbench.memory.get": (request: Request<"workbench.memory.get">) =>
      project(request.workbenchId, required(owner(request), request.noteId)),
    "workbench.memory.update": (request: Request<"workbench.memory.update">) => {
      const service = owner(request);
      if (containsSecret(request.draft)) throw veraError("DENIED");
      if (project(request.workbenchId, required(service, request.noteId)).redacted) throw veraError("DENIED");
      const note = service.memoryNotes().update(request.noteId, request.revision, request.draft, {
        kind: "user",
      });
      return project(request.workbenchId, note);
    },
    "workbench.memory.delete": (request: Request<"workbench.memory.delete">) => {
      owner(request).memoryNotes().delete(request.noteId, request.revision);
      return {};
    },
    "workbench.memory.reset": (request: Request<"workbench.memory.reset">) => {
      owner(request);
      return { deleted: reset(request.expectedCount) };
    },
    "workbench.memory.source": (request: Request<"workbench.memory.source">) => {
      const service = owner(request);
      const source = required(service, request.noteId).source;
      return source &&
        service.getDatabase().prepare("SELECT 1 FROM sessions WHERE id=?").get(source.sessionId)
        ? { sessionId: source.sessionId }
        : null;
    },
  };
}
