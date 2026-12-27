import { normalizeVoiceLang } from './voiceFallback.ts';

export type VoiceCommandType = 'navigate' | 'camera' | 'chat';

export interface VoiceCommandDefinition {
  key: string;
  patterns: readonly string[];
  type: VoiceCommandType;
  label: string;
  target?: string;
  action?: string;
}

export interface MatchedVoiceCommand extends VoiceCommandDefinition {
  matchedPattern: string;
}

/**
 * Commands are deliberately phrase-based rather than a collection of loose
 * substrings. The parser ranks the longest matching phrase first, so "Earth
 * lab" wins over "Earth" and "zoom out" wins over the generic "zoom" alias.
 */
export const VOICE_COMMANDS: readonly VoiceCommandDefinition[] = [
  {
    key: 'nav_home', type: 'navigate', target: 'home', label: 'Home',
    patterns: ['home', 'go home', 'return home', 'main menu', 'මුල් පිටුව', 'මුල් පිටුවට', 'முகப்பு', 'முகப்புப் பக்கம்'],
  },
  {
    key: 'nav_labs', type: 'navigate', target: 'labs', label: 'Science Labs',
    patterns: ['science labs', 'science lab', 'labs', 'lab', 'විද්‍යාගාර', 'විද්‍යාගාරය', 'ஆய்வகங்கள்', 'அறிவியல் ஆய்வகம்'],
  },
  {
    key: 'nav_community', type: 'navigate', target: 'community', label: 'Community',
    patterns: ['community', 'community feed', 'join community', 'ප්‍රජාව', 'ප්‍රජා', 'சமூகம்'],
  },
  {
    key: 'nav_space_shorts', type: 'navigate', target: 'space-shorts', label: 'CosmoVision',
    patterns: ['cosmovision', 'space shorts', 'space short', 'video clips', 'videos', 'video', 'වීඩියෝ', 'காணொளி', 'காணொளிகள்'],
  },
  {
    key: 'nav_apod', type: 'navigate', target: 'apod', label: 'Cosmic APOD',
    patterns: ['apod', 'astronomy picture of the day', 'astronomy picture', 'picture of the day', 'daily space photo', 'photo', 'ඡායාරූපය', 'දවසේ පින්තූරය', 'படம்', 'நாளின் படம்'],
  },
  {
    key: 'nav_3d', type: 'navigate', target: '3d', label: '3D Space Lab',
    patterns: ['3d space lab', '3d lab', '3d', '3 d', 'three d', 'three dimensional', 'ත්‍රිමාණ', '3d ආයතනය', 'முப்பரிமாண'],
  },
  {
    key: 'nav_missions', type: 'navigate', target: 'missions', label: 'Landmark Missions',
    patterns: ['missions', 'mission', 'landmark missions', 'rocket missions', 'මෙහෙයුම්', 'நாசா பயணங்கள்'],
  },
  {
    key: 'nav_mars', type: 'navigate', target: 'mars', label: 'Mars Target',
    patterns: ['mars rover', 'go to mars', 'show mars', 'perseverance', 'rover', 'mars', 'අඟහරු', 'අගහරු', 'අඟහරු රෝවරය', 'செவ்வாய்', 'செவ்வாய் ரோவர்'],
  },
  {
    key: 'nav_iss', type: 'navigate', target: 'iss', label: 'ISS Tracker',
    patterns: ['orbital tracking', 'space station', 'iss tracker', 'iss', 'station', 'satellites', 'මධ්‍යස්ථානය', 'මධ්යස්ථානය', 'අයිඑස්එස්', 'விண்வெளி நிலையம்', 'ஐஎஸ்எஸ்'],
  },
  {
    key: 'nav_sun', type: 'navigate', target: 'sun', label: 'Solar Weather',
    patterns: ['solar weather', 'sun weather', 'go to sun', 'show sun', 'sun', 'solar', 'සූර්යයා', 'ඉර', 'சூரியன்'],
  },
  {
    key: 'nav_earth', type: 'navigate', target: 'epic', label: 'EPIC Earth',
    patterns: ['full disc earth', 'full-disc earth', 'home planet', 'earth', 'epic', 'පෘථිවිය', 'ලෝකය', 'பூமி'],
  },
  {
    key: 'nav_earthlab', type: 'navigate', target: 'earthlab', label: 'Earth Intelligence Lab',
    patterns: ['earth intelligence lab', 'earth intelligence', 'earth lab', 'climate lab', 'climate', 'weather', 'rainfall', 'temperature', 'පෘථිවි පරීක්ෂණාගාරය', 'දේශගුණය', 'வானிலை', 'பூமி ஆய்வகம்'],
  },
  {
    key: 'nav_exoplanets', type: 'navigate', target: 'exoplanets', label: 'Exoplanet Lab',
    patterns: ['exoplanet lab', 'exoplanets', 'exoplanet', 'alien planet', 'බාහිර ග්‍රහලෝක', 'පුදුම ග්‍රහලෝක', 'புறக்கோள்கள்'],
  },
  {
    key: 'nav_asteroids', type: 'navigate', target: 'asteroids', label: 'Asteroid Radar',
    patterns: ['near earth objects', 'near-earth objects', 'asteroid radar', 'asteroids', 'asteroid', 'meteor', 'ග්‍රහක', 'ඇස්ටරොයිඩ්', 'சிறுகோள்'],
  },
  {
    key: 'nav_quiz', type: 'navigate', target: 'quiz', label: 'Space Quiz',
    patterns: ['space trivia', 'space quiz', 'quiz', 'trivia', 'game', 'ප්‍රශ්නාවලිය', 'තරඟය', 'வினாடி வினா'],
  },
  {
    key: 'nav_launch', type: 'navigate', target: 'launch', label: 'Launch Simulator',
    patterns: ['launch simulator', 'rocket launch', 'simulate launch', 'launch', 'rocket', 'දියත්කිරීම', 'ஏவுதல்'],
  },
  {
    key: 'nav_saved', type: 'navigate', target: 'saved', label: 'Saved Research',
    patterns: ['saved research', 'research library', 'favorites', 'favourites', 'bookmarks', 'saved', 'සුරැකි', 'சேமித்த'],
  },
  {
    key: 'chat_nova', type: 'chat', target: 'nova', label: 'NOVA Chat',
    patterns: ['ask nova', 'nova chat', 'talk to nova', 'nova', 'assistant', 'නෝවා', 'நோவா'],
  },
  {
    key: 'action_rotate', type: 'camera', action: 'rotate', label: 'Toggle Rotation',
    patterns: ['auto rotate', 'auto-rotate', 'start rotating', 'rotate', 'spin', 'turn', 'කැරකෙන්න', 'කරකවන්න', 'சுழற்று'],
  },
  {
    key: 'action_reset', type: 'camera', action: 'reset', label: 'Reset Camera',
    patterns: ['reset view', 'reset camera', 'home view', 'reset', 'center', 'මුල් තත්වයට', 'යළි පිහිටුවන්න', 'மீட்டமை'],
  },
  {
    key: 'action_zoom_in', type: 'camera', action: 'zoom_in', label: 'Zoom In',
    patterns: ['zoom in', 'closer', 'enlarge', 'zoom', 'විශාලනය', 'ළංවන්න', 'பெரிதாக்கு'],
  },
  {
    key: 'action_zoom_out', type: 'camera', action: 'zoom_out', label: 'Zoom Out',
    patterns: ['zoom out', 'farther', 'back out', 'කුඩා කරන්න', 'ඈත් වන්න', 'சிறிதாக்கு'],
  },
];

