/**
 * Space News — real astronomy/spaceflight headlines + arXiv papers.
 *
 * Data comes from `/api/news` and `/api/news/papers`, which aggregate
 * Spaceflight News (no key), GNews, NewsAPI and The Guardian server-side. The
 * browser only ever learns *which* providers are configured.
 *
 * Honesty contract, same as the rest of the workspace:
 *   - nothing is cached in the client, so a reload always asks the server;
 *   - an unconfigured provider is shown as "no key" with the env var to set;
 *   - a failed provider is shown as "unreachable", and its stories are absent;
 *   - if the whole feed fails the panel says so and offers a retry;
 *   - every story links to its publisher, and "Ask NOVA" quotes only the title
 *     and summary that the server received.
 */
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  ExternalLink,
  Film,
  LayoutGrid,
  List,
  Loader2,
  MessageSquare,
  Newspaper,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { navigate } from '../../app/router';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { fillTemplate, formatDate } from './newsFormat';

// Re-exported so the surface's public shape is unchanged for existing callers.
export { fillTemplate, formatDate } from './newsFormat';
import { queuePrompt, queueThinking } from '../chat/pendingPrompt';

const NasaLiveFeed = lazyWithRetry(() => import('../../components/NasaNewsFeed.jsx'));
const NasaArchiveExplorer = lazyWithRetry(() => import('../../components/NASANewsExplorer.jsx'));
const CosmicCalendar = lazyWithRetry(() => import('../../components/CosmicCalendar.jsx'));
const NewsVideos = lazyWithRetry(() => import('./NewsVideos'));

export type NewsTopic = 'all' | 'missions' | 'universe' | 'earth';
type NewsView = 'headlines' | 'videos' | 'nasa' | 'archive' | 'papers' | 'events';

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  imageUrl: string | null;
  /** The story's own video, or `null`. Older cached payloads may omit it. */
  videoUrl?: string | null;
  sourceId: string;
  sourceLabel: string;
  publishedAt: string | null;
}

export interface PaperItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  authors: string[];
  publishedAt: string | null;
  categories: string[];
}

interface SourceReport {
  id: string;
  label: string;
  envVar: string | null;
  docs: string;
  configured: boolean;
  state: 'ok' | 'unconfigured' | 'error';
  count: number;
}

interface NewsPayload {
  ok: boolean;
  items: NewsItem[];
  sources: SourceReport[];
  snapshot?: { fetchedAt: string };
  generatedAt?: string;
  cached?: boolean;
}

interface PapersPayload {
  ok: boolean;
  items: PaperItem[];
  cached?: boolean;
}

const NEWS_TICKER_INTERVAL_MS = 7000;

const NEWS_VIEWS: Array<{ id: NewsView; labelKey: string; icon: typeof Newspaper }> = [
  { id: 'headlines', labelKey: 'wsNewsTabHeadlines', icon: Newspaper },
  { id: 'videos', labelKey: 'wsNewsTabVideos', icon: Film },
  { id: 'nasa', labelKey: 'wsNewsTabNasa', icon: Radio },
  { id: 'archive', labelKey: 'wsNewsTabArchive', icon: Archive },
  { id: 'papers', labelKey: 'wsNewsTabPapers', icon: BookOpen },
  { id: 'events', labelKey: 'wsNewsTabEvents', icon: CalendarDays },
];

const TOPICS: { id: NewsTopic; labelKey: string }[] = [
  { id: 'all', labelKey: 'wsNewsTopicAll' },
  { id: 'missions', labelKey: 'wsNewsTopicMissions' },
  { id: 'universe', labelKey: 'wsNewsTopicUniverse' },
  { id: 'earth', labelKey: 'wsNewsTopicEarth' },
];

function askNova(prompt: string) {
  if (!queuePrompt(prompt)) return;
  queueThinking('thinking');
  navigate('/chat');
}

