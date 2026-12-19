export function utf16Bom(bytes: Uint8Array): "utf-16le" | "utf-16be" | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xfe && !(bytes[2] === 0 && bytes[3] === 0)) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
}

export function validUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

// Windows-1252 bytes 0x80-0x9F (WHATWG). The five it leaves undefined keep their C1 code point, as
// TextDecoder("windows-1252") does, so every byte decodes and encodes back to itself.
const cp1252High = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f" + "\u0090‘’“”•–—˜™š›œ\u009džŸ";
const cp1252Bytes = new Map(Array.from(cp1252High, (char, index) => [char, 0x80 + index]));

/** Text that is not UTF-8 is read as Windows-1252 (cp1252): `€` and curly quotes, not C1 controls. */
export function decodeCp1252(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    .toString("latin1")
    .replace(/[\u0080-\u009f]/g, (char) => cp1252High.charAt(char.charCodeAt(0) - 0x80));
}

/** The Windows-1252 bytes of `text`, or undefined when it has a character the encoding lacks. */
export function encodeCp1252(text: string): Buffer | undefined {
  const bytes = Buffer.alloc(text.length);
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    const byte = code < 0x80 || (code >= 0xa0 && code <= 0xff) ? code : cp1252Bytes.get(text.charAt(index));
    if (byte === undefined) return undefined;
    bytes[index] = byte;
  }
  return bytes;
}

// The WHATWG single-byte encodings: each byte is one character, so a table built by decoding every byte
// encodes the text back. Multi-byte legacy encodings (shift_jis, gbk) have no encoder here.
const singleByteEncodings = new Set([
  "ibm866",
  "iso-8859-2",
  "iso-8859-3",
  "iso-8859-4",
  "iso-8859-5",
  "iso-8859-6",
  "iso-8859-7",
  "iso-8859-8",
  "iso-8859-8-i",
  "iso-8859-10",
  "iso-8859-13",
  "iso-8859-14",
  "iso-8859-15",
  "iso-8859-16",
  "koi8-r",
  "koi8-u",
  "macintosh",
  "windows-874",
  "windows-1250",
  "windows-1251",
  "windows-1252",
  "windows-1253",
  "windows-1254",
  "windows-1255",
  "windows-1256",
  "windows-1257",
  "windows-1258",
  "x-mac-cyrillic",
]);

export interface TextCodec {
  decode(bytes: Uint8Array): string;
  /** The bytes of `text`, or undefined when it has a character the encoding lacks. */
  encode(text: string): Buffer | undefined;
}

/**
 * Decoding and encoding for a TextDecoder encoding name that edit and write can keep: UTF-16 (a BOM stays
 * in the text) and the single-byte encodings. Undefined for any other.
 */
export function textCodec(encoding: string): TextCodec | undefined {
  if (encoding === "utf-16le" || encoding === "utf-16be") {
    const decoder = new TextDecoder(encoding, { ignoreBOM: true });
    return {
      decode: (bytes) => decoder.decode(bytes),
      encode: (text) => {
        const bytes = Buffer.from(text, "utf16le");
        return encoding === "utf-16be" ? bytes.swap16() : bytes;
      },
    };
  }
  if (!singleByteEncodings.has(encoding)) return undefined;
  const decoder = new TextDecoder(encoding);
  const table = decoder.decode(Uint8Array.from({ length: 256 }, (_, byte) => byte));
  // A byte the encoding leaves undefined decodes to U+FFFD and has no way back.
  const bytes = new Map(
    Array.from(table, (char, byte): [string, number] => [char, byte]).filter(([char]) => char !== "�"),
  );
  return {
    decode: (data) => decoder.decode(data),
    encode: (text) => {
      const out = Buffer.alloc(text.length);
      for (let index = 0; index < text.length; index++) {
        const byte = bytes.get(text.charAt(index));
        if (byte === undefined) return undefined;
        out[index] = byte;
      }
      return out;
    },
  };
}

/** Classification of the first 8 KiB only; decoding uses replacement rather than throwing. */
export function isBinary(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 8192);
  // Binary formats are full of NUL bytes; a serial capture with a few stray ones is still a text log.
  let nul = 0;
  for (const byte of sample) if (byte === 0) nul++;
  if (nul > sample.length / 100) return true;
  const text = new TextDecoder().decode(sample);
  const characters = Array.from(text);
  return characters.length > 0 && characters.filter((char) => char === "�").length / characters.length > 0.1;
}
