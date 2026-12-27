import type { AppLanguage } from '../../i18n';

export type LabCopy = Record<AppLanguage, string>;
export type LabCategory = 'cosmos' | 'physics' | 'missions' | 'research';
export type LabFilter = 'all' | LabCategory;

export interface LabDefinition {
  slug: string;
  title: LabCopy;
  description: LabCopy;
  category: LabCategory;
}

export interface LabCategoryOption {
  id: LabFilter;
  label: LabCopy;
}

/**
 * The single source of truth for the Science Labs directory.
 *
 * Keep the slug stable: it is used in URLs, saved links and the experiment
 * router. The copy lives here as well so searching and rendering never drift
 * apart when a language is switched.
 */
export const LABS: readonly LabDefinition[] = [
  {
    slug: 'universe',
    title: { en: 'Universe X', si: 'Universe X', ta: 'Universe X' },
    description: {
      en: 'Universe Sandbox · N-body dynamics',
      si: 'Universe Sandbox · N-body ගුරුත්ව ගතිකත්වය',
      ta: 'Universe Sandbox · N-body ஈர்ப்பு இயக்கங்கள்',
    },
    category: 'cosmos',
  },
  {
    slug: 'black-hole',
    title: { en: 'Black holes', si: 'කළු කුහර', ta: 'கருந்துளைகள்' },
    description: {
      en: 'Black Hole Simulator · relativity',
      si: 'කළු කුහර අනුකරණය · සාපේක්ෂතාව',
      ta: 'கருந்துளை உருவகிப்பு · சார்பியல்',
    },
    category: 'cosmos',
  },
  {
    slug: 'telescope',
    title: { en: 'Telescope', si: 'දුරේක්ෂය', ta: 'தொலைநோக்கி' },
    description: {
      en: 'Virtual Telescope · survey atlas',
      si: 'වුර්චුවල් දුරේක්ෂය · සමීක්ෂණ ඇට්ලස්',
      ta: 'மெய்நிகர் தொலைநோக்கி · ஆய்வு அட்லஸ்',
    },
    category: 'cosmos',
  },
  {
    slug: 'nova',
    title: { en: 'NOVA Scientist', si: 'NOVA විද්‍යාඥයා', ta: 'NOVA விஞ்ஞானி' },
    description: {
      en: 'Local analysis & research',
      si: 'ස්ථානීය විශ්ලේෂණය සහ පර්යේෂණ',
      ta: 'உள்ளூர் பகுப்பாய்வு மற்றும் ஆராய்ச்சி',
    },
    category: 'research',
  },
  {
    slug: 'mars',
    title: { en: 'Mars Colony', si: 'අඟහරු ජනාවාසය', ta: 'செவ்வாய் காலனி' },
    description: {
      en: 'Colony builder · survival model',
      si: 'ජනාවාස තැනීම · පැවැත්ම ආකෘතිය',
      ta: 'காலனி உருவாக்கம் · வாழ்வாதார மாதிரி',
    },
    category: 'missions',
  },
  {
    slug: 'eclipses',
    title: { en: 'Lunar eclipses', si: 'චන්ද්‍රග්‍රහණ', ta: 'சந்திர கிரகணங்கள்' },
    description: {
      en: 'Moon · Earth’s shadow · Sri Lanka',
      si: 'සඳ · පෘථිවි සෙවණැල්ල · ශ්‍රී ලංකාව',
      ta: 'நிலா · பூமியின் நிழல் · இலங்கை',
    },
    category: 'cosmos',
  },
  {
    slug: 'gravity',
    title: { en: 'Gravity Lab', si: 'ගුරුත්ව පරීක්ෂණය', ta: 'ஈர்ப்பு ஆய்வகம்' },
    description: {
      en: 'Compare a jump on Earth and another world',
      si: 'පෘථිවියේ සහ වෙනත් ලෝකයක පිම්මක් සසඳන්න',
      ta: 'பூமியிலும் மற்றொரு உலகிலும் குதிப்பதை ஒப்பிடுக',
    },
    category: 'physics',
  },
  {
    slug: 'time',
    title: { en: 'Cosmic Time Machine', si: 'විශ්ව කාල යන්ත්‍රය', ta: 'விண்வெளி கால இயந்திரம்' },
    description: {
      en: 'Expansion history',
      si: 'විස්තාරණ ඉතිහාසය',
      ta: 'விரிவாக்க வரலாறு',
    },
    category: 'cosmos',
  },
  {
    slug: 'galaxy',
    title: { en: 'Galaxy Explorer', si: 'ගැලැක්සි ගවේෂක', ta: 'காலக்சி ஆராய்பவர்' },
    description: {
      en: 'Mass & rotation',
      si: 'ස්කන්ධය සහ භ්‍රමණය',
      ta: 'நிறை மற்றும் சுழற்சி',
    },
    category: 'cosmos',
  },
  {
    slug: 'planet',
    title: { en: 'Exoplanet Creator', si: 'බාහිර ග්‍රහලෝක නිර්මාතෘ', ta: 'வெளிக்கோள் உருவாக்கி' },
    description: {
      en: 'Surface gravity & radiation',
      si: 'උපරි තල ගුරුත්වය සහ විකිරණය',
      ta: 'மேற்பரப்பு ஈர்ப்பு மற்றும் கதிர்வீச்சு',
    },
    category: 'cosmos',
  },
  {
    slug: 'impact',
    title: { en: 'Asteroid Impact Simulator', si: 'ක්ෂුද්‍ර ග්‍රහක ගැටීමේ අනුකරණය', ta: 'சிறுகோள் தாக்க உருவகிப்பு' },
    description: {
      en: 'Kinetic energy',
      si: 'ගතික ශක්තිය',
      ta: 'இயக்க ஆற்றல்',
    },
    category: 'physics',
  },
  {
    slug: 'mission',
    title: { en: 'Mission Control Center', si: 'මෙහෙයුම් පාලන මධ්‍යස්ථානය', ta: 'பணி கட்டுப்பாட்டு மையம்' },
    description: {
      en: 'Historical mission sequences',
      si: 'ඓතිහාසික මෙහෙයුම් අනුक्रम',
      ta: 'வரலாற்று பணி வரிசைகள்',
    },
    category: 'missions',
  },
  {
    slug: 'weather',
    title: { en: 'Space Weather Center', si: 'අභ්‍යවකාශ කාලගුණ මධ්‍යස්ථානය', ta: 'விண்வெளி வானிலை மையம்' },
    description: {
      en: 'NOAA observations & scenarios',
      si: 'NOAA නිරීක්ෂණ සහ අවස්ථා',
      ta: 'NOAA அவதானிப்புகள் மற்றும் சூழ்நிலைகள்',
    },
    category: 'cosmos',
  },
  {
    slug: 'training',
    title: {
      en: 'Virtual Astronaut Training',
      si: 'වුර්චුවල් ගගනගාමී පුහුණුව',
      ta: 'மெய்நிகர் விண்வெளி வீரர் பயிற்சி',
    },
    description: {
      en: 'Docking simulator',
      si: 'Docking අනුකරණය',
      ta: 'இணைப்பு உருவகிப்பு',
    },
    category: 'missions',
  },
  {
    slug: 'waves',
    title: { en: 'Gravitational Wave Lab', si: 'ගුරුත්ව තරංග පරීක්ෂණය', ta: 'ஈர்ப்பு அலை ஆய்வகம்' },
    description: {
      en: 'Binary inspiral',
      si: 'ද්විත්ව සर्पිලාකාර ගමන්',
      ta: 'இரட்டை சுழற்சி',
    },
    category: 'physics',
  },
  {
    slug: 'sound',
    title: { en: 'Cosmic Sound Lab', si: 'විශ්ව හඬ පරීක්ෂණය', ta: 'விண்வெளி ஒலி ஆய்வகம்' },
    description: {
      en: 'Orbital sonification',
      si: 'කක්ෂීය ශබ්දකරණය',
      ta: 'சுற்றுப்பாதை ஒலி மாற்றம்',
    },
    category: 'physics',
  },
  {
    slug: 'community',
    title: { en: 'Research Community', si: 'පර්යේෂණ ප්‍රජාව', ta: 'ஆராய்ச்சி சமூகம்' },
    description: {
      en: 'Research notes & science groups',
      si: 'පර්යේෂණ සටහන් සහ විද්‍යා කණ්ඩායම්',
      ta: 'ஆராய்ச்சி குறிப்புகள் மற்றும் அறிவியல் குழுக்கள்',
    },
    category: 'research',
  },
];

