import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState } from "react";

/** Read the PDF text on demand when there is no indexed extraction. */
export function usePdfSearchPages(pdf: PDFDocumentProxy | undefined, enabled: boolean) {
  const [result, setResult] = useState<{ pdf: PDFDocumentProxy; pages: string[]; incomplete: boolean }>();
  const loaded = result?.pdf === pdf;
  useEffect(() => {
    if (!enabled || !pdf || loaded) return;
    let active = true;
    void (async () => {
      const pages: string[] = [];
      let incomplete = false;
      for (let number = 1; active && number <= pdf.numPages; number++) {
        try {
          const page = await pdf.getPage(number);
          if (!active) return;
          const text = await page.getTextContent();
          pages.push(text.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" "));
        } catch {
          incomplete = true;
          pages.push("");
        }
      }
      if (active) setResult({ pdf, pages, incomplete });
    })();
    return () => {
      active = false;
    };
  }, [enabled, pdf, loaded]);
  return loaded ? result : undefined;
}
