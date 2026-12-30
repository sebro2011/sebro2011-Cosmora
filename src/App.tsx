/**
 * NOVA AI — application root (Phase 3A)
 * -----------------------------------------------------------------------------
 * Two surfaces, one product:
 *
 *   workspace  `/`, `/chat`, `/projects`, …  → AppShell + workspace surfaces
 *   explore    `/explore`, `/cosmovision`    → the preserved NASA science suite
 *
 * The science suite is loaded lazily so its components (and the three.js /
 * Leaflet / chart chunks behind them) never enter the workspace's first load.
 * `src/explore/ExploreApp.tsx` preserves the science destinations; News has a
 * dedicated `/news` hub, with the former Explore news URL retained as an alias.
 */
import { Suspense, useEffect, type LazyExoticComponent, type ReactElement } from 'react';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { useTranslation } from 'react-i18next';
import { navigate, normalisePath, useNavigate, useRoute, type AppRoute } from './app/router';
import AppShell from './app/AppShell';
import { ROUTE_LABEL_KEYS, navItemForRoute } from './app/navConfig';
import { usePersonalization } from './app/personalization';
import { useGlassHighlight } from './ui/useGlassHighlight';
import HomeSurface from './workspace/home/HomeSurface';
import RequireAuth from './auth/RequireAuth';
import NotFound from './workspace/NotFound';
import type { TabId } from './ui/navigation';
import { NovaMark } from './app/Brand';
import { WelcomeIntro } from './components/WelcomeIntro';
import { shouldStartWelcome } from './lib/welcome';
import { PosterEarth } from './components/hero/PosterEarth';
import ErrorBoundary from './ui/ErrorBoundary';
import SurfaceErrorFallback from './ui/SurfaceErrorFallback';

const ExploreApp = lazyWithRetry(() => import('./explore/ExploreAppRoute'));
// Chat carries the markdown chunk; keep account/search/settings/profile lazy too.
const ProfileSurface = lazyWithRetry(() => import('./workspace/profile/ProfileSurface'));
const SearchSurface = lazyWithRetry(() => import('./workspace/search/SearchSurface'));
const SettingsSurface = lazyWithRetry(() => import('./workspace/settings/SettingsSurface'));

const ChatSurface = lazyWithRetry(() => import('./workspace/chat/ChatSurface'));
// Load news-only styles alongside the lazy route; wait for both before rendering.
const NewsSurface = lazyWithRetry(async () => {
  const [surface] = await Promise.all([
    import('./workspace/news/NewsSurface'),
    import.meta.env ? import('./styles/workspace-news.css') : Promise.resolve(),
  ]);
  return surface;
});

// Astronomy modules: one lazy chunk each, so a reader who never opens a module
// never downloads its surface.
const MissionsSurface = lazyWithRetry(() => import('./workspace/modules/surfaces').then((m) => ({ default: m.MissionsSurface })));
const ObservationLogsSurface = lazyWithRetry(() => import('./workspace/modules/surfaces').then((m) => ({ default: m.ObservationLogsSurface })));
const ResearchJournalSurface = lazyWithRetry(() => import('./workspace/modules/surfaces').then((m) => ({ default: m.ResearchJournalSurface })));
const DeepSkyResearchSurface = lazyWithRetry(() => import('./workspace/modules/surfaces').then((m) => ({ default: m.DeepSkyResearchSurface })));
const ObservingPlanSurface = lazyWithRetry(() => import('./workspace/modules/surfaces').then((m) => ({ default: m.ObservingPlanSurface })));
const OrbitLabSurface = lazyWithRetry(() => import('./workspace/modules/OrbitLabSurface'));
const StarLibrarySurface = lazyWithRetry(() => import('./workspace/modules/StarLibrarySurface'));
const DocumentDetailSurface = lazyWithRetry(() => import('./workspace/documents/DocumentDetailSurface'));
// The L.I.F.E. engine surface (memory, skills, verification, security, benchmarks).
const IntelligenceSurface = lazyWithRetry(() => import('./workspace/intelligence/IntelligenceSurface'));
const RealityLabSurface = lazyWithRetry(() => import('./workspace/reality/RealityLabSurface'));
// COSMORA API Guardian: operational dashboard for dependency diagnostics.
const GuardianSurface = lazyWithRetry(() => import('./workspace/guardian/GuardianSurfaceRoute'));

