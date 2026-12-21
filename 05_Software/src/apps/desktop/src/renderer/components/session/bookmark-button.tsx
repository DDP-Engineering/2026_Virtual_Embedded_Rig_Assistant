import { Bookmark } from "lucide-react";
import { useTranslation } from "react-i18next";

/** A bookmark toggle; `busy` locks it while focusable, since native `disabled` drops keyboard focus. */
export function BookmarkButton({
  bookmarked,
  disabled,
  busy = false,
  onToggle,
}: {
  bookmarked: boolean;
  disabled: boolean;
  busy?: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="bookmark-button"
      data-bookmark
      aria-label={bookmarked ? t("chat.removeBookmark") : t("chat.bookmark")}
      aria-pressed={bookmarked}
      aria-disabled={busy || undefined}
      disabled={disabled}
      onClick={() => {
        if (!busy) onToggle();
      }}
    >
      <Bookmark aria-hidden="true" size={16} fill={bookmarked ? "currentColor" : "none"} />
    </button>
  );
}
