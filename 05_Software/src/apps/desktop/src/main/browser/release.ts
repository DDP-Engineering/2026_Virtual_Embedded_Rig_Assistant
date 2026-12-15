/** Playwright 1.66.0 is tested against the Chrome 159 stable channel. */
const chromiumVersion = "159.0.8154.59";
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

/** ZIP hashes identify the official Chrome for Testing archives for the pinned stable build. */
export function browserRelease(platform = process.platform, arch = process.arch): BrowserRelease | undefined {
  if (arch !== "x64") return undefined;
  if (platform === "win32") {
    return {
      version: chromiumVersion,
      url: `${releaseRoot}/win64/chrome-win64.zip`,
      executable: "chrome-win64/chrome.exe",
      archiveBytes: 218201634,
      archiveSha256: "111c3b64dde36b711af2b676d7a36ed224f7de9cce7f59690b272e5809b7716d",
      treeSha256: "732ea08209f9ef543853f22770d33ee2dee50a3eb545113270c31b8bc2010485",
      executables: [],
    };
  }
  if (platform === "linux") {
    return {
      version: chromiumVersion,
      url: `${releaseRoot}/linux64/chrome-linux64.zip`,
      executable: "chrome-linux64/chrome",
      archiveBytes: 208943154,
      archiveSha256: "90a50ae501264dcba9ebacf3986475a8ca4fc42c455d06e431da85bea4cca423",
      treeSha256: "0829efee07756f6abf0d9e3bab3eb393b7654ac3ab3fb5f6b61c428e51b83806",
      executables: ["chrome-linux64/chrome", "chrome-linux64/chrome_crashpad_handler"],
    };
  }
  return undefined;
}
