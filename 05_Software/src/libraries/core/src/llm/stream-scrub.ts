/** Keep a possible credential prefix until the next delta confirms it or rules it out. */
export function createStreamScrubber(
  secrets: () => readonly string[],
  scrub: (text: string) => string,
  enabled: () => boolean = () => true,
) {
  let buffer = "";
  return {
    push(delta: string): string {
      buffer += delta;
      if (!enabled()) {
        const output = buffer;
        buffer = "";
        return output;
      }
      const patterns = [
        ...new Set(
          secrets()
            .filter(Boolean)
            .flatMap((s) => [s, JSON.stringify(s).slice(1, -1)]),
        ),
      ];
      let cut = buffer.length;
      for (const secret of patterns) {
        const earliest = Math.max(0, buffer.length - secret.length + 1);
        for (let at = buffer.indexOf(secret.charAt(0), earliest); at >= 0 && at < cut; ) {
          if (secret.startsWith(buffer.slice(at))) {
            cut = at;
            break;
          }
          at = buffer.indexOf(secret.charAt(0), at + 1);
        }
      }
      // The pending prefix may overlap a complete secret. Never pass half of it to scrub().
      if (cut < buffer.length) {
        let previous: number;
        do {
          previous = cut;
          for (const secret of patterns) {
            if (cut === 0) break;
            const at = buffer.lastIndexOf(secret, cut - 1);
            if (at >= 0 && at + secret.length > cut) cut = at;
          }
        } while (cut < previous);
      }
      const output = scrub(buffer.slice(0, cut));
      buffer = buffer.slice(cut);
      return output;
    },
    flush(): string {
      const output = enabled() ? scrub(buffer) : buffer;
      buffer = "";
      return output;
    },
  };
}
