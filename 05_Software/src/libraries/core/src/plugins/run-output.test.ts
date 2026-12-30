import { describe, expect, it } from "vitest";
import { LineEndTrimmer, OutputDecoder, RedrawCollapser, TailBuffer } from "./run-output.js";

const bytes = (...parts: (string | number[])[]) =>
  Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part) : Buffer.from(part))));

describe("OutputDecoder", () => {
  it("keeps a multi-byte character split across chunks", () => {
    const decoder = new OutputDecoder();
    const euro = Buffer.from("€");
    expect(decoder.write(bytes("a", [euro[0] ?? 0]))).toBe("a");
    expect(decoder.write(bytes([euro[1] ?? 0, euro[2] ?? 0], "b"))).toBe("€b");
    expect(decoder.end()).toBe("");
  });

  it("replaces invalid bytes with U+FFFD", () => {
    const decoder = new OutputDecoder();
    expect(decoder.write(bytes("x", [0xff], "y")) + decoder.end()).toBe("x�y");
  });

  it("reads bytes that are not UTF-8 in the ANSI code page, beside UTF-8 text", () => {
    const decoder = new OutputDecoder(() => "windows-1252");
    expect(decoder.write(bytes("main", [0xe9], ".c:1: 5 ", [0xb5], "s €\n"))).toBe("mainé.c:1: 5 µs €\n");
    // E9 also starts a three-byte UTF-8 character, so it waits for the next bytes.
    expect(decoder.write(bytes("caf", [0xe9]))).toBe("caf");
    expect(decoder.write(bytes(" €".slice(0, 1), [0xe2, 0x82]))).toBe("é ");
    expect(decoder.write(bytes([0xac], "n", [0xe9]))).toBe("€n");
    expect(decoder.end()).toBe("é");
    const romanian = new OutputDecoder(() => "windows-1250");
    expect(romanian.write(bytes([0xe3], "r", [0xba], " x"))).toBe("ărş x");
  });

  it("removes CSI, OSC, two-character and C1 escapes, also when split across chunks", () => {
    const decoder = new OutputDecoder();
    let text = decoder.write(bytes("red:\x1b[3"));
    text += decoder.write(bytes("1;1mERR\x1b"));
    text += decoder.write(bytes("[0m done\x1b]0;title\x07 ok\x1b]8;;http://x\x1b\\link"));
    text += decoder.write(bytes("\x1b(B\x1bM end \u009b2Kz"));
    text += decoder.end();
    expect(text).toBe("red:ERR done oklink end z");
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the oracle looks for escape bytes.
    expect(text).not.toMatch(/[\x1b\u009b]/);
  });

  it("flushes an unfinished escape at the end of output without its introducer", () => {
    const decoder = new OutputDecoder();
    expect(decoder.write(bytes("tail \x1b[3")) + decoder.end()).toBe("tail 3");
  });
});

