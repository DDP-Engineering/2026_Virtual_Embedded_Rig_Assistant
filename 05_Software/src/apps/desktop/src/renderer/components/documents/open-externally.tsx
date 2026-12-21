import { opensExternally } from "@vera/shared";

export const canOpenExternally = (path: string) => opensExternally(path) && !path.startsWith(".vera/");
