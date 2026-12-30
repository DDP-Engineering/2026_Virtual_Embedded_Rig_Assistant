const chromiumVersion = "159.0.8154.112";
const releaseRoot = `https://storage.googleapis.com/chrome-for-testing-public/${chromiumVersion}`;

export interface BrowserRelease {
  version: string;
  url: string;
  executable: string;
  archiveBytes: number;
  archiveSha256: string;
  treeSha256: string;
  executables: string[];
}

export function browserRelease(platform = process.platform, arch = process.arch): BrowserRelease | undefined {
  if (arch !== "x64") return undefined;
  if (platform === "win32") {
    return {
      version: chromiumVersion,
      url: `${releaseRoot}/win64/chrome-win64.zip`,
      executable: "chrome-win64/chrome.exe",
      archiveBytes: 218390088,
      archiveSha256: "15213afbf51b58d415731ad42d53fac7e2151b534c4325c2b14c5899e9ca9f31",
      treeSha256: "3aa45656113fd5cbe923caa87a210f8c6424145e6863f70219a198dd7608a253",
      executables: [],
    };
  }
  if (platform === "linux") {
    return {
      version: chromiumVersion,
      url: `${releaseRoot}/linux64/chrome-linux64.zip`,
      executable: "chrome-linux64/chrome",
      archiveBytes: 209036698,
      archiveSha256: "6b10f4a9d82f26bff4c2ad4884f3ff955245de7cd8c9ec0745eee485fdd2f4eb",
      treeSha256: "1207c674d142f4ac2bce8ee77a401d4fcee30271f5cb7d5bb7f3a987beaeedca",
      executables: ["chrome-linux64/chrome", "chrome-linux64/chrome_crashpad_handler"],
    };
  }
  return undefined;
}
