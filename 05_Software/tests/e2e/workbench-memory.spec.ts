import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect, type Page, test } from "@playwright/test";
import type { Channel, Request, Response, VeraBridge } from "@vera/shared";
import { acquireGuard } from "../../src/libraries/core/src/workbench/guard.js";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";

async function call<C extends Channel>(page: Page, name: C, request: Request<C>): Promise<Response<C>> {
  const result = await page.evaluate(
    async ([channel, payload]) => {
      try {
        const { vera } = window as unknown as { vera: VeraBridge };
        return { value: await vera.invoke(channel as C, payload as Request<C>) };
      } catch (error) {
        return { error };
      }
    },
    [name, request] as const,
  );
  if ("error" in result) throw result.error;
  return result.value as Response<C>;
}

test("Desktop controls workbench memory and confirms notes that survive a restart", async () => {
  test.setTimeout(180_000);
  const root = await mkdtemp(join(tmpdir(), "vera-workbench-memory-"));
  const folder = join(root, "bench");
  const scripts = join(root, "replay");
  await Promise.all([mkdir(folder), mkdir(scripts)]);
  const title = "Bench current limit";
  const original = "Power the fixture with a limit of 120 mA.";
  const updatedByAgent = "Power the fixture with a limit of 150 mA.";
  await Promise.all(
    [
      [
        "remember",
        { name: "memory_save", args: { kind: "create", draft: { title, body: original, tags: ["power"] } } },
      ],
      ["recall", { name: "memory_search", args: { query: "fixture" } }],
    ].map(([file, tool]) =>
      writeFile(
        join(scripts, `${file}.jsonl`),
        [JSON.stringify({ toolCalls: [tool] }), JSON.stringify({ text: "Memory step completed." })].join(
          "\n",
        ),
      ),
    ),
  );
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  env.VERA_TEST_DIALOG_PATH = folder;
  env.VERA_REPLAY_DIR = scripts;
  delete env.ELECTRON_RUN_AS_NODE;
  const launch = async () => {
    const app = await _electron.launch({
      executablePath: resolve(
        "node_modules/electron/dist",
        process.platform === "win32" ? "electron.exe" : "electron",
      ),
      args: [
        env.VERA_BUILD_ROOT ? resolve(env.VERA_BUILD_ROOT, "main/index.js") : resolve("src/apps/desktop"),
        `--user-data-dir=${join(root, "profile")}`,
      ],
      env,
    });
    await installNetworkGuard(app);
    return app;
  };
  let app = await launch();
  let release: Awaited<ReturnType<typeof acquireGuard>>;
  try {
    let page = await app.firstWindow();
    await call(page, "app.settings.update", { language: "en" });
    await page.locator('[data-i18n="nav.welcome"]').click();
    await page.locator('[data-action="choose-create"]').click();
    await page.locator("#workbench-name").fill("Memory fixture");
    await page.locator('[data-action="create-workbench"]').click();
    await expect(page.locator('[data-session][aria-current="page"]')).toBeVisible();
    const scope = async () => {
      const { config, indexLease } = await call(page, "workbench.config.get", {});
      return { workbenchId: config.id, indexLease };
    };
    const initial = await scope();
    const overview = () =>
      page.locator(`[data-workbench-entry="${initial.workbenchId}"] .workbench-group-name`).click();
    const edit = async () => {
      await overview();
      await page.locator('[data-action="edit-workbench-overview"]').click();
      await page.locator('[data-project-section="agent"]').click();
    };
    const preference = () =>
      page
        .getByRole("region", { name: "Memory", exact: true })
        .getByRole("combobox", { name: "Agent memory" });
    const reset = () => page.getByRole("button", { name: "Delete all memory notes", exact: true });
    const savePreference = async () => {
      await page.locator("[data-project-save]").click();
      await expect(page.locator(".workbench-editor")).toHaveCount(0);
    };
    await edit();
    await expect(preference().locator("option:checked")).toHaveText("Use app setting (Off)");
    await expect(reset()).toBeDisabled();
    await preference().selectOption("on");
    await page.locator("[data-project-cancel]").click();
    await edit();
    await expect(preference()).toHaveValue("inherit");
    await page.locator("[data-project-cancel]").click();
    await page.locator('[data-i18n="nav.settings"]').click();
    await page.locator("#settings-tab-data").click();
    const global = page.getByRole("switch", { name: "Enable agent memory by default" });
    await expect(global).not.toBeChecked();
    await global.check();
    await page.locator("[data-settings-cancel]").click();
    await expect(global).not.toBeChecked();
    await global.check();
    await page.locator("[data-settings-save]").click();
    await expect
      .poll(async () => (await call(page, "app.settings.get", {})).settings.memoryEnabled)
      .toBe(true);
    await expect(page.locator("[data-settings-save]")).toBeDisabled();
    await page.locator('[data-action="leave-settings"]').click();
    await edit();
    await expect(preference().locator("option:checked")).toHaveText("Use app setting (On)");
    await preference().selectOption("off");
    await savePreference();
    await edit();
    await expect(preference()).toHaveValue("off");
    await preference().selectOption("on");
    await savePreference();
    await edit();
    await expect(preference()).toHaveValue("on");
    await preference().selectOption("inherit");
    await savePreference();
    const { id: origin } = await call(page, "session.create", {
      workbenchId: initial.workbenchId,
      modelRef: "replay/remember",
      mode: "auto-edit",
    });
    await page.reload();
    await page.locator(`[data-session="${origin}"]`).click();
    const proposal = () => page.getByRole("region", { name: "Memory proposal" });
    await call(page, "session.send", { sessionId: origin, text: "Propose a memory note." });
    await expect(proposal().getByText(original)).toBeVisible();
    await proposal().getByRole("button", { name: "Reject" }).click();
    await expect
      .poll(async () => (await call(page, "session.get", { sessionId: origin })).snapshot.status)
      .toBe("idle");
    // The card belongs to its turn and leaves when the turn ends (F4 of the 2026-12-18 review).
    await expect(proposal()).toHaveCount(0);
    expect(await call(page, "workbench.memory.list", await scope())).toEqual({
      items: [],
      total: 0,
      totalNotes: 0,
    });
    await call(page, "session.send", { sessionId: origin, text: "Propose the note again." });
    await expect(proposal().getByText(original)).toBeVisible();
    await proposal().getByRole("button", { name: "Save note" }).click();
    await expect
      .poll(async () => (await call(page, "session.get", { sessionId: origin })).snapshot.status)
      .toBe("idle");
    // The card belongs to its turn and leaves when the turn ends (F4 of the 2026-12-18 review).
    await expect(proposal()).toHaveCount(0);
    const stored = (await call(page, "workbench.memory.list", await scope())).items[0];
    if (!stored) throw Error("Approved note missing");
    await writeFile(
      join(scripts, "revise.jsonl"),
      [
        JSON.stringify({
          toolCalls: [
            {
              name: "memory_save",
              args: {
                kind: "update",
                noteId: stored.id,
                revision: stored.revision,
                draft: { title, body: updatedByAgent, tags: ["power"] },
              },
            },
          ],
        }),
        JSON.stringify({ text: "Memory revision completed." }),
      ].join("\n"),
    );
    const { id: revisionSource } = await call(page, "session.create", {
      workbenchId: initial.workbenchId,
      modelRef: "replay/revise",
      mode: "auto-edit",
    });
    await page.reload();
    await page.locator(`[data-session="${revisionSource}"]`).click();
    await call(page, "session.send", { sessionId: revisionSource, text: "Propose a revision." });
    await expect(proposal().getByRole("heading", { name: "Current note" })).toBeVisible();
    await expect(proposal().getByRole("heading", { name: "Proposed note" })).toBeVisible();
    await expect(proposal().getByText(original)).toBeVisible();
    await expect(proposal().getByText(updatedByAgent)).toBeVisible();
    await proposal().getByRole("button", { name: "Save note" }).focus();
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => (await call(page, "session.get", { sessionId: revisionSource })).snapshot.status)
      .toBe("idle");
    // The card belongs to its turn and leaves when the turn ends (F4 of the 2026-12-18 review).
    await expect(proposal()).toHaveCount(0);
    expect(await outboundAttempts(app)).toEqual([]);
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await overview();
    const reopened = await scope();
    expect(reopened.workbenchId).toBe(initial.workbenchId);
    expect((await call(page, "app.settings.get", {})).settings.memoryEnabled).toBe(true);
    const other = await call(page, "session.create", {
      workbenchId: initial.workbenchId,
      modelRef: "replay/recall",
      mode: "read-only",
    });
    await call(page, "session.send", { sessionId: other.id, text: "Find the fixture note." });
    await expect
      .poll(async () => {
        const { snapshot } = await call(page, "session.get", { sessionId: other.id });
        const tool = snapshot.items.find((item) => item.kind === "tool" && item.name === "memory_search");
        return JSON.stringify(tool ?? { status: snapshot.status, items: snapshot.items });
      })
      .toContain(title);
    await edit();
    const noteRow = () => page.getByRole("button", { name: title, exact: true });
    await noteRow().click();
    await expect(page.getByText(updatedByAgent)).toBeVisible();
    await page.getByRole("button", { name: "Open source chat" }).click();
    await expect(page.locator(`[data-session="${revisionSource}"][aria-current="page"]`)).toBeVisible();
    await expect(proposal()).toHaveCount(0);
    await edit();
    await noteRow().click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const noteBody = page.getByRole("textbox", { name: "Note", exact: true });
    await expect(noteBody).toHaveValue(updatedByAgent);
    const note = (await call(page, "workbench.memory.list", reopened)).items[0];
    if (!note) throw Error("Approved note missing");
    const editRequest = {
      ...reopened,
      noteId: note.id,
      revision: note.revision,
      draft: { title, body: "Latest before edit", tags: [] },
    };
    const wrongOwner = { workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", indexLease: reopened.indexLease };
    await expect(
      call(page, "workbench.memory.get", { ...wrongOwner, noteId: note.id }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      call(page, "workbench.memory.update", { ...editRequest, ...wrongOwner }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await call(page, "workbench.memory.get", { ...reopened, noteId: note.id })).toMatchObject({
      body: updatedByAgent,
      revision: note.revision,
    });
    await call(page, "workbench.memory.update", editRequest);
    await noteBody.fill("Retain my draft");
    await page.locator(".memory-note-form").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("This note changed.");
    await expect(noteBody).toHaveValue("Retain my draft");
    await page.getByRole("button", { name: "Reload note" }).click();
    await expect(noteBody).toHaveValue("Latest before edit");
    await noteBody.fill("Use a refreshed current setting.");
    await page.locator(".memory-note-form").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Use a refreshed current setting.")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search notes" }).fill("refreshed");
    await page.locator(".memory-search").getByRole("button", { name: "Search" }).click();
    await expect(page.getByRole("button", { name: /Bench current limit/ })).toBeVisible();
    await call(page, "session.delete", { sessionId: revisionSource });
    await page.getByRole("button", { name: "Open source chat" }).click();
    await expect(page.getByText("Source chat unavailable.")).toBeVisible();
    await call(page, "workbench.close", {});
    await release?.();
    release = await acquireGuard(await realpath(folder));
    if (!release) throw Error("Expected to lock the test workbench");
    await writeFile(
      join(folder, ".vera/lock"),
      JSON.stringify({ pid: process.pid, app: "0.0.0", since: "2026-10-11T00:00:00Z" }),
    );
    await page.reload();
    await edit();
    const locked = await scope();
    expect(locked.indexLease).not.toBe(reopened.indexLease);
    await expect(call(page, "workbench.memory.get", { ...reopened, noteId: note.id })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(call(page, "workbench.memory.update", editRequest)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await noteRow().click();
    await expect(page.getByText("Use a refreshed current setting.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();
    await expect(reset()).toBeDisabled();
    await expect(
      call(page, "workbench.memory.reset", { ...reopened, expectedCount: 1 }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(call(page, "workbench.memory.reset", { ...locked, expectedCount: 1 })).rejects.toMatchObject(
      {
        code: "DENIED",
      },
    );
    await call(page, "workbench.close", {});
    await release();
    release = undefined;
    await rm(join(folder, ".vera/lock"), { force: true });
    await page.reload();
    await edit();
    await noteRow().click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("No saved notes.")).toBeVisible();
    const after = await scope();
    expect(await call(page, "workbench.memory.list", { ...after, query: "refreshed" })).toEqual({
      items: [],
      total: 0,
      totalNotes: 0,
    });
    await expect(call(page, "workbench.memory.get", { ...after, noteId: note.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(reset()).toBeDisabled();
    await page.locator("[data-project-cancel]").click();
    await page.locator(`[data-session="${origin}"]`).click();
    await call(page, "session.send", { sessionId: origin, text: "Save a note before reset." });
    await expect(proposal().getByRole("button", { name: "Save note" })).toBeVisible();
    await proposal().getByRole("button", { name: "Save note" }).click();
    await expect
      .poll(async () => (await call(page, "session.get", { sessionId: origin })).snapshot.status)
      .toBe("idle");
    await edit();
    await preference().selectOption("off");
    await savePreference();
    await edit();
    await expect(preference()).toHaveValue("off");
    await expect(reset()).toBeEnabled();
    await preference().selectOption("inherit");
    await savePreference();
    await page.locator(`[data-session="${origin}"]`).click();
    await call(page, "session.send", { sessionId: origin, text: "Propose another note before reset." });
    await expect(proposal().getByRole("button", { name: "Save note" })).toBeVisible();
    const originScope = { workbenchId: initial.workbenchId, sessionId: origin };
    const pending = await call(page, "session.memory.pending", originScope);
    if (!pending) throw Error("Missing reset fixture proposal");
    await edit();
    await page.getByRole("searchbox", { name: "Search notes" }).fill("unmatched");
    await page.locator(".memory-search").getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("No notes match your search.")).toBeVisible();
    await reset().click();
    const confirmation = page.getByRole("dialog", { name: "Delete all memory notes" });
    await expect(confirmation).toContainText("all saved notes in this workbench (1)");
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    expect((await call(page, "workbench.memory.list", after)).totalNotes).toBe(1);
    expect((await call(page, "session.memory.pending", originScope))?.proposalId).toBe(pending.proposalId);
    await reset().click();
    await confirmation.getByRole("button", { name: "Delete all memory notes" }).click();
    await expect(page.getByText("No saved notes.")).toBeVisible();
    await expect(reset()).toBeDisabled();
    await expect(
      call(page, "session.memory.decide", {
        ...originScope,
        proposalId: pending.proposalId,
        decision: "approve",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await page.locator("[data-project-cancel]").click();
    await page.locator(`[data-session="${origin}"]`).click();
    // The reset ended the waiting proposal and with it its turn, so the card has left (F4).
    await expect
      .poll(async () => (await call(page, "session.get", { sessionId: origin })).snapshot.status)
      .toBe("idle");
    await expect(proposal()).toHaveCount(0);
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await app.close().catch(() => undefined);
    await release?.();
    await rm(root, { recursive: true, force: true });
  }
});
