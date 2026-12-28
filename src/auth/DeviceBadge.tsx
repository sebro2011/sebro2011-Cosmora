/**
 * "This device" badge.
 *
 * It replaced the cloud sync badge: with no cloud there is no pending queue,
 * no offline state and no last-sync time, so there is nothing to animate and
 * nothing to retry. The badge states where the data lives and stops there.
 */
import { useTranslation } from 'react-i18next';
import { HardDrive } from 'lucide-react';

export default function DeviceBadge({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <span
      className="nova-chip"
      title={t('wsDeviceChipHint')}
      style={{ color: 'var(--color-ws-text-2)' }}
    >
      <HardDrive size={11} strokeWidth={2} aria-hidden="true" />
      {compact ? null : <span className="hidden sm:inline">{t('wsDeviceChip')}</span>}
      {compact ? <span>{t('wsDeviceChip')}</span> : null}
    </span>
  );
}
