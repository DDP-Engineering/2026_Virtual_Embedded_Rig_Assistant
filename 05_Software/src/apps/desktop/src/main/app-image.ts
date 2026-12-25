import { realpathSync } from "node:fs";
import { sep } from "node:path";

/** The AppImage that runs this program. A terminal in another AppImage passes the variables of that one on. */
export function ownAppImage(executable: string, { APPIMAGE, APPDIR }: NodeJS.ProcessEnv): string | undefined {
  if (!APPIMAGE || !APPDIR) return APPIMAGE;
  try {
    return executable.startsWith(realpathSync(APPDIR) + sep) ? APPIMAGE : undefined;
  } catch {
    // The other AppImage ended, and its mount is gone.
    return undefined;
  }
}