const MODULE_SURFACES: Partial<Record<AppRoute['name'], LazyExoticComponent<() => ReactElement>>> = {
  projects: MissionsSurface,
  documents: ObservationLogsSurface,
  writing: ResearchJournalSurface,
  research: DeepSkyResearchSurface,
  code: OrbitLabSurface,
  knowledge: StarLibrarySurface,
  tasks: ObservingPlanSurface,
  intelligence: IntelligenceSurface,
  'reality-lab': RealityLabSurface,
  guardian: GuardianSurface,
};

/** Branded loading state for the Explore chunk (kept dark: Explore is dark). */
function ExploreLoading({ tab }: { tab: TabId }) {
  const { t } = useTranslation();
  const { prefs: { world } } = usePersonalization();
  const showHeroPoster = tab === 'home';
  if (showHeroPoster && shouldStartWelcome()) {
    return <div role="status" aria-label={t('loadingExplore')}><WelcomeIntro /></div>;
  }
  return (
    <div
      className="relative grid min-h-dvh place-items-center overflow-hidden"
      style={{ background: '#03060e', color: '#eef3fb' }}
      role="status"
      aria-live="polite"
    >
      {showHeroPoster && (
        <div className="pointer-events-none absolute inset-0">
          {world === 'earth' ? <PosterEarth /> : (
            <img src={'/images/orb-' + world + '.webp'} alt="" fetchPriority="high"
              style={{ position: 'absolute', right: '-6%', bottom: '-15%', width: 'min(85vw, 82vh)', opacity: 0.8 }} />
          )}
        </div>
      )}
      <div className="relative z-10 flex flex-col items-center gap-3">
        <NovaMark size={30} />
        <p className="font-mono text-[10px] uppercase tracking-[0.2em]" style={{ color: '#8294ad' }}>
          {t('loadingExplore', 'Loading explore')}
        </p>
      </div>
    </div>
  );
}

function ExploreSurface({ route }: { route: AppRoute }) {
  const navigate = useNavigate();
  const tab: TabId = route.tab ?? 'home';

  return (
    <ErrorBoundary
      name="ExploreSurface"
      resetKey={route.path}
      maxRetries={2}
      fallbackRender={(context) => <SurfaceErrorFallback context={context} tone="explore" />}
    >
      <Suspense fallback={<ExploreLoading tab={tab} />}>
        <ExploreApp
          tab={tab}
          onSelectTab={(next) => {
            navigate(next === 'home' ? '/explore' : next === 'space-shorts' ? '/cosmovision' : `/explore/${next}`);
          }}
          onExitToWorkspace={() => navigate('/workspace')}
          onOpenChat={() => navigate('/chat')}
        />
      </Suspense>
    </ErrorBoundary>
  );
}

/** Shared Suspense fallback for lazily-loaded surfaces. */
function SurfaceLoading({ label }: { label: string }) {
  return (
    <div className="nova-card p-6 text-[12.5px] text-ws-text-3" role="status" aria-live="polite">
      {label}
    </div>
  );
}

function ChatLoading() {
  const { t } = useTranslation();
  return <SurfaceLoading label={t('loadingChat', 'Loading chat…')} />;
}

