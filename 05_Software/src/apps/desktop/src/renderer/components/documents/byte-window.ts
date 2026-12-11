import { type Response, veraError } from "@vera/shared";

/** Decode a physical byte window only when it belongs to the requested file and range. */
export function decodeByteWindow(
  reply: Response<"docs.readBytes">,
  file: { workbenchId: string; path: string; size: number },
  offset: number,
  length: number,
): Uint8Array {
  if (
    reply.workbenchId !== file.workbenchId ||
    reply.path !== file.path ||
    reply.offset !== offset ||
    reply.size !== file.size ||
    reply.data.length > Math.ceil(length / 3) * 4
  )
    throw veraError("CONFLICT");
  let binary: string;
  try {
    binary = atob(reply.data);
  } catch {
    throw veraError("CONFLICT");
  }
  if (binary.length !== Math.min(length, file.size - offset)) throw veraError("CONFLICT");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
