declare module "@xmldom/xmldom/lib/dom-parser.js" {
  export interface XmlAttr {
    name: string;
    localName: string | null;
    namespaceURI: string | null;
    value: string;
  }
  export interface XmlNode {
    nodeType: number;
    firstChild: XmlNode | null;
    nextSibling: XmlNode | null;
    textContent: string | null;
  }
  export interface XmlElement extends XmlNode {
    localName: string;
    namespaceURI: string | null;
    attributes: { length: number; item(index: number): XmlAttr | null };
  }
  export interface XmlDocument {
    documentElement: XmlElement | null;
  }
  export class DOMParser {
    constructor(options?: {
      onError?: (level: "warning" | "error" | "fatalError", message: string) => void;
    });
    parseFromString(source: string, mimeType: string): XmlDocument | undefined;
  }
}
