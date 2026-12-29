import { Suspense, useEffect, useId, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Orbit,
  Eclipse,
  Telescope as Scope,
  BrainCircuit,
  Blocks,
  Sun,
  Moon,
  LayoutGrid,
  Gauge,
  History,
  Sparkles,
  CircleDot,
  Flame,
  Rocket,
  CloudSun,
  Satellite,
  Waves,
  AudioWaveform,
  UsersRound,
  Search,
  X,
  SlidersHorizontal,
  Leaf,
  FlaskConical,
  type LucideIcon,
} from 'lucide-react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { useDevicePerformance } from '../../hooks/useDevicePerformance';
import { useTheme, THEME_STORAGE_KEY } from '../../app/theme';
import type { AppLanguage } from '../../i18n';
import type { Result } from './universe';
import { registerUnsavedDraft, clearUnsavedDraft } from '../../lib/pwaUpdate';
import { landing } from './colony';
import { LABS, LAB_CATEGORIES, filterLabs, labCopy, type LabDefinition, type LabFilter } from './labCatalog';
import './labs.css';

const Universe = lazyWithRetry(() => import('./Universe'));
const BlackHole = lazyWithRetry(() => import('./BlackHole'));
const Telescope = lazyWithRetry(() => import('./Telescope'));
const Scientist = lazyWithRetry(() => import('./Scientist'));
const Mars = lazyWithRetry(() => import('./Mars'));
const Community = lazyWithRetry(() => import('./ResearchCommunity'));
const Weather = lazyWithRetry(() => import('../../components/SolarWeather.jsx'));
const GravityLab = lazyWithRetry(() => import('./GravityLab'));
const EclipseLab = lazyWithRetry(() => import('./EclipseLab'));
const More = lazyWithRetry(() => import('./MoreLabs'));

const labIcons: Record<string, LucideIcon> = {
  universe: Orbit,
  'black-hole': Eclipse,
  telescope: Scope,
  nova: BrainCircuit,
  mars: Blocks,
  eclipses: Moon,
  gravity: Gauge,
  time: History,
  galaxy: Sparkles,
  planet: CircleDot,
  impact: Flame,
  mission: Rocket,
  weather: CloudSun,
  training: Satellite,
  waves: Waves,
  sound: AudioWaveform,
  community: UsersRound,
};

function current(): LabDefinition {
  return LABS.find((lab) => lab.slug === window.location.hash.slice(1)) ?? LABS[0];
}

function categoryLabel(category: LabDefinition['category'], lang: AppLanguage): string {
  const option = LAB_CATEGORIES.find((item) => item.id === category);
  return option ? labCopy(option.label, lang) : category;
}

function LabDirectory({
  labs,
  lang,
  currentId,
  label,
}: {
  labs: readonly LabDefinition[];
  lang: AppLanguage;
  currentId: string;
  label: string;
}) {
  return (
    <nav aria-label={label} className="bx bx-directory lab-directory">
      {labs.map((lab) => {
        const Icon = labIcons[lab.slug] ?? FlaskConical;
        return (
          <a key={lab.slug} href={'#' + lab.slug} aria-current={currentId === lab.slug ? 'page' : undefined}>
            <span className="lab-directory__icon" aria-hidden="true">
              <Icon size={19} />
            </span>
            <span className="lab-directory__text">
              <span className="lab-directory__title">{labCopy(lab.title, lang)}</span>
              <small>{labCopy(lab.description, lang)}</small>
              <span className="lab-directory__category">{categoryLabel(lab.category, lang)}</span>
            </span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        );
      })}
    </nav>
  );
}