describe("TailBuffer", () => {
  it("keeps the last characters and counts everything", () => {
    const tail = new TailBuffer(5);
    tail.push("abc");
    tail.push("defgh");
    expect(tail.text()).toBe("defgh");
    expect(tail.total).toBe(8);
  });

  it("keeps whole first lines and the end of an output longer than the limit", () => {
    const tail = new TailBuffer(4000);
    const lines = Array.from(
      { length: 400 },
      (_, index) => `line ${String(index + 1).padStart(3, "0")} of the history`,
    );
    for (const line of lines) tail.push(`${line}\n`);
    const text = tail.text();
    expect(text.length).toBeLessThanOrEqual(4000);
    expect(text.startsWith("line 001 of the history\nline 002 of the history\n")).toBe(true);
    expect(text.endsWith("line 400 of the history\n")).toBe(true);
    const note = /\n\[(\d+) characters omitted here; the log has all of them\]\n/.exec(text);
    expect(text.slice(0, (note?.index ?? 0) + 1)).toMatch(/of the history\n$/);
    expect(tail.total).toBe(lines.join("\n").length + 1);
    expect(Number(note?.[1])).toBe(tail.total - (text.length - (note?.[0].length ?? 0) + 1));
    const short = new TailBuffer(4000);
    short.push("one\ntwo\n");
    expect(short.text()).toBe("one\ntwo\n");
  });
  it("starts the end of a long output at a whole line", () => {
    const tail = new TailBuffer(12000);
    for (let row = 1; row <= 2300; row++)
      tail.push(`row ${row} : the quick brown fox jumps over the lazy dog\n`);
    const text = tail.text();
    expect(text.length).toBeLessThanOrEqual(12000);
    const note = /\n\[(\d+) characters omitted here; the log has all of them\]\n/.exec(text);
    const end = text.slice((note?.index ?? 0) + (note?.[0].length ?? 0));
    expect(end).toMatch(/^row \d+ : the quick/);
    expect(end.endsWith("row 2300 : the quick brown fox jumps over the lazy dog\n")).toBe(true);
    expect(Number(note?.[1]) + text.length - (note?.[0].length ?? 0) + 1).toBe(tail.total);
  });
  it("fills the limit when the omitted count has fewer digits than the total", () => {
    const tail = new TailBuffer(12000);
    tail.push("x".repeat(14000));
    const text = tail.text();
    expect(text.length).toBe(12000);
    const note = /\n\[(\d+) characters omitted here; the log has all of them\]\n/.exec(text);
    expect(Number(note?.[1]) + text.replace(note?.[0] ?? "", "").length).toBe(14000);
  });
  it("starts a read that leaves unread output out at a whole line, and keeps a window inside one line", () => {
    const tail = new TailBuffer(12000);
    for (let row = 1; row <= 2300; row++)
      tail.push(`row ${row} : the quick brown fox jumps over the lazy dog\n`);
    const cut = tail.read(false, 5000);
    expect(cut.truncated).toBe(true);
    expect(cut.output).toMatch(/^row \d+ : the quick/);
    expect(cut.output.endsWith("row 2300 : the quick brown fox jumps over the lazy dog\n")).toBe(true);
    const whole = new TailBuffer(12000);
    whole.push("first line\nsecond ");
    whole.read(true);
    whole.push("half\nthird\n");
    expect(whole.read(true).output).toBe("half\nthird\n");
    const long = new TailBuffer(12000);
    long.push(`intro\n${"=".repeat(20000)}\n`);
    expect(long.read(true).output).toBe(`${"=".repeat(11999)}\n`);
  });
  it("does not point to the log for omitted output when the log is not kept", () => {
    const tail = new TailBuffer(12000);
    tail.push("x".repeat(14000));
    expect(tail.text()).toContain("characters omitted here; the log has all of them]");
    const text = tail.text(false);
    expect(text).not.toContain("the log has all of them");
    expect(text).toMatch(/\n\[\d+ characters omitted here; the log of this successful run was not kept\]\n/);
    expect(text.length).toBeLessThanOrEqual(12000);
  });
  it("never starts with a lone low surrogate", () => {
    const tail = new TailBuffer(2);
    tail.push("a😀");
    expect(tail.text()).toBe("😀");
    tail.push("b");
    expect(tail.text()).toBe("b");
  });
});

describe("RedrawCollapser", () => {
  const collapse = (...chunks: string[]) => {
    const redraws = new RedrawCollapser();
    return chunks.map((chunk) => redraws.push(chunk)).join("") + redraws.end();
  };

  it("keeps the last state of a progress line and reads CRLF as one line break", () => {
    const progress = Array.from({ length: 400 }, (_, i) => `\rDownloading ${i}%`).join("");
    expect(collapse(`start\r\n${progress}\r\n`, "result 1\r\nresult 2\r\n")).toBe(
      "start\nDownloading 399%\nresult 1\nresult 2\n",
    );
  });

  it("joins a CRLF split across chunks and keeps a line whose redraw is empty", () => {
    expect(collapse("one\r", "\ntwo\r", "\r\n")).toBe("one\ntwo\n");
  });

  it("puts a redrawn line after the part of it already passed on", () => {
    expect(collapse("Downloading 5%", "\rDownloading 6%", "\rDownloading 100%\n")).toBe(
      "Downloading 5%\nDownloading 100%\n",
    );
  });

  it("releases a line still being redrawn when the output ends", () => {
    expect(collapse("a\rb\rlast state")).toBe("last state");
  });

  it("exposes the held state of the line being redrawn until it ends (S8)", () => {
    const redraws = new RedrawCollapser();
    expect(redraws.push("start\n\rFlashing 5%")).toBe("start\n");
    expect(redraws.pending).toBe("Flashing 5%");
    redraws.push("\rFlashing 100%");
    expect(redraws.pending).toBe("Flashing 100%");
    expect(redraws.push("\n")).toBe("Flashing 100%\n");
    expect(redraws.pending).toBe("");
  });
});

