import http from "node:http";
import tls from "node:tls";

/**
 * Makes this process send its requests through the proxy that HTTP_PROXY, HTTPS_PROXY and NO_PROXY name and
 * trust the system's certificate store; Node does neither by itself. Returns what to tell the user when a
 * proxy variable holds no proxy address.
 */
export function useSystemNetwork(): string | undefined {
  tls.setDefaultCACertificates([...tls.getCACertificates("default"), ...tls.getCACertificates("system")]);
  try {
    http.setGlobalProxyFromEnv();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `A proxy variable (HTTP_PROXY, HTTPS_PROXY) holds no valid proxy address: ${reason}`;
  }
  return undefined;
}
