import { useTranslation } from "react-i18next";

export function StorageNotice({ secureStorage }: { secureStorage: boolean | undefined }) {
  const { t } = useTranslation();
  if (secureStorage !== false) return null;
  return (
    <p className="muted" role="note" data-storage-notice>
      {t("providers.unencryptedNotice")}
    </p>
  );
}
