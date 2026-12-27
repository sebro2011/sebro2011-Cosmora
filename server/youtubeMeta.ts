/**
 * YouTube duration lookup for CosmoVision submissions.
 *
 * Two problems used to live in `server.ts`:
 *
 *  1. The only source was the watch page HTML scraped for `lengthSeconds`. That
 *     breaks on every markup experiment, on consent interstitials, and on bot
 *     challenges — and a failure there looked exactly like "the video is gone".
 *  2. Nothing was cached. A video's length never changes, yet every submission
 *     re-fetched it, straight into YouTube's 30/min per-IP ceiling from one
 *     server IP.
 *
 * The repository already supports `YOUTUBE_API_KEY` for `/api/space-videos`, so
 * when the key is present this uses the official Data API v3
 * (`contentDetails.duration`, ISO 8601). The watch page remains the fallback for
 * key-less deployments, and the result of either path is cached by video id.
 */

export const YOUTUBE_ID_RE =
  /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|shorts\/|watch\?(?:.*&)?v=|.*v=))([A-Za-z0-9_-]{11})/;

/** A video's duration is immutable, so the entry only expires to bound memory. */
export const DURATION_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** At ~100 bytes each this is well under 100 KB. */
export const DURATION_CACHE_MAX = 500;

export const YOUTUBE_META_TIMEOUT_MS = 15_000;

export type DurationSource = 'data-api' | 'watch-page' | 'cache';

export interface DurationRecord {
  durationSeconds: number;
  source: Exclude<DurationSource, 'cache'>;
  fetchedAt: number;
}

export interface DurationCache {
  get(videoId: string): DurationRecord | null;
  set(videoId: string, record: DurationRecord): void;
  clear(): void;
  size(): number;
}

export function createDurationCache(options: {
  ttlMs?: number;
  max?: number;
  now?: () => number;
} = {}): DurationCache {
  const ttlMs = options.ttlMs ?? DURATION_CACHE_TTL_MS;
  const max = options.max ?? DURATION_CACHE_MAX;
  const now = options.now ?? Date.now;
  const entries = new Map<string, DurationRecord>();

  return {
    get(videoId) {
      const record = entries.get(videoId);
      if (!record) return null;
      if (now() - record.fetchedAt >= ttlMs) {
        entries.delete(videoId);
        return null;
      }
      // Refresh insertion order so the eviction below is LRU-ish.
      entries.delete(videoId);
      entries.set(videoId, record);
      return record;
    },
    set(videoId, record) {
      entries.delete(videoId);
      entries.set(videoId, record);
      while (entries.size > max) {
        const oldest = entries.keys().next();
        if (oldest.done) break;
        entries.delete(oldest.value);
      }
    },
    clear() {
      entries.clear();
    },
    size() {
      return entries.size;
    },
  };
}

/** The process-wide cache used by the route. */
export const durationCache = createDurationCache();

export function extractYouTubeId(url: string): string | null {
  const match = YOUTUBE_ID_RE.exec(url.trim());
  return match ? match[1] : null;
}

/**
 * ISO 8601 duration (`PT1H2M3S`) → seconds. Returns null for anything that is
 * not a whole-second duration, so a malformed payload is never reported as 0.
 */
export function parseIsoDuration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match;
  if (!days && !hours && !minutes && !seconds) return null;
  const total =
    Number(days ?? 0) * 86_400 +
    Number(hours ?? 0) * 3_600 +
    Number(minutes ?? 0) * 60 +
    Number(seconds ?? 0);
  return total > 0 ? total : null;
}

