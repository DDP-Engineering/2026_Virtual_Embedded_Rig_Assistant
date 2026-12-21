import { promptRoleIds } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { createToolContext } from "./context.js";
import { bindDelegatedSessionHost, delegatedSessionTools } from "./delegated-sessions.js";

const launchTool = () => {
  const tool = delegatedSessionTools.find((candidate) => candidate.name === "session_launch");
  if (!tool) throw new Error("session_launch is missing");
  return tool;
};

it("offers an optional prompt role from the fixed list and describes each role's purpose", () => {
  const schema = z.toJSONSchema(launchTool().params) as {
    properties: Record<string, { enum?: string[]; description?: string }>;
    required?: string[];
  };
  const role = schema.properties.role;
  expect(role?.enum).toEqual([...promptRoleIds]);
  expect(schema.required ?? []).not.toContain("role");
  for (const id of promptRoleIds) expect(role?.description).toContain(`${id}:`);
  expect(role?.description).toMatch(/writer:[^;]*documentation/);
});

it("passes the chosen role to the session service", async () => {
  const launchDelegated = vi.fn(async () => ({
    sessionId: "ses_child",
    turnId: "turn-1",
    messageId: "msg-1",
    mode: "ask" as const,
  }));
  const service = { launchDelegated } as unknown as Parameters<typeof bindDelegatedSessionHost>[0];
  const ctx = createToolContext(process.cwd());
  ctx.delegation = bindDelegatedSessionHost(service, "ses_parent", () => "turn-parent");
  await launchTool().execute(
    ctx,
    { instruction: "Update the README.", role: "writer" },
    new AbortController().signal,
    "call-1",
  );
  expect(launchDelegated).toHaveBeenCalledWith(
    "ses_parent",
    expect.objectContaining({ instruction: "Update the README.", role: "writer" }),
    expect.anything(),
  );
});
