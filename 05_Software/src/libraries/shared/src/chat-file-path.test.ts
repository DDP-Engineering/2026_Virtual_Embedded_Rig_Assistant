import { expect, it } from "vitest";
import { normalizeChatFilePath } from "./chat-file-path.js";
import { channels } from "./ipc.js";

it("normalizes local path spelling and accepts only strict path strings in chat file IPC", () => {
  expect(normalizeChatFilePath("D:\\swap\\Vision-C\\Raport.html")).toBe("D:/swap/Vision-C/Raport.html");
  expect(normalizeChatFilePath("./rapoarte/raport ă.html")).toBe("rapoarte/raport ă.html");
  expect(normalizeChatFilePath("/home/user/Report #1.html")).toBe("/home/user/Report #1.html");
  const request = channels["session.localFile.open"].request;
  const ids = { workbenchId: "wb_00000000000000000000000001", sessionId: "ses_00000000000000000000000002" };
  expect(request.safeParse({ ...ids, path: "D:/swap/Report.html" }).success).toBe(true);
  for (const path of [
    "../report.html",
    "D:relative.html",
    "D:/file.html:stream",
    "//server/report.html",
    "/tmp/../Report.html",
    "https://example.com/a.html",
    "file:///tmp/Report.html",
    "file\nname.html",
  ])
    expect(request.safeParse({ ...ids, path }).success, path).toBe(false);
  expect(request.safeParse({ ...ids, path: "report.html", confirmed: true }).success).toBe(false);
});