function SourceChip({ source, archived }: { source: SourceReport; archived?: boolean }) {
  const { t } = useTranslation();
  const hint = source.configured
    ? source.state === 'error'
      ? t('wsNewsStateError')
      : t('wsNewsSourceCount', { count: source.count })
    : source.envVar
      ? t('wsNewsAddKey', { env: source.envVar })
      : t('wsNewsNoKey');

  return (
    <span
      className={`nova-news-source ${source.configured ? '' : 'nova-news-source--off'} ${
        source.state === 'error' ? 'nova-news-source--error' : ''
      }`}
      title={hint}
    >
      <span className="nova-dot" aria-hidden="true" />
      {source.label}
      <span className="nova-news-source__state">
        {source.configured
          ? source.state === 'error'
            ? t('wsNewsStateError')
            : t(archived ? 'wsNewsSaved' : 'wsNewsStateOk')
          : t('wsNewsNoKey')}
      </span>
    </span>
  );
}

/**
 * What can actually be embedded for a story: a YouTube id (played in a
 * `youtube-nocookie` iframe, which the CSP allows) or a direct video file.
 *
 * Anything else — a publisher page, an audio enclosure, a `javascript:` string
 * — returns `null`, so the play button only exists where playback can work. A
 * story whose source sent no video therefore renders exactly as it did before.
 */
export type NewsVideo = { kind: 'youtube'; id: string } | { kind: 'file'; url: string };

export function describeNewsVideo(url: string | null | undefined): NewsVideo | null {
  if (!url || typeof url !== 'string') return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return null;
    const { hostname, pathname, searchParams } = parsed;
    const youtube = ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(hostname);
    const privacy = ['youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(hostname);
    let id: string | null | undefined;
    if (hostname === 'youtu.be') id = pathname.slice(1).replace(/\/$/, '');
    else if (youtube && pathname === '/watch' && searchParams.getAll('v').length === 1) id = searchParams.get('v');
    else if (youtube || privacy) id = pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})\/?$/)?.[1];
    else if (/\.(?:mp4|webm|ogv|mov)$/i.test(pathname)) return { kind: 'file', url };
    return id && /^[\w-]{11}$/.test(id) ? { kind: 'youtube', id } : null;
  } catch { return null; }
}