describe("LineEndTrimmer", () => {
  const run = (...chunks: string[]) => {
    const trimmer = new LineEndTrimmer();
    return chunks.map((chunk) => trimmer.push(chunk)).join("") + trimmer.end();
  };
  it("removes the console padding of formatted lines, also across chunks", () => {
    const padded = `Name${" ".repeat(4092)}\r\nboard.c${" ".repeat(4089)}\r\n`;
    expect(run(padded)).toBe("Name\r\nboard.c\r\n");
    expect(run("Name    ", "    \r\n", "x \t", "\n")).toBe("Name\r\nx\n");
  });
  it("keeps spaces inside a line, before a bare CR and at the end of the stream", () => {
    expect(run("a  ", "b\n")).toBe("a  b\n");
    expect(run("Flashing 5% \rFlashing 10%\n")).toBe("Flashing 5% \rFlashing 10%\n");
    expect(run("Enter password for user@host: ")).toBe("Enter password for user@host: ");
  });
  it("holds trailing spaces only until the next chunk shows whether the line goes on", () => {
    const trimmer = new LineEndTrimmer();
    expect(trimmer.push("Erasing   ")).toBe("Erasing");
    expect(trimmer.push("flash\n")).toBe("   flash\n");
    expect(trimmer.end()).toBe("");
  });
  it("removes the position lines that quote the command wrapper, also split over chunks (S10)", () => {
    const parse = [
      "Invoke-Expression : At line:2 char:20\r\n",
      "+ $global:veraOk = $?\r\n",
      "+                    ~\r\n",
      "Missing closing ')' in expression.\r\n",
      "At line:2 char:359\r\n",
      "+ ... mmand)) | Out-Default } else { Invoke-Expression $veraCommand | Out-D ...\r\n",
      "+                                    ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~\r\n",
      "    + CategoryInfo          : ParserError: (:) [Invoke-Expression], ParseException\r\n",
    ].join("");
    const expected =
      "Invoke-Expression : Missing closing ')' in expression.\r\n    + CategoryInfo          : ParserError: (:) [Invoke-Expression], ParseException\r\n";
    expect(run(parse)).toBe(expected);
    for (const size of [1, 3, 7, 40])
      expect(run(...(parse.match(new RegExp(`[\\s\\S]{1,${size}}`, "g")) ?? []))).toBe(expected);
    const own =
      "Get-Item : Cannot find path\r\nAt line:1 char:1\r\n+ Get-Item C:/nope\r\n+ ~~~~~~~~~~~~~~~~\r\n";
    expect(run(own)).toBe(own);
    expect(run("At line:1 char:1")).toBe("At line:1 char:1");
    expect(run("A", "t home\n")).toBe("At home\n");
  });
  it("passes text on at once unless it may start those position lines", () => {
    const trimmer = new LineEndTrimmer();
    expect(trimmer.push("Continue? [y/N]")).toBe("Continue? [y/N]");
    expect(trimmer.push("\r\nAt line:3 char:1\r\n")).toBe("\r\n");
    expect(trimmer.push("+ Write-Output 1\r\n+ ~~~~~~~~~~~~~~\r\n")).toBe(
      "At line:3 char:1\r\n+ Write-Output 1\r\n+ ~~~~~~~~~~~~~~\r\n",
    );
  });
});
