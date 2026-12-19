import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { chatHtmlConfirmation, openChatFile } from "./chat-file-action.js";

it("opens scoped workbench and additional reports only after confirmation and revalidation", async () => {
  const fixture = await realpath(await mkdtemp(join(tmpdir(), "vera-chat-file-")));
  const root = join(fixture, "workbench");
  const additional = join(fixture, "approved");
  const outside = join(fixture, "outside");
  const protectedRoot = join(additional, "profile");
  try {
    for (const folder of [root, additional, outside, protectedRoot, join(root, ".vera")])
      await mkdir(folder, { recursive: true });
    const report = join(additional, "report #1.html");
    await writeFile(report, "<h1>Initial report</h1>");
    await writeFile(join(root, "manual.pdf"), "manual");
    await writeFile(join(root, "program.exe"), "program");
    await writeFile(join(outside, "private.html"), "private");
    await writeFile(join(protectedRoot, "secret.html"), "profile");
    await writeFile(join(root, ".vera", "secret.html"), "metadata");
    await writeFile(join(root, "ignored.html"), "ignored");
    await writeFile(join(root, ".vera", ".veraignore"), "ignored.html\n");
    await symlink(outside, join(additional, "redirect"), process.platform === "win32" ? "junction" : "dir");
    let grants = [additional];
    const open = vi.fn(async () => "");
    const reveal = vi.fn();
    const confirm = vi.fn(async (_path: string) => false);
    const host = { scope: () => ({ root, grants }), protectedRoots: [protectedRoot], open, reveal, confirm };
    await openChatFile("manual.pdf", host);
    expect(open).toHaveBeenCalledExactlyOnceWith(await realpath(join(root, "manual.pdf")));
    open.mockClear();
    await openChatFile("program.exe", host);
    expect(reveal).toHaveBeenCalledExactlyOnceWith(await realpath(join(root, "program.exe")));
    await openChatFile(report, host);
    expect(confirm).toHaveBeenCalledExactlyOnceWith(await realpath(report));
    expect(open).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    await openChatFile(report, host);
    expect(open).toHaveBeenCalledExactlyOnceWith(await realpath(report));
    open.mockClear();
    confirm.mockClear();
    for (const path of [
      join(outside, "private.html"),
      join(protectedRoot, "secret.html"),
      join(additional, "redirect", "private.html"),
      "ignored.html",
      ".vera/secret.html",
      "../outside/private.html",
      "//server/private.html",
      "\\\\?\\D:\\report.html",
    ])
      await expect(openChatFile(path, host), path).rejects.toMatchObject({ code: "DENIED" });
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockImplementationOnce(async () => {
      grants = [];
      return true;
    });
    await expect(openChatFile(report, host)).rejects.toMatchObject({ code: "CONFLICT" });
    grants = [additional];
    confirm.mockImplementationOnce(async () => {
      await writeFile(report, "Replaced with a larger file during approval.");
      return true;
    });
    await expect(openChatFile(report, host)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(open).not.toHaveBeenCalled();
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

it("refuses retargeted saved workbench and additional-folder roots", async () => {
  const fixture = await realpath(await mkdtemp(join(tmpdir(), "vera-chat-file-roots-")));
  const root = join(fixture, "workbench");
  const grant = join(fixture, "approved");
  const outside = join(fixture, "outside");
  const junction = process.platform === "win32" ? "junction" : "dir";
  const confirm = vi.fn(async () => true);
  const open = vi.fn(async () => "");
  const host = { confirm, open, reveal: vi.fn(), protectedRoots: [] };
  try {
    for (const path of [root, grant, outside]) await mkdir(path);
    await writeFile(join(outside, "report.html"), "An unapproved folder.");
    await rename(grant, join(fixture, "original-grant"));
    await symlink(outside, grant, junction);
    await expect(
      openChatFile(join(outside, "report.html"), {
        ...host,
        scope: () => ({ root, grants: [grant] }),
      }),
    ).rejects.toMatchObject({ code: "DENIED" });
    await rename(root, join(fixture, "original-workbench"));
    await symlink(outside, root, junction);
    await expect(
      openChatFile("report.html", {
        ...host,
        scope: () => ({ root, grants: [] }),
      }),
    ).rejects.toMatchObject({ code: "DENIED" });
    expect(confirm).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

// F9: the user clicked the link to open the report, so Enter opens it; Escape still cancels.
it("shows the canonical report path, defaults to Open and cancels on Escape", () => {
  const path = "D:\\swap\\Vision-C\\Raport.html";
  expect(chatHtmlConfirmation("ro", path)).toMatchObject({
    message: "Deschide în browser",
    detail: path,
    buttons: ["Anulează", "Deschide în browser"],
    defaultId: 1,
    cancelId: 0,
  });
});