/** Normalize speech without removing Sinhala/Tamil combining marks. */
export function normalizeVoiceTranscript(value: unknown): string {
  if (value == null) return '';
  return String(value)
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface NormalizedPattern {
  raw: string;
  normalized: string;
  words: number;
  score: number;
}

const NORMALIZED_COMMANDS = VOICE_COMMANDS.map((command) => ({
  command,
  patterns: command.patterns.map((raw) => {
    const normalized = normalizeVoiceTranscript(raw);
    const words = normalized ? normalized.split(' ').length : 0;
    return { raw, normalized, words, score: words * 1000 + normalized.length };
  }).filter((pattern) => pattern.normalized),
}));

/**
 * Parse one spoken or typed command. Only one intent is returned, preventing a
 * single utterance from firing several navigation or camera actions.
 */
export function parseVoiceCommand(value: unknown): MatchedVoiceCommand | null {
  const transcript = normalizeVoiceTranscript(value);
  if (!transcript) return null;
  const paddedTranscript = ` ${transcript} `;
  const matches: Array<{ command: VoiceCommandDefinition; pattern: NormalizedPattern }> = [];

  for (const { command, patterns } of NORMALIZED_COMMANDS) {
    for (const pattern of patterns) {
      if (paddedTranscript.includes(` ${pattern.normalized} `)) {
        matches.push({ command, pattern });
      }
    }
  }

  matches.sort((a, b) => b.pattern.score - a.pattern.score || a.command.key.localeCompare(b.command.key));
  const best = matches[0];
  if (!best) return null;
  return { ...best.command, matchedPattern: best.pattern.raw };
}

export type VoiceCommandNoticeKind = 'unknown-command' | 'no-speech';

const NOTICE_COPY: Record<'en' | 'si' | 'ta', Record<VoiceCommandNoticeKind, string>> = {
  en: {
    'unknown-command': 'I didn’t recognize that command. Try “Mars”, “Open Earth lab”, or “Zoom out”.',
    'no-speech': 'I didn’t hear a command. Tap the microphone and try again, or type a command below.',
  },
  si: {
    'unknown-command': 'එම විධානය හඳුනාගත නොහැකි විය. “අඟහරු”, “පෘථිවි පරීක්ෂණාගාරය” හෝ “දිගු කරන්න” උත්සාහ කරන්න.',
    'no-speech': 'විධානයක් ඇසුණා නැත. මයික්‍රෆෝනය ඔබා නැවත උත්සාහ කරන්න, അല്ലെങ്കിൽ පහළින් විධානය ටයිප් කරන්න.',
  },
  ta: {
    'unknown-command': 'அந்தக் கட்டளையைப் புரிந்துகொள்ள முடியவில்லை. “Mars”, “Open Earth lab” அல்லது “Zoom out” முயற்சிக்கவும்.',
    'no-speech': 'கட்டளை கேட்கப்படவில்லை. மைக்ரோஃபோனைத் தட்டி மீண்டும் முயற்சிக்கவும், அல்லது கீழே கட்டளையைத் தட்டச்சு செய்யவும்.',
  },
};

export function getVoiceCommandNotice(kind: VoiceCommandNoticeKind, lang?: string): string {
  return NOTICE_COPY[normalizeVoiceLang(lang)][kind];
}
