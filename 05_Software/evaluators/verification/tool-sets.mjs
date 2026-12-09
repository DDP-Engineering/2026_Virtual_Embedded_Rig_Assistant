export const catalogPath = "VERA-tool-catalog.txt";
const catalogMarker = "VERA evaluation tool catalog";
export const catalogText = `${catalogMarker}
The other tools authorized for this workbench are available after this read.
They may include VERA Help, register decoding, log parsing, file globbing, and local skills, depending on the workbench.
`;

const initial = new Set(["read", "list", "grep", "search_docs", "read_doc", "edit", "write", "run_command"]);

function object(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Expansion requires the matching tool result of a successful catalog read in this turn. */
function catalogResult(messages) {
  const reads = new Set();
  for (const message of messages) {
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? []) {
        const path = object(call.function?.arguments)?.path;
        if (
          call.function?.name === "read" &&
          typeof path === "string" &&
          path.replace(/^\.\//, "") === catalogPath
        )
          reads.add(call.id);
      }
    } else if (message.role === "tool" && reads.has(message.tool_call_id)) {
      const result = object(message.content);
      if (
        typeof result?.ref === "string" &&
        result.ref.startsWith(`${catalogPath}#L`) &&
        typeof result.text === "string" &&
        result.text.includes(catalogMarker)
      )
        return { message, result };
    }
  }
  return undefined;
}

/** Restricts tool schemas in the evaluator without changing VERA's permission checks. */
export function prepareToolSet(body, policy) {
  if (policy !== "compact") return;
  const discovery = catalogResult(body.messages);
  if (discovery) {
    discovery.message.content = JSON.stringify({
      ...discovery.result,
      availableTools: body.tools.map((tool) => tool.function.name),
    });
    return;
  }
  const tools = body.tools.filter((tool) => initial.has(tool.function.name));
  const read = tools.findIndex((tool) => tool.function.name === "read");
  if (read < 0 || tools.length >= body.tools.length)
    throw Error("The compact tool policy needs a read tool and a smaller initial set.");
  tools[read] = {
    ...tools[read],
    function: {
      ...tools[read].function,
      description: `${tools[read].function.description} If a tool you need is unavailable, read ${catalogPath} to reveal the authorized tools by name and make them callable on the next step.`,
    },
  };
  body.tools = tools;
}

/** Records only exposure and discovery evidence, including hidden calls proposed by the model. */
export function toolExposure(entry) {
  const body = JSON.parse(entry.body);
  const names = new Set(body.tools.map((tool) => tool.function.name));
  const called = Object.values(entry.calledTools);
  return {
    offered: names.size,
    discovery: Boolean(catalogResult(body.messages)),
    nativeDiscoveryOffered: names.has("discover_tools"),
    nativeDiscoveryCalled: called.includes("discover_tools"),
    called: called.length,
    unadvertised: called.filter((name) => !names.has(name)),
  };
}
