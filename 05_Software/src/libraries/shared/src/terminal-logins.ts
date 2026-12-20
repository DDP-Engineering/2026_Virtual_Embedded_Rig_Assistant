import { z } from "zod";
import { loginCredentialSchema } from "./login-credentials.js";
import { credentialReferenceSchema } from "./plugin-credentials.js";

/** Login edits from the terminal; each action answers the login list (spec REQ-FUNC-aa99a848 section 3). */
const request = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({ action: z.literal("save"), login: loginCredentialSchema }),
  z.strictObject({ action: z.literal("remove"), ref: credentialReferenceSchema }),
]);
export const terminalLoginsCall = z.strictObject({ op: z.literal("logins"), request });
export type TerminalLoginsRequest = z.infer<typeof request>;