function WorkspaceSurface({ route }: { route: AppRoute }) {
  const { t } = useTranslation();
  if (route.name === 'workspace') return <HomeSurface />;
  if (route.name === 'notFound') return <NotFound />;

  if (route.name === 'chat') {
    return (
      <Suspense fallback={<ChatLoading />}>
        <ChatSurface />
      </Suspense>
    );
  }

  if (route.name === 'search') {
    return (
      <Suspense fallback={<SurfaceLoading label={t('loadingSearch', 'Loading search…')} />}>
        <SearchSurface />
      </Suspense>
    );
  }

  if (route.name === 'news') {
    return (
      <Suspense fallback={<SurfaceLoading label={t('loadingSpaceNews', 'Loading space news…')} />}>
        <NewsSurface />
      </Suspense>
    );
  }

  if (route.name === 'settings') {
    return (
      <Suspense fallback={<SurfaceLoading label={t('loadingSettings', 'Loading settings…')} />}>
        <SettingsSurface />
      </Suspense>
    );
  }

  if (route.name === 'profile') {
    return (
      <Suspense fallback={<SurfaceLoading label={t('loadingProfile', 'Loading profile…')} />}>
        <ProfileSurface />
      </Suspense>
    );
  }

  // Search hits for cloud-backed documents use the detail id. The collection
  // route remains the device-local Observation Logs module.
  if (route.name === 'documents' && route.id) {
    return (
      <Suspense fallback={<SurfaceLoading label={t('wsDocumentLoading')} />}>
        <DocumentDetailSurface documentId={route.id} />
      </Suspense>
    );
  }

  const ModuleSurface = MODULE_SURFACES[route.name];
  if (ModuleSurface) {
    return (
      <Suspense fallback={<SurfaceLoading label={t('loadingModule', 'Loading module…')} />}>
        <ModuleSurface />
      </Suspense>
    );
  }

  // A route exists but has no surface yet — never render a blank page.
  return <NotFound />;
}

export default function App() {
  useGlassHighlight();
  const route = useRoute();
  const { t } = useTranslation();

  // Retired URLs keep working, but not as second addresses: each is rewritten
  // once so the address bar agrees with the canonical destination.
  // `/explore/assistant` was the old NOVA assistant tab → the chat workspace.
  // `/space-shorts` is CosmoVision's pre-rename URL → the canonical route.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const current = normalisePath(window.location.pathname);
    if (current === '/explore/assistant') {
      navigate('/chat', { replace: true });
      return;
    }
    if (current === '/explore/news') {
      navigate('/news', { replace: true });
      return;
    }
    if (current === '/space-shorts') {
      navigate('/cosmovision', { replace: true });
      window.history.replaceState(window.history.state, '', '/cosmovision?view=shorts');
    }
  }, [route.path]);

  // COSMORA is the product. It owns `/` and every science
  // destination; the NOVA workspace is a destination of its own at /workspace,
  // and NOVA's astronomy assistant is a tab inside Explore (as it always was).
  if (route.name === 'home') return <ExploreSurface route={{ ...route, tab: 'home' }} />;
  if (route.name === 'explore') return <ExploreSurface route={route} />;

  const titleKey =
    route.name === 'chat' && route.mode === 'forge'
      ? 'hfTitle'
      : ROUTE_LABEL_KEYS[route.name] ?? navItemForRoute(route.name)?.labelKey;
  const workspace = (
    <AppShell route={route}>
      <ErrorBoundary
        name={`WorkspaceSurface:${route.name}`}
        resetKey={route.path}
        maxRetries={2}
        fallbackRender={(context) => <SurfaceErrorFallback context={context} tone="workspace" />}
      >
        <WorkspaceSurface route={route} />
      </ErrorBoundary>
    </AppShell>
  );

  // COSMORA/Explore stays public; the NOVA workspace shell waits for this
  // browser's store to open. There is no account to hold the door: the gate is
  // a loading card, not a form.
  return (
    <ErrorBoundary
      name={`WorkspaceAccess:${route.name}`}
      resetKey={route.path}
      maxRetries={2}
      fallbackRender={(context) => <SurfaceErrorFallback context={context} tone="workspace" />}
    >
      <RequireAuth title={t(titleKey ?? 'wsNotFoundTitle')}>{workspace}</RequireAuth>
    </ErrorBoundary>
  );
}
