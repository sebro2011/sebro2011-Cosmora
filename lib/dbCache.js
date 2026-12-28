/**
 * IndexedDB Caching Utility for NASA APOD and News API Data
 * 
 * Features:
 * - Native browser IndexedDB with Promise-based asynchronous transactions
 * - 6-hour TTL expiration policy for instant loading without external API calls
 * - In-memory Map fallback for SSR or environments with restricted storage
 *
 * It deliberately contains **no** fallback content. There used to be
 * `HARDCODED_MOCK_APOD` / `HARDCODED_MOCK_NEWS`: a fabricated "APOD" dated
 * 2026-10-04 credited to "NASA, ESA, CSA, STScI" but illustrated with an
 * Unsplash stock photo, plus invented JWST/Artemis/Perseverance headlines in
 * three languages. Nothing imported them — which is exactly why they were
 * dangerous: one careless `catch` block away from publishing fake science
 * under NASA's name. Honest unavailability is now the only outcome; see
 * `lib/nasaApi.js`, which returns `null` or a record explicitly marked
 * `_isSample` for reference values.
 */

const DB_NAME = 'NASA_SPACE_EXPLORATION_CACHE';
const DB_VERSION = 1;
const APOD_STORE = 'apod_cache';
const NEWS_STORE = 'news_cache';
const SIX_HOURS_MS = 6 * 60 * 60 * 1000; // 6 hours

// In-memory fallback if IndexedDB is unavailable
const memoryFallback = new Map();

/**
 * Open or create the IndexedDB instance
 * @returns {Promise<IDBDatabase>}
 */
function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported or running on server'));
      return;
    }

    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(APOD_STORE)) {
          db.createObjectStore(APOD_STORE, { keyPath: 'cacheKey' });
        }
        if (!db.objectStoreNames.contains(NEWS_STORE)) {
          db.createObjectStore(NEWS_STORE, { keyPath: 'cacheKey' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
      request.onblocked = () => resolve(request.result);
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Get APOD data from IndexedDB cache if under 6 hours old
 * @param {string} [date] - Specific YYYY-MM-DD date or 'today'
 * @returns {Promise<{ data: Object, isFresh: boolean, timestamp: number } | null>}
 */
export async function getCachedApod(date = 'today') {
  const key = date || 'today';

  // 1. Try IndexedDB
  try {
    const db = await openDatabase();
    return await new Promise((resolve) => {
      const tx = db.transaction(APOD_STORE, 'readonly');
      const store = tx.objectStore(APOD_STORE);
      const req = store.get(key);

      req.onsuccess = () => {
        const entry = req.result;
        if (!entry || !entry.data || !entry.timestamp) {
          resolve(null);
          return;
        }

        const age = Date.now() - entry.timestamp;
        const isFresh = age < SIX_HOURS_MS;

        // If under 6 hours old, serve instantly without calling external APIs
        if (isFresh) {
          resolve({
            data: entry.data,
            isFresh: true,
            timestamp: entry.timestamp,
            ageMinutes: Math.floor(age / 60000)
          });
        } else {
          // Stale, return stale indicator so caller can refresh or use as fallback
          resolve({
            data: entry.data,
            isFresh: false,
            timestamp: entry.timestamp,
            ageMinutes: Math.floor(age / 60000)
          });
        }
      };

      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });
  } catch {
    // 2. Fall back to in-memory cache
    const memEntry = memoryFallback.get(`apod:${key}`);
    if (memEntry && memEntry.data && memEntry.timestamp) {
      const age = Date.now() - memEntry.timestamp;
      return {
        data: memEntry.data,
        isFresh: age < SIX_HOURS_MS,
        timestamp: memEntry.timestamp,
        ageMinutes: Math.floor(age / 60000)
      };
    }
    return null;
  }
}

/**
 * Save fetched APOD json object with timestamp in IndexedDB
 * @param {string} [date] - Date string or 'today'
 * @param {Object} apodData - Raw APOD data object
 * @returns {Promise<boolean>}
 */
export async function setCachedApod(date = 'today', apodData) {
  if (!apodData || !apodData.title) return false;
  const key = date || apodData.date || 'today';
  const entry = {
    cacheKey: key,
    data: apodData,
    timestamp: Date.now()
  };

  // Always update memory fallback for ultra-fast sync lookups
  memoryFallback.set(`apod:${key}`, entry);

  try {
    const db = await openDatabase();
    return await new Promise((resolve) => {
      const tx = db.transaction(APOD_STORE, 'readwrite');
      const store = tx.objectStore(APOD_STORE);
      const req = store.put(entry);

      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

/**
 * Get News items from IndexedDB cache if under 6 hours old
 * @param {string} [lang='en']
 * @returns {Promise<{ data: Array, isFresh: boolean, timestamp: number } | null>}
 */
export async function getCachedNews(lang = 'en') {
  const key = `news_${lang}`;

  try {
    const db = await openDatabase();
    return await new Promise((resolve) => {
      const tx = db.transaction(NEWS_STORE, 'readonly');
      const store = tx.objectStore(NEWS_STORE);
      const req = store.get(key);

      req.onsuccess = () => {
        const entry = req.result;
        if (!entry || !Array.isArray(entry.data) || !entry.timestamp) {
          resolve(null);
          return;
        }

        const age = Date.now() - entry.timestamp;
        resolve({
          data: entry.data,
          isFresh: age < SIX_HOURS_MS,
          timestamp: entry.timestamp,
          ageMinutes: Math.floor(age / 60000)
        });
      };

      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });
  } catch {
    const memEntry = memoryFallback.get(`news:${key}`);
    if (memEntry && Array.isArray(memEntry.data)) {
      return {
        data: memEntry.data,
        isFresh: (Date.now() - memEntry.timestamp) < SIX_HOURS_MS,
        timestamp: memEntry.timestamp,
        ageMinutes: Math.floor((Date.now() - memEntry.timestamp) / 60000)
      };
    }
    return null;
  }
}

/**
 * Save fetched NASA News items with timestamp in IndexedDB
 * @param {string} [lang='en']
 * @param {Array} newsItems
 * @returns {Promise<boolean>}
 */
export async function setCachedNews(lang = 'en', newsItems) {
  if (!Array.isArray(newsItems) || newsItems.length === 0) return false;
  const key = `news_${lang}`;
  const entry = {
    cacheKey: key,
    data: newsItems,
    timestamp: Date.now()
  };

  memoryFallback.set(`news:${key}`, entry);

  try {
    const db = await openDatabase();
    return await new Promise((resolve) => {
      const tx = db.transaction(NEWS_STORE, 'readwrite');
      const store = tx.objectStore(NEWS_STORE);
      const req = store.put(entry);

      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export default {
  getCachedApod,
  setCachedApod,
  getCachedNews,
  setCachedNews
};
