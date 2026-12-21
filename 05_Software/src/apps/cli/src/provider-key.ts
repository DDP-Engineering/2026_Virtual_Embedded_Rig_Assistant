import { type RunOptions, UsageError } from "./args.js";

export function environmentKey(
  provider: RunOptions["provider"],
  env: NodeJS.ProcessEnv,
  keyEnv?: string,
): { key?: string; note?: string } {
  if (keyEnv) {
    const named = env[keyEnv]?.trim();
    if (!named) throw new UsageError(`--key-env ${keyEnv}: the environment variable is not set or is empty.`);
    return { key: named };
  }
  const key = env.OPENAI_API_KEY;
  if (provider === "openai")
    return key
      ? { key }
      : { note: "no API key: set OPENAI_API_KEY or pass --key-file <file> or --key-env <NAME>" };
  if (provider === "custom" && key)
    return {
      note: "OPENAI_API_KEY is used only with --provider openai; pass --key-file <file> or --key-env <NAME> to send a key to the custom provider",
    };
  return {};
}