export default function ScienceLabs({ lang }: { lang: AppLanguage }) {
  const [item, select] = useState(current),
    [result, save] = useState<Result>(),
    [base, update] = useState(landing);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<LabFilter>('all');
  const searchRef = useRef<HTMLInputElement>(null);
  const searchId = useId();
  const id = item.slug;
  const title = labCopy(item.title, lang);
  const description = labCopy(item.description, lang);
  const ActiveIcon = labIcons[id] ?? FlaskConical;
  const tr = (en: string, si: string, ta: string) => (lang === 'si' ? si : lang === 'ta' ? ta : en);
  const choices = filterLabs(search, category);
  const isBrowsing = search.trim().length > 0 || category !== 'all';
  const { theme: workspaceTheme, setPreference, reducedMotion } = useTheme();
  // Match the dark Explore shell on first visit. Respect explicit workspace choices.
  const [inherit, follow] = useState(() => {
    try {
      return !!localStorage.getItem(THEME_STORAGE_KEY);
    } catch {
      return false;
    }
  });
  const theme = inherit ? workspaceTheme : 'dark';
  function toggleTheme() {
    follow(true);
    setPreference(theme === 'dark' ? 'light' : 'dark');
  }
  const device = useDevicePerformance(),
    lite = device.isOptimizedModeActive || device.userMode === 'optimized';
  // Lab drafts and derived results are intentionally ephemeral. Keep an
  // automatic service worker update from reloading an active experiment.
  useEffect(() => {
    registerUnsavedDraft('science-labs');
    return () => clearUnsavedDraft('science-labs');
  }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    function change() {
      select(current());
      setSearch('');
      setCategory('all');
      heading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'instant' : 'smooth' });
    }
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, [reducedMotion]);
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      if (event.key !== '/' || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);
  function clearFilters() {
    setSearch('');
    setCategory('all');
    searchRef.current?.focus();
  }
  return (
    <div className="labs" data-lite={lite} data-scheme={theme} data-no-swipe="">
      <header className="bx bx-top labs-header">
        <div className="bx-row labs-header__bar">
          <span className="bx-tag">
            {tr('COSMORA  /  SCIENCE LABS', 'COSMORA  /  විද්‍යාගාර', 'COSMORA  /  அறிவியல் ஆய்வகங்கள்')}
          </span>
          <div className="bx-actions labs-header__actions">
            <button
              className="lab-eco"
              aria-pressed={device.userMode === 'optimized'}
              onClick={() => device.setUserMode(device.userMode === 'optimized' ? 'auto' : 'optimized')}
            >
              <Leaf size={15} aria-hidden="true" />
              Eco
            </button>
            <button aria-label={theme === 'dark'
              ? tr('Switch to light mode', 'ආලෝකමත් තේමාවට මාරු වන්න', 'வெளிர் பயன்முறைக்கு மாறு')
              : tr('Switch to dark mode', 'අඳුරු තේමාවට මාරු වන්න', 'இருண்ட பயன்முறைக்கு மாறு')} onClick={toggleTheme}>
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </div>
        <nav aria-label={tr('Science labs', 'විද්‍යාගාර', 'அறிவியல் ஆய்வகங்கள்')} className="bx-tabs labs-quicknav">
          {LABS.slice(0, 5).map((lab) => {
            const Icon = labIcons[lab.slug] ?? FlaskConical;
            return (
              <a key={lab.slug} aria-current={id === lab.slug ? 'page' : undefined} href={'#' + lab.slug}>
                <Icon size={18} aria-hidden="true" />
                <span>{labCopy(lab.title, lang)}</span>
              </a>
            );
          })}
          <label className="bx-picker">
            <LayoutGrid size={17} aria-hidden="true" />
            <span>{tr('All labs', 'සියලු විද්‍යාගාර', 'அனைத்து ஆய்வகங்கள்')}</span>
            <select
              aria-label={tr('All science labs', 'සියලු විද්‍යාගාර', 'அனைத்து ஆய்வகங்கள்')}
              value={id}
              onChange={(event) => {
                window.location.hash = event.target.value;
              }}
            >
              {LABS.map((lab) => (
                <option key={lab.slug} value={lab.slug}>
                  {labCopy(lab.title, lang)}
                </option>
              ))}
            </select>
          </label>
        </nav>
        <div className="bx-heading labs-heading">
          <span className="labs-heading__icon" aria-hidden="true">
            <ActiveIcon size={25} />
          </span>
          <div className="labs-heading__copy">
            <div className="labs-heading__eyebrow">
              <span>{categoryLabel(item.category, lang)}</span>
              <span className="labs-heading__status">
                <i aria-hidden="true" />
                {tr('Interactive experiment', 'අන්තර්ක්‍රියාකාරී පරීක්ෂණය', 'இடைவினைப் பரிசோதனை')}
              </span>
            </div>
            <h1 tabIndex={-1} ref={heading}>
              {title}
            </h1>
            <p>{description}</p>
          </div>
          <span className="labs-heading__count">
            {LABS.length} {tr('experiments', 'පරීක්ෂණ', 'பரிசோதனைகள்')}
          </span>
        </div>
      </header>

      <section className="lab-discovery" aria-labelledby="lab-discovery-title">
        <div className="lab-discovery__heading">
          <div>
            <p className="lab-eyebrow">
              <SlidersHorizontal size={14} aria-hidden="true" />
              {tr('Lab directory', 'විද්‍යාගාර නාමාවලිය', 'ஆய்வக அடைவு')}
            </p>
            <h2 id="lab-discovery-title">
              {tr('Find your next experiment', 'ඔබේ ඊළඟ පරීක්ෂණය සොයන්න', 'உங்கள் அடுத்த பரிசோதனையைக் கண்டறியுங்கள்')}
            </h2>
          </div>
          <span className="lab-discovery__count" aria-hidden="true">
            {choices.length} / {LABS.length}
          </span>
        </div>
        <div className="lab-discovery__controls">
          <div className="lab-search">
            <label className="sr-only" htmlFor={searchId}>
              {tr('Find an experiment', 'පරීක්ෂණයක් සොයන්න', 'சோதனையைத் தேடு')}
            </label>
            <Search size={18} aria-hidden="true" />
            <input
              ref={searchRef}
              id={searchId}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tr('Search by name or topic', 'නම හෝ විෂය අනුව සොයන්න', 'பெயர் அல்லது தலைப்பு மூலம் தேடி')}
            />
            {search ? (
              <button
                type="button"
                className="lab-search__clear"
                aria-label={tr('Clear search', 'සොයීම අයින් කරන්න', 'தேடலை அழி')}
                onClick={() => {
                  setSearch('');
                  searchRef.current?.focus();
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            ) : (
              <kbd aria-hidden="true">/</kbd>
            )}
          </div>
          <div
            className="lab-filters"
            role="group"
            aria-label={tr('Filter by subject', 'විෂය අනුව පෙරහන් කරන්න', 'தலைப்பு மூலம் வடிகட்ட')}
          >
            {LAB_CATEGORIES.map((option) => (
              <button
                type="button"
                key={option.id}
                aria-pressed={category === option.id}
                onClick={() => setCategory(option.id)}
              >
                {labCopy(option.label, lang)}
              </button>
            ))}
          </div>
        </div>
        {isBrowsing && (
          <div className="lab-discovery__results">
            <div className="lab-results__meta" aria-live="polite">
              <p>
                {choices.length
                  ? `${choices.length} ${tr('matching labs', 'ගැළපෙන විද්‍යාගාර', 'பொருந்தும் ஆய்வகங்கள்')}`
                  : tr(
                      'No labs match your search.',
                      'ඔබේ සොයීමට ගැළපෙන විද්‍යාගාර නැහැ.',
                      'உங்கள் தேடலுக்கு ஆய்வகங்கள் எதுவும் இல்லை.',
                    )}
              </p>
              <button type="button" onClick={clearFilters}>
                {tr('Clear filters', 'පෙරහන් අයින් කරන්න', 'வடிகட்டிகளை அழி')}
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            {choices.length > 0 && (
              <LabDirectory
                labs={choices}
                lang={lang}
                currentId={id}
                label={tr('Experiment directory', 'පරීක්ෂණ නාමාවලිය', 'பரிசோதனை அடைவு')}
              />
            )}
          </div>
        )}
      </section>

      <Suspense
        fallback={
          <p className="lab-loading" role="status" hidden={isBrowsing}>
            {tr('Opening', 'විවෘත කරමින්', 'திறக்கிறது')} {title}…
          </p>
        }
      >
        <div key={id} className={id === 'community' || id === 'weather' ? '' : 'bx'} hidden={isBrowsing}>
          {id === 'universe' ? (
            <Universe result={result} save={save} />
          ) : id === 'black-hole' ? (
            <BlackHole lite={lite} />
          ) : id === 'telescope' ? (
            <Telescope />
          ) : id === 'nova' ? (
            <Scientist result={result} language={lang} />
          ) : id === 'mars' ? (
            <Mars
              base={base}
              save={update}
              lite={lite}
              webgl={device.supportsWebGL2}
              dpr={device.qualityProfile.dpr[1]}
            />
          ) : id === 'eclipses' ? (
            <EclipseLab />
          ) : id === 'gravity' ? (
            <GravityLab lang={lang} />
          ) : id === 'community' ? (
            <Community lang={lang} result={result} />
          ) : id === 'weather' ? (
            <Weather lang={lang} />
          ) : (
            <More id={id} lang={lang} />
          )}
        </div>
      </Suspense>
      {!isBrowsing && (
        <>
          <div className="lab-directory__footer">
            <div>
              <p className="lab-eyebrow">{tr('All experiments', 'සියලු පරීක්ෂණ', 'அனைத்து பரிசோதனைகள்')}</p>
              <h2>
                {tr(
                  'Choose a lab to explore',
                  'ගවේෂණය කිරීමට විද්‍යාගාරයක් තෝරන්න',
                  'ஆராய ஒரு ஆய்வகத்தைத் தேர்வு செய்யுங்கள்',
                )}
              </h2>
            </div>
            <span>
              {LABS.length} {tr('labs', 'විද්‍යාගාර', 'ஆய்வகங்கள்')}
            </span>
          </div>
          <LabDirectory
            labs={choices}
            lang={lang}
            currentId={id}
            label={tr('Experiment directory', 'පරීක්ෂණ නාමාවලිය', 'பரிசோதனை அடைவு')}
          />
        </>
      )}
    </div>
  );
}
