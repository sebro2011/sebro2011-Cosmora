import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal } from 'lucide-react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import ErrorBoundary from '../../ui/ErrorBoundary';

const Personalizer = lazyWithRetry(() => import('./Personalizer'));

export default function CustomizeButton({ home = false }: { home?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={home ? 'home-customize' : 'lg-btn'} aria-haspopup="dialog"
      aria-label={t('personalizeTitle')} title={t('personalizeTitle')} onClick={() => setOpen(true)}>
      <SlidersHorizontal size={16} aria-hidden="true" />
      <span>{t(home ? 'personalizeShort' : 'personalizeTitle')}</span>
    </button>
    {open && <ErrorBoundary name="Personalizer" fallbackRender={({ retry }) => (
      <button className="lg-btn" type="button" onClick={retry}>{t('retry')}</button>
    )}>
      <Suspense fallback={<span role="status" className="sr-only">{t('stateLoading')}</span>}>
        <Personalizer onClose={() => setOpen(false)} />
      </Suspense>
    </ErrorBoundary>}
  </>;
}
