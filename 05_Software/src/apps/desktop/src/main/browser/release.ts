/** Playwright 1.66.1 is tested against the Chrome 159 stable channel. */
const chromiumVersion = "159.0.8154.107";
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
      archiveBytes: 218158043,
      archiveSha256: "7eac7362d6c9208bcc0add657aa0ea3db41d04f053c8315fed47e0fd36503b99",
      treeSha256: "f39f09801a64978a266d5af544f9591dd9fea47428c50b85a5db89d1e81ca3c4",
      executables: [],
    };
  }
  if (platform === "linux") {
    return {
      version: chromiumVersion,
      url: `${releaseRoot}/linux64/chrome-linux64.zip`,
      executable: "chrome-linux64/chrome",
      archiveBytes: 208992101,
      archiveSha256: "76051ef38b0273029d6593f9a6667e626dc7b7ae1651d036c62986782777bc6c",
      treeSha256: "26afdaae5ecfad75265b3d6164c05528108cbeb4cc75ee2ade437e48ed53b6bb",
      executables: ["chrome-linux64/chrome", "chrome-linux64/chrome_crashpad_handler"],
    };
  }
  return undefined;
}
