/** Built-in execution catalog shared by the runtime and workbench editor. */
export const builtinToolNames = [
  "read",
  "view_image",
  "list",
  "glob",
  "grep",
  "parse_log",
  "decode_register",
  "write",
  "edit",
  "artifact_save",
  "artifact_list",
  "todo",
  "search_docs",
  "read_doc",
  "load_skill",
  "web_search",
  "web_read",
  "web_download",
  "run_program",
  "run_command",
  "program_output",
  "program_stop",
  "terminal_read",
  "ask_user",
  "plugin_validate",
  "plugin_install",
  "help",
  "credential_get",
] as const;

export type BuiltinToolName = (typeof builtinToolNames)[number];

/** Runtime built-ins bound to an owning parent session. */
export const delegatedSessionToolNames = [
  "session_launch",
  "session_status",
  "session_wait",
  "session_stop",
  "session_send",
  "session_configure",
] as const;

export const coreToolNames = builtinToolNames;
