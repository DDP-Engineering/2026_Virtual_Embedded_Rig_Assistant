import { useEffect, useRef } from "react";

export function FindBar({
  label,
  value,
  status,
  numeric = false,
  change,
  step,
  close,
}: {
  label: string;
  value: string;
  status?: string | undefined;
  numeric?: boolean;
  change: (value: string) => void;
  step: (forward: boolean) => void;
  close: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  return (
    <div className="document-find" data-document-find>
      <input
        ref={input}
        data-document-search={numeric ? undefined : ""}
        data-document-goto={numeric ? "" : undefined}
        type={numeric ? "number" : "search"}
        inputMode={numeric ? "numeric" : undefined}
        min={numeric ? 1 : undefined}
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            step(!event.shiftKey);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      />
      {status !== undefined && (
        <span role="status" aria-live="polite">
          {status}
        </span>
      )}
    </div>
  );
}
