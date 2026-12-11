import { veraError } from "@vera/shared";
import type { AuthInteraction, MutableModels } from "./providers.js";

/** The browser may open only the authorization page used by the subscription provider. */
export function isChatgptAuthorizationUrl(url: URL) {
  return (
    url.origin === "https://auth.openai.com" &&
    url.pathname === "/api/accounts/authorize" &&
    !url.username &&
    !url.password
  );
}

/** Drain the provider's callback listener even when the SDK returns early on cancellation. */
export async function loginChatgpt(
  collection: MutableModels,
  interaction: AuthInteraction,
  getDeviceId: () => string,
) {
  const provider = collection.getProvider("openai");
  const oauth = provider?.auth.oauth;
  if (!provider || !oauth) throw veraError("INTERNAL");
  let pending: Promise<unknown> | undefined;
  collection.setProvider({
    ...provider,
    auth: {
      oauth: {
        ...oauth,
        login: (input, options) => {
          const task = oauth.login(input, options);
          pending = task;
          return task;
        },
      },
    },
  });
  try {
    await collection.login("openai", "oauth", interaction, { agentName: "VERA", getDeviceId });
  } finally {
    await pending?.catch(() => {});
  }
}