export const LAB_CATEGORIES: readonly LabCategoryOption[] = [
  { id: 'all', label: { en: 'All labs', si: 'සියලු විද්‍යාගාර', ta: 'அனைத்து ஆய்வகங்கள்' } },
  { id: 'cosmos', label: { en: 'Cosmos', si: 'විශ්වය', ta: 'விண்வெளி' } },
  { id: 'physics', label: { en: 'Physics', si: 'භෞතික විද්‍යාව', ta: 'இயற்பியல்' } },
  { id: 'missions', label: { en: 'Missions', si: 'අභ්‍යවකාශ මෙහෙයුම්', ta: 'பணிகள்' } },
  { id: 'research', label: { en: 'Research', si: 'පර්යේෂණ', ta: 'ஆராய்ச்சி' } },
];

/** Search every language, not just the active UI language. */
export function filterLabs(search: string, category: LabFilter): LabDefinition[] {
  const query = search.trim().toLocaleLowerCase();
  return LABS.filter((lab) => {
    if (category !== 'all' && lab.category !== category) return false;
    if (!query) return true;
    const haystack = [
      ...Object.values(lab.title),
      ...Object.values(lab.description),
      ...Object.values(LAB_CATEGORIES.find((option) => option.id === lab.category)?.label ?? {}),
    ]
      .join(' ')
      .toLocaleLowerCase();
    return haystack.includes(query);
  });
}

export function labCopy(copy: LabCopy, lang: AppLanguage): string {
  return copy[lang] || copy.en;
}
