'use client';

/**
 * HomePage — the platform's front door.
 *
 * Section rhythm: hero → local sky → service state → operational overview → one Earth
 * observation → directory. Each section is separated by generous whitespace and
 * a hairline, never by a card inside a card.
 */

import React, { Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SupportedLanguage } from '../../i18n/translations';
import type { TabId } from '../../ui/navigation';
import { useApiResource } from '../../hooks/useApiResource';
import { usePersonalization, type Section } from '../../app/personalization';
import { navigate } from '../../app/router';
import { loadApod, loadEarthPreview, loadIss, loadNeo } from './homeData';
import HomeHero from './Hero';
import SignalStrip from './SignalStrip';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { idleWindow } from '../../lib/idleWindow';
import ErrorBoundary from '../../ui/ErrorBoundary';

const TonightsSky = lazyWithRetry(() => import('./TonightsSky'));
const MissionOverview = lazyWithRetry(() => import('./MissionOverview'));
const EarthPreview = lazyWithRetry(() => import('./EarthPreview'));
const Discovery = lazyWithRetry(() => import('./Discovery'));

function BelowFoldSkeleton() {
  return <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8"><div className="h-48 animate-pulse rounded-[18px] bg-surface/60" /></div>;
}
function useIdleReady(timeout = 2200): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const ric = idleWindow().requestIdleCallback as undefined | ((cb: () => void, opts: { timeout: number }) => number);
    if (ric) { const id = ric(() => setReady(true), { timeout }); return () => idleWindow().cancelIdleCallback?.(id); }
    const t = setTimeout(() => setReady(true), 700);
    return () => clearTimeout(t);
  }, [timeout]);
  return ready;
}

export default function HomePage({
  lang,
  onNavigate
}: {
  lang: SupportedLanguage;
  onNavigate: (tab: TabId) => void;
}) {
  const { t } = useTranslation();
  const { prefs } = usePersonalization();
  const visible = prefs.order.filter(id => !prefs.hidden.includes(id));
  const summaries = visible.includes('signals') || visible.includes('overview');
  const needsEarth = visible.includes('earth') || visible.includes('signals');
  const retryOnce = { retries: 1 } as const;
  // NASA fetch priority: hero APOD is above-the-fold -> immediate; the other 3 tiles contend
  // on the same serverless function and are below-hero -> defer to idle so first paint needs
  // only one concurrent API request instead of 4.
  const [deferredEnabled, setDeferredEnabled] = useState(false);
  useEffect(() => {
    const ric = idleWindow().requestIdleCallback as undefined | ((cb: () => void, opts: { timeout: number }) => number);
    if (ric) {
      const id = ric(() => setDeferredEnabled(true), { timeout: 2400 });
      return () => idleWindow().cancelIdleCallback?.(id);
    }
    const t = setTimeout(() => setDeferredEnabled(true), 800);
    return () => clearTimeout(t);
  }, []);
  const apod = useApiResource(loadApod, [], { ...retryOnce, enabled: summaries });
  const iss = useApiResource(loadIss, [], { ...retryOnce, enabled: deferredEnabled && summaries });
  const neo = useApiResource(loadNeo, [], { ...retryOnce, enabled: deferredEnabled && summaries });
  const earth = useApiResource(loadEarthPreview, [], { ...retryOnce, enabled: deferredEnabled && needsEarth });

  const belowFoldReady = useIdleReady();

  // Render in reading order so keyboard navigation follows the chosen layout.
  // Hidden panels never mount, import their lazy module or start their own requests.
  function panel(id: Section) {
    switch (id) {
      case 'sky':
        return (
          <div id="tonights-sky" className="mx-auto w-[90%] max-w-[1290px] scroll-mt-28">
            <ErrorBoundary name="TonightsSky" fallbackRender={({ retry }) => (
              <button type="button" className="lg-btn lg-surface" onClick={retry}>
                {t('skyTonight')} · {t('retry')}
              </button>
            )}>
              <Suspense fallback={<BelowFoldSkeleton />}>
                {belowFoldReady ? <TonightsSky /> : <BelowFoldSkeleton />}
              </Suspense>
            </ErrorBoundary>
          </div>
        );
      case 'signals':
        return <div className="relative z-10 mt-6"><SignalStrip apod={apod} iss={iss} neo={neo} earth={earth} /></div>;
      case 'overview':
        return <div className="mt-16 sm:mt-20">
          {belowFoldReady ? <MissionOverview iss={iss} neo={neo} apod={apod} onNavigate={onNavigate} /> : <BelowFoldSkeleton />}
        </div>;
      case 'earth':
        return <div className="mt-16 border-t border-line/60 pt-14 sm:mt-24 sm:pt-20">
          {belowFoldReady ? <EarthPreview resource={earth} onNavigate={onNavigate} /> : <BelowFoldSkeleton />}
        </div>;
      case 'discovery':
        return <div className="mt-16 border-t border-line/60 pt-14 sm:mt-24 sm:pt-20">
          {belowFoldReady ? <Discovery lang={lang} onNavigate={onNavigate} /> : <BelowFoldSkeleton />}
        </div>;
      case 'chat':
        return (
          <div className="mx-auto mt-16 max-w-[1400px] px-4 sm:px-6 lg:px-8">
            <div className="surface surface-highlight overflow-hidden p-6 sm:p-8">
              <div className="pointer-events-none absolute inset-0 grid-field opacity-50" aria-hidden="true" />
              <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-xl">
                  <p className="eyebrow">{t('wsChatGuestChip')}</p>
                  <h2 className="mt-2.5 text-[20px] font-semibold leading-snug tracking-[-0.02em] text-ink sm:text-[24px]">
                    {t('orb_chatTitle')}
                  </h2>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-ink-2">
                    {t('orb_skyHint')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/chat')}
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-atmo px-5 text-sm font-semibold text-[#04202b] transition-colors hover:bg-atmo-soft"
                >
                  {t('navAskNova')}
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          </div>
        );
    }
  }

  return (
    <div className="pb-4">
      <HomeHero onNavigate={onNavigate} />
      {visible.map(id => (
        <div key={id} data-home-section={id}>
          <Suspense fallback={<BelowFoldSkeleton />}>{panel(id)}</Suspense>
        </div>
      ))}
    </div>
  );
}
