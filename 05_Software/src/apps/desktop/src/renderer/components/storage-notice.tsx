import { useTranslation } from "react-i18next";

/**
 * REQ-UX-99837616: where the operating system offers no secure encryption, keys and passwords are saved
 * without it, and each credential editor says so. Nothing is shown while the answer is unknown.
 */
export function StorageNotice({ secureStorage }: { secureStorage: boolean | undefined }) {
  const { t } = useTranslation();
  if (secureStorage !== false) return null;
  return (
    <p className="muted" role="note" data-storage-notice>
      {t("providers.unencryptedNotice")}
    </p>
  );
}