// ytInitialPlayerResponse is embedded in the watch page HTML; lengthSeconds lives
// under videoDetails or microformat.playerMetadata depending on the page variant.
export function parseYoutubeDuration(html: string): number | null {
  const candidates: string[] = [];
  const marker = 'ytInitialPlayerResponse';
  const start = html.indexOf(marker);
  if (start !== -1) {
    const after = html.slice(start + marker.length);
    const brace = after.indexOf('{');
    if (brace !== -1) {
      let depth = 0;
      let end = -1;
      for (let i = brace; i < after.length; i++) {
        if (after[i] === '{') depth++;
        else if (after[i] === '}') {
          depth--;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }
      if (end !== -1) candidates.push(after.slice(brace, brace + end + 1));
    }
  }
  // Fallback microformat duration (ISO 8601 PT#M#S)
  const iso = html.match(/"lengthSeconds"\s*:\s*"?(\d+)"?/);
  if (iso) return Number(iso[1]);
  for (const blob of candidates) {
    const direct = blob.match(/"lengthSeconds"\s*:\s*(\d+)/);
    if (direct) return Number(direct[1]);
    const micro = blob.match(/"lengthSeconds"\s*:\s*"?(\d+)"?/);
    if (micro) return Number(micro[1]);
  }
  return null;
}

export interface ResolveDurationOptions {
  fetchImpl?: typeof fetch;
  apiKey?: string;
  cache?: DurationCache;
  now?: () => number;
  timeoutMs?: number;
}

export interface ResolvedDuration {
  videoId: string;
  durationSeconds: number;
  source: DurationSource;
}

export type YoutubeMetaError =
  | 'video-not-found'
  | 'youtube-timeout'
  | 'youtube-unreachable'
  | 'youtube-unavailable';

class YoutubeMetaFailure extends Error {
  constructor(public readonly code: YoutubeMetaError) {
    super(code);
    this.name = 'YoutubeMetaFailure';
  }
}

export function isYoutubeMetaError(error: unknown): error is YoutubeMetaFailure {
  return error instanceof YoutubeMetaFailure;
}

function withTimeout(timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, done: () => clearTimeout(timer), controller };
}

/** Data API v3: one quota unit per call, and it reports the duration exactly. */
async function fromDataApi(
  videoId: string,
  apiKey: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number | null> {
  const url = new URL('https://www.googleapis.com/youtube/v3/videos');
  url.searchParams.set('part', 'contentDetails');
  url.searchParams.set('id', videoId);
  url.searchParams.set('key', apiKey);
  const scope = withTimeout(timeoutMs);
  try {
    const response = await fetchImpl(url.toString(), { signal: scope.signal });
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      items?: Array<{ contentDetails?: { duration?: string } }>;
    };
    return parseIsoDuration(payload.items?.[0]?.contentDetails?.duration);
  } catch {
    return null;
  } finally {
    scope.done();
  }
}

/** Last resort for deployments without a key: the watch page. */
async function fromWatchPage(
  videoId: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number> {
  const scope = withTimeout(timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetchImpl(`https://www.youtube.com/watch?v=${videoId}`, {
        signal: scope.signal,
        headers: { 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' },
      });
    } catch (failure) {
      const aborted = failure instanceof Error && failure.name === 'AbortError';
      throw new YoutubeMetaFailure(aborted ? 'youtube-timeout' : 'youtube-unreachable');
    }
    if (response.status === 404 || response.status === 410) throw new YoutubeMetaFailure('video-not-found');
    if (!response.ok) throw new YoutubeMetaFailure('youtube-unavailable');
    const html = await response.text();
    const lengthSeconds = parseYoutubeDuration(html);
    if (!lengthSeconds || lengthSeconds <= 0) throw new YoutubeMetaFailure('video-not-found');
    return lengthSeconds;
  } finally {
    scope.done();
  }
}

/**
 * Duration for one video, from cache → Data API (when a key is configured) →
 * watch page. Only the last of those can be slow or flaky; the first two mean a
 * keyed deployment answers from memory or one quota unit.
 */
export async function resolveYoutubeDuration(
  videoId: string,
  options: ResolveDurationOptions = {},
): Promise<ResolvedDuration> {
  const cache = options.cache ?? durationCache;
  const now = options.now ?? Date.now;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? YOUTUBE_META_TIMEOUT_MS;
  const apiKey = (options.apiKey ?? process.env.YOUTUBE_API_KEY ?? '').trim();

  const cached = cache.get(videoId);
  if (cached) {
    return { videoId, durationSeconds: cached.durationSeconds, source: 'cache' };
  }

  if (apiKey) {
    const fromApi = await fromDataApi(videoId, apiKey, fetchImpl, timeoutMs);
    if (fromApi && fromApi > 0) {
      cache.set(videoId, { durationSeconds: fromApi, source: 'data-api', fetchedAt: now() });
      return { videoId, durationSeconds: fromApi, source: 'data-api' };
    }
    // A quota error or an unknown id both fall through: the watch page still
    // distinguishes "deleted" from "we could not ask", which the form needs.
  }

  const durationSeconds = await fromWatchPage(videoId, fetchImpl, timeoutMs);
  cache.set(videoId, { durationSeconds, source: 'watch-page', fetchedAt: now() });
  return { videoId, durationSeconds, source: 'watch-page' };
}