/** The inline player. `title` is the story headline, so the frame is named. */
function NewsVideoFrame({ video, title }: { video: NewsVideo; title: string }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  if (failed) return <p role="alert" className="p-4 text-sm">{t('wsNewsVideoUnavailable')}</p>;
  return (
    <div className="nova-news-card__video">
      {video.kind === 'youtube' ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`}
          title={title}
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
      ) : (
        // Provider-supplied third-party clips arrive without caption tracks, and
        // the app must not claim captions it does not have. The ARIA label names
        // the clip so the media is still identifiable without seeing it.
        // eslint-disable-next-line jsx-a11y/media-has-caption -- third-party clips ship no caption track
        <video src={video.url} aria-label={title} controls autoPlay playsInline preload="metadata" onError={() => setFailed(true)} />
      )}
    </div>
  );
}

/**
 * A headline's media slot: its photo, with a play button when the source also
 * published a video. Playback starts in place, so the reader never leaves the
 * hub to find out whether the story has a video.
 */
function NewsCardMedia({ item, playLabel, playing, onPlay }: {
  item: NewsItem; playLabel: string; playing: boolean; onPlay: () => void;
}) {
  const video = describeNewsVideo(item.videoUrl);

  if (playing && video) return <NewsVideoFrame video={video} title={item.title} />;

  return (
    <div className="nova-news-card__media">
      <NewsPhoto item={item} variant="card" />
      {video ? (
        <button type="button" className="nova-news-card__play" onClick={onPlay} aria-label={playLabel}>
          <Play size={18} strokeWidth={0} fill="currentColor" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/** “Video” chip used by the ticker meta and the card meta. */
function VideoFlag({ label }: { label: string }) {
  return <span className="nova-news-video-flag">{label}</span>;
}

function NewsPhoto({ item, variant }: { item: NewsItem; variant: 'card' | 'ticker' }) {
  const [failed, setFailed] = useState(false);
  const base = variant === 'card' ? 'nova-news-card__image' : 'nova-news-ticker__photo';

  if (!item.imageUrl || failed) {
    return (
      <div className={`${base} ${base}--fallback`} aria-hidden="true">
        <Newspaper size={variant === 'card' ? 17 : 14} strokeWidth={1.6} />
        {variant === 'card' ? <span>{item.sourceLabel || item.sourceId}</span> : null}
      </div>
    );
  }

  return (
    <img
      className={base}
      src={item.imageUrl}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      data-news-photo={item.id}
      onError={() => setFailed(true)}
    />
  );
}

function NewsTicker({ items, language, archived }: { items: NewsItem[]; language: string; archived: boolean }) {
  const { t } = useTranslation();
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const reading = focused || hovered;
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const activeIndexSafe = items.length > 0 ? activeIndex % items.length : 0;
  const activeItem = items[activeIndexSafe];

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updatePreference = () => setPrefersReducedMotion(media.matches);
    updatePreference();
    media.addEventListener?.('change', updatePreference);
    return () => media.removeEventListener?.('change', updatePreference);
  }, []);

  useEffect(() => {
    if (items.length < 2 || paused || reading || prefersReducedMotion || typeof window === 'undefined') return;
    const timer = window.setInterval(() => {
      setActiveIndex((index) => (index + 1) % items.length);
    }, NEWS_TICKER_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [items.length, paused, reading, prefersReducedMotion, activeIndexSafe]);

  if (!activeItem) return null;

  const move = (step: number) => {
    if (items.length < 2) return;
    setActiveIndex((index) => (index + step + items.length) % items.length);
  };

  return (
    <section
      className={`nova-news-ticker mt-5 ${paused || reading ? 'nova-news-ticker--paused' : ''}`}
      aria-label={t('wsNewsTickerEyebrow')}
      onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true); }}
      onPointerLeave={() => setHovered(false)}
    >
      <div className="nova-news-ticker__label">
        <span className="nova-news-ticker__eyebrow">
          <Sparkles size={14} strokeWidth={2} aria-hidden="true" />
          {t('wsNewsTickerEyebrow')}
        </span>
        <span className="nova-news-ticker__latest">
          <span className="nova-news-ticker__dot" aria-hidden="true" />
          {t(archived ? 'wsNewsSaved' : 'wsNewsTickerLatest')}
        </span>
      </div>

      <div className="nova-news-ticker__story" key={activeItem.id} aria-live="off">
        <NewsPhoto item={activeItem} variant="ticker" />
        <div className="nova-news-ticker__copy">
          <p className="nova-news-ticker__meta">
            <span>{activeItem.sourceLabel || activeItem.sourceId}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={activeItem.publishedAt ?? undefined}>
              {formatDate(activeItem.publishedAt, language) || '—'}
            </time>
            {describeNewsVideo(activeItem.videoUrl ?? null) ? <VideoFlag label={t('wsNewsVideoBadge')} /> : null}
          </p>
          <a className="nova-news-ticker__title" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} href={activeItem.url} target="_blank" rel="noopener noreferrer">
            <span>{activeItem.title}</span>
            <ArrowUpRight size={15} strokeWidth={1.9} aria-hidden="true" />
          </a>
          {activeItem.summary ? <p className="nova-news-ticker__summary">{activeItem.summary}</p> : null}
        </div>
      </div>

      <div className="nova-news-ticker__controls" role="group" aria-label={t('wsNewsTickerEyebrow')}>
        <span className="nova-news-ticker__position">
          {t('wsNewsTickerPosition', { current: activeIndexSafe + 1, total: items.length })}
        </span>
        <button
          type="button"
          className="nova-news-ticker__button"
          aria-label={t('wsNewsTickerPrevious')}
          onClick={() => move(-1)}
          disabled={items.length < 2}
        >
          <ChevronLeft size={15} strokeWidth={2} aria-hidden="true" />
        </button>
        {!prefersReducedMotion && items.length > 1 ? (
          <button
            type="button"
            className="nova-news-ticker__button"
            aria-label={paused ? t('wsNewsTickerPlay') : t('wsNewsTickerPause')}
            aria-pressed={paused}
            onClick={() => setPaused((value) => !value)}
          >
            {paused ? <Play size={13} fill="currentColor" aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
          </button>
        ) : null}
        <button
          type="button"
          className="nova-news-ticker__button"
          aria-label={t('wsNewsTickerNext')}
          onClick={() => move(1)}
          disabled={items.length < 2}
        >
          <ChevronRight size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      {!prefersReducedMotion && items.length > 1 ? (
        <span
          key={`progress-${activeItem.id}`}
          className="nova-news-ticker__progress"
          style={{ animationDuration: `${NEWS_TICKER_INTERVAL_MS}ms` }}
          aria-hidden="true"
        />
      ) : null}
    </section>
  );
}

export default function NewsSurface() {
  const { t, i18n } = useTranslation();
  const language = i18n.language || 'en';
  const [view, setView] = useState<NewsView>('headlines');
  const [topic, setTopic] = useState<NewsTopic>('all');
  const [news, setNews] = useState<{
    status: 'loading' | 'ready' | 'error';
    items: NewsItem[];
    sources: SourceReport[];
    generatedAt?: string;
    snapshotAt?: string;
    cached?: boolean;
  }>({ status: 'loading', items: [], sources: [] });
  const [papers, setPapers] = useState<{ status: 'loading' | 'ready' | 'error'; items: PaperItem[] }>({
    status: 'loading',
    items: [],
  });
  const [attempt, setAttempt] = useState(0);
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [compact, setCompact] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [videoAttempt, setVideoAttempt] = useState(0);
  const [papersAttempt, setPapersAttempt] = useState(0);
  const [papersRequested, setPapersRequested] = useState(false);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 25000);
    setPlayingId(null);
    setNews({ status: 'loading', items: [], sources: [] });
    void (async () => {
      try {
        const response = await fetch(`/api/news?topic=${topic}&limit=30`, {
          headers: { Accept: 'application/json' }, signal: controller.signal,
        });
        const payload = (await response.json()) as NewsPayload;
        if (!alive) return;
        if (!response.ok || payload.ok !== true) {
          setNews({
            status: 'error',
            items: [],
            sources: Array.isArray(payload?.sources) ? payload.sources : [],
          });
          return;
        }
        setNews({
          status: 'ready',
          items: Array.isArray(payload.items) ? payload.items : [],
          sources: Array.isArray(payload.sources) ? payload.sources : [],
          generatedAt: payload.generatedAt,
          snapshotAt: payload.snapshot?.fetchedAt,
          cached: payload.cached === true,
        });
      } catch {
        if (alive) setNews({ status: 'error', items: [], sources: [] });
      } finally { window.clearTimeout(timeout); }
    })();
    return () => {
      alive = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [topic, attempt]);

  useEffect(() => {
    if (!papersRequested) return;
    let alive = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 25000);
    setPapers({ status: 'loading', items: [] });
    void (async () => {
      try {
        const response = await fetch('/api/news/papers?limit=6', { signal: controller.signal, headers: { Accept: 'application/json' } });
        const payload = (await response.json()) as PapersPayload;
        if (!alive) return;
        if (!response.ok || payload.ok !== true) {
          setPapers({ status: 'error', items: [] });
          return;
        }
        setPapers({ status: 'ready', items: Array.isArray(payload.items) ? payload.items : [] });
      } catch {
        if (alive) setPapers({ status: 'error', items: [] });
      } finally { window.clearTimeout(timeout); }
    })();
    return () => {
      alive = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [papersRequested, papersAttempt]);

  const retry = useCallback(() => {
    if (view === 'papers') setPapersAttempt(value => value + 1);
    else if (view === 'videos') setVideoAttempt(value => value + 1);
    else setAttempt(value => value + 1);
  }, [view]);

  // Only show publishers represented in the current feed as filter choices.
  const sourceOptions = Array.from(
    new Map(news.items.map((item) => [item.sourceId, item.sourceLabel || item.sourceId])).entries(),
  );
  // A filter that no longer matches (after a topic change or refresh) falls back to all.
  const activeSource = sourceOptions.some(([id]) => id === sourceFilter) ? sourceFilter : 'all';
  const query = search.trim().toLocaleLowerCase(language);
  const visibleItems = news.items.filter(item => {
    if (activeSource !== 'all' && item.sourceId !== activeSource) return false;
    return !query || [item.title, item.summary, item.sourceLabel || item.sourceId]
      .some(value => value?.toLocaleLowerCase(language).includes(query));
  });
  const archived = Boolean(news.snapshotAt);
  const timestamp = news.snapshotAt || news.generatedAt;
  const updated = timestamp && Number.isFinite(Date.parse(timestamp))
    ? t(archived ? 'wsNewsSnapshot' : 'wsNewsUpdated', {
        time: new Date(timestamp).toLocaleString(language, {
          ...(archived ? { day: 'numeric', month: 'short', year: 'numeric' } as const : {}),
          hour: '2-digit', minute: '2-digit',
        }),
      })
    : '';
  const refreshing = view === 'headlines' ? news.status === 'loading' : view === 'papers' && papers.status === 'loading';
  const clearFilters = () => {
    setSearch('');
    setSourceFilter('all');
    setPlayingId(null);
  };

  return (
    <div className="nova-news-hub mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ws-text-3">{t('wsWorkspace')}</p>
          <h1 className="mt-1.5 flex items-center gap-2 text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ws-text">
            <Newspaper size={22} strokeWidth={1.9} aria-hidden="true" className="text-ws-accent-ink" />
            {t('wsNewsTitle')}
          </h1>
          <p className="mt-2 max-w-[46rem] text-[13px] leading-relaxed text-ws-text-2">{t('wsNewsSubtitle')}</p>
        </div>
        {(view === 'headlines' || view === 'papers' || view === 'videos') ? (
          <button type="button" className="nova-btn nova-btn--secondary" onClick={retry} disabled={refreshing}>
            <RefreshCw size={13} strokeWidth={2} aria-hidden="true" />
            {t('wsNewsRefresh')}
          </button>
        ) : null}
      </header>

      <div className="mt-5">
        <div className="nova-collections" role="group" aria-label={t('wsNewsCollections')}>
          {NEWS_VIEWS.map(({ id, labelKey, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`nova-chip inline-flex items-center gap-1.5 ${view === id ? 'nova-chip--active' : ''}`}
              aria-pressed={view === id}
              onClick={() => {
                if (id === 'papers') setPapersRequested(true);
                if (view !== id) setPlayingId(null);
                setView(id);
              }}
            >
              <Icon size={13} strokeWidth={1.9} aria-hidden="true" />
              {t(labelKey)}
            </button>
          ))}
        </div>
      </div>

      {view === 'headlines' && <section aria-label={t('wsNewsTabHeadlines')}>
      {news.status === 'ready' && visibleItems.length > 0 && !query && activeSource === 'all' && (
        <NewsTicker items={visibleItems} language={language} archived={archived} />
      )}
      <div className="nova-news-tools mt-4">
        <label className="nova-news-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" value={search} maxLength={120} aria-label={t('wsNewsSearch')}
            placeholder={t('wsNewsSearch')} onChange={event => {
              setPlayingId(null);
              setSearch(event.target.value);
            }} />
        </label>
        {sourceOptions.length > 1 && (
          <select aria-label={t('wsNewsSourceFilter')} value={activeSource}
            onChange={event => { setSourceFilter(event.target.value); setPlayingId(null); }}>
            <option value="all">{t('wsNewsSourceAll')}</option>
            {sourceOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        )}
        <div className="nova-news-layout" role="group" aria-label={t('wsNewsTabHeadlines')}>
          {[LayoutGrid, List].map((Icon, index) => {
            const label = t(index ? 'wsNewsList' : 'wsNewsGrid');
            return <button type="button" key={label} aria-pressed={compact === Boolean(index)}
              aria-label={label} title={label} onClick={() => setCompact(Boolean(index))}>
              <Icon size={17} aria-hidden="true" />
            </button>;
          })}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label={t('wsNewsCategoryFilter')}>
        {TOPICS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`nova-chip ${topic === entry.id ? 'nova-chip--active' : ''}`}
            aria-pressed={topic === entry.id}
            onClick={() => { setTopic(entry.id); setSourceFilter('all'); }}
          >
            {t(entry.labelKey)}
          </button>
        ))}
        {updated ? <span className="ml-auto text-xs text-ws-text-2">{updated}</span> : null}
        {news.cached ? <span className="nova-chip nova-chip--muted">{t('wsNewsCached')}</span> : null}
      </div>

      {news.status === 'ready' && news.items.length > 0 && (
        <div className="nova-news-count mt-3">
          <span role="status">{t('wsNewsSourceCount', { count: visibleItems.length })}</span>
          {(query || activeSource !== 'all') && (
            <button type="button" className="nova-btn nova-btn--ghost" onClick={clearFilters}>
              <X size={14} aria-hidden="true" />{t('wsNewsReset')}
            </button>
          )}
        </div>
      )}
      {news.status === 'ready' && news.sources.length > 0 && (
        <details className="nova-news-sources">
          <summary>{t('wsNewsSourcesTitle')} ({news.sources.length})</summary>
          <p className="my-2 text-xs text-ws-text-3">{t('wsNewsSourcesBody')}</p>
          <div className="flex flex-wrap gap-2">
            {news.sources.map(source => <SourceChip key={source.id} source={source} archived={archived} />)}
          </div>
        </details>
      )}

      {news.status === 'loading' ? (
        <p className="nova-card mt-4 flex items-center gap-2 p-5 text-[12.5px] text-ws-text-3" role="status">
          <Loader2 size={13} strokeWidth={2} className="nova-spin" aria-hidden="true" />
          {t('wsNewsLoading')}
        </p>
      ) : null}

      {news.status === 'error' ? (
        <div className="nova-card mt-4 p-5" role="alert">
          <p className="flex items-center gap-2 text-[13px] font-medium text-ws-text">
            <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" className="text-ws-accent-ink" />
            {t('wsNewsError')}
          </p>
          {news.sources.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {news.sources.map((source) => (
                <SourceChip key={source.id} source={source} />
              ))}
            </div>
          ) : null}
          <button type="button" className="nova-btn nova-btn--secondary mt-3" onClick={retry}>
            <RefreshCw size={12} strokeWidth={2} aria-hidden="true" />
            {t('wsNewsRetry')}
          </button>
        </div>
      ) : null}

      {news.status === 'ready' && news.items.length === 0 ? (
        <div className="nova-card mt-4 p-5">
          <p className="text-[13px] font-medium text-ws-text">{t('wsNewsEmpty')}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ws-text-3">{t('wsNewsEmptyBody')}</p>
        </div>
      ) : null}

      {news.status === 'ready' && news.items.length > 0 && !visibleItems.length && (
        <p className="nova-card mt-4 p-5 text-sm">{t('wsNewsNoMatches')}</p>
      )}

      {news.status === 'ready' && visibleItems.length > 0 ? (
        <ul className="nova-news-grid mt-4 list-none p-0" data-layout={compact ? 'list' : 'grid'}>
          {visibleItems.map((item) => {
            const prompt = fillTemplate(t('wsNewsAskPrompt'), {
              source: item.sourceLabel || item.sourceId,
              date: formatDate(item.publishedAt, language) || '—',
              title: item.title,
              summary: item.summary || '—',
            });
            return (
              <li key={item.id} className="nova-news-card">
                <NewsCardMedia item={item} playLabel={t('wsNewsPlayVideo')} playing={playingId === item.id}
                  onPlay={() => setPlayingId(item.id)} />
                <div className="nova-news-card__body">
                  <p className="nova-news-card__meta">
                    <span>{item.sourceLabel || item.sourceId}</span>
                    {playingId === item.id && <button type="button" className="nova-stop-video"
                      onClick={() => setPlayingId(null)} aria-label={t('wsNewsCloseVideo')}>
                      <X size={16} aria-hidden="true" />
                    </button>}
                    <span aria-hidden="true">·</span>
                    <time dateTime={item.publishedAt ?? undefined}>{formatDate(item.publishedAt, language)}</time>
                    {describeNewsVideo(item.videoUrl) ? <VideoFlag label={t('wsNewsVideoBadge')} /> : null}
                  </p>
                  <a className="nova-news-card__title" href={item.url} target="_blank" rel="noopener noreferrer">
                    {item.title}
                  </a>
                  {item.summary ? <p className="nova-news-card__summary">{item.summary}</p> : null}
                  <div className="nova-news-card__actions">
                    <button type="button" className="nova-btn nova-btn--secondary" onClick={() => askNova(prompt)}>
                      <MessageSquare size={12} strokeWidth={2} aria-hidden="true" />
                      {t('wsNewsAsk')}
                    </button>
                    <a className="nova-news-card__link" href={item.url} target="_blank" rel="noopener noreferrer">
                      {t('wsNewsOpen')}
                      <ExternalLink size={11} strokeWidth={2} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      </section>}

      {view === 'videos' && <section id="nova-news-panel-videos" aria-label={t('wsNewsTabVideos')} className="mt-4">
        <Suspense fallback={<p className="nova-card flex items-center gap-2 p-5 text-[12.5px] text-ws-text-3" role="status"><Loader2 size={13} className="nova-spin" aria-hidden="true" />{t('wsNewsVideosLoading')}</p>}>
          <NewsVideos attempt={videoAttempt} onAsk={askNova} />
        </Suspense>
      </section>}

      {view === 'papers' && <section id="nova-news-panel-papers" aria-labelledby="nova-papers-heading" className="nova-card mt-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2
              id="nova-papers-heading"
              className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.01em] text-ws-text"
            >
              <BookOpen size={16} strokeWidth={1.9} aria-hidden="true" className="text-ws-accent-ink" />
              {t('wsNewsPapersTitle')}
            </h2>
            <p className="mt-1 max-w-[42rem] text-[11.5px] leading-relaxed text-ws-text-3">
              {t('wsNewsPapersSubtitle')}
            </p>
          </div>
        </div>

        {papers.status === 'loading' ? (
          <p className="mt-3 flex items-center gap-2 text-[12px] text-ws-text-3" role="status">
            <Loader2 size={12} strokeWidth={2} className="nova-spin" aria-hidden="true" />
            {t('wsNewsLoading')}
          </p>
        ) : null}

        {papers.status === 'error' ? (
          <p className="mt-3 flex items-center gap-2 text-[12px] text-ws-text-2" role="alert">
            <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" />
            {t('wsNewsPapersError')}
          </p>
        ) : null}

        {papers.status === 'ready' && papers.items.length === 0 ? (
          <p className="mt-3 text-[12px] text-ws-text-3">{t('wsNewsPapersEmpty')}</p>
        ) : null}

        {papers.status === 'ready' && papers.items.length > 0 ? (
          <ul className="mt-3 flex list-none flex-col gap-3 p-0">
            {papers.items.map((paper) => {
              const prompt = fillTemplate(t('wsNewsPaperPrompt'), {
                title: paper.title,
                authors: paper.authors.join(', ') || '—',
                summary: paper.summary || '—',
              });
              return (
                <li key={paper.id} className="nova-paper">
                  <a className="nova-paper__title" href={paper.url} target="_blank" rel="noopener noreferrer">
                    {paper.title}
                    <ArrowUpRight size={12} strokeWidth={2} aria-hidden="true" />
                  </a>
                  <p className="nova-paper__meta">
                    {paper.authors.length > 0 ? t('wsNewsPaperAuthors', { count: paper.authors.length }) : ''}
                    {paper.categories.length > 0 ? ` · ${paper.categories.join(' · ')}` : ''}
                    {paper.publishedAt ? ` · ${formatDate(paper.publishedAt, language)}` : ''}
                  </p>
                  {paper.summary ? <p className="nova-paper__summary">{paper.summary}</p> : null}
                  <button type="button" className="nova-btn nova-btn--secondary mt-2" onClick={() => askNova(prompt)}>
                    <MessageSquare size={12} strokeWidth={2} aria-hidden="true" />
                    {t('wsNewsPaperAsk')}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>}

      {view === 'nasa' && <section id="nova-news-panel-nasa" aria-label={t('wsNewsTabNasa')} className="mt-4">
        <Suspense fallback={<p className="nova-card flex items-center gap-2 p-5 text-[12.5px] text-ws-text-3" role="status"><Loader2 size={13} className="nova-spin" aria-hidden="true" />{t('wsNewsNasaLoading')}</p>}>
          <NasaLiveFeed />
        </Suspense>
      </section>}

      {view === 'archive' && <section id="nova-news-panel-archive" aria-label={t('wsNewsTabArchive')} className="mt-4">
        <Suspense fallback={<p className="nova-card flex items-center gap-2 p-5 text-[12.5px] text-ws-text-3" role="status"><Loader2 size={13} className="nova-spin" aria-hidden="true" />{t('wsNewsArchiveLoading')}</p>}>
          <NasaArchiveExplorer />
        </Suspense>
      </section>}

      {view === 'events' && <section id="nova-news-panel-events" aria-label={t('wsNewsTabEvents')} className="mt-4">
        <Suspense fallback={<p className="nova-card flex items-center gap-2 p-5 text-[12.5px] text-ws-text-3" role="status"><Loader2 size={13} className="nova-spin" aria-hidden="true" />{t('wsNewsEventsLoading')}</p>}>
          <CosmicCalendar lang={language.slice(0, 2)} />
        </Suspense>
      </section>}

      {(view === 'headlines' || view === 'papers') && <p className="mt-4 text-[11px] leading-relaxed text-ws-text-3">{t('wsNewsOfflineNote')}</p>}
    </div>
  );
}
