import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ArrowUp, ArrowDown, Check, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  ACCENTS, DEFAULTS, GLASS, PALETTE, SKIES, WORLDS, moveSection,
  usePersonalization, type Section,
} from '../../app/personalization';
import { GlassModal } from '../../ui/GlassModal';
import './personalizer.css';

const sectionKeys: Record<Section, string> = {
  sky: 'skyTonight', signals: 'signalsTitle', overview: 'navMissionOverview',
  earth: 'earthEyebrow', discovery: 'discoveryEyebrow', chat: 'navAskNova',
};
const worldNames = { earth: 'wsBodyEarth', moon: 'wsBodyMoon', mars: 'wsBodyMars' };
const names = {
  blue: 'personalizeBlue', mint: 'personalizeMint', violet: 'personalizeViolet',
  gold: 'personalizeGold', coral: 'personalizeCoral',
  nebula: 'personalizeNebula', aurora: 'personalizeAurora', night: 'personalizeNight',
  auto: 'personalizeAuto', lite: 'personalizeLite', solid: 'personalizeSolid',
  ...worldNames,
};

function Choices<T extends keyof typeof names>({ label, options, value, onPick, sample }: {
  label: string; options: readonly T[]; value: T; onPick: (next: T) => void;
  sample?: (id: T) => ReactNode;
}) {
  const { t } = useTranslation();
  return <fieldset className="pc-choices">
    <legend>{label}</legend>
    <div>{options.map(id => (
      <button key={id} type="button" aria-pressed={value === id} data-choice={id}
        onClick={() => onPick(id)} aria-label={t(names[id])} title={t(names[id])}>
        {sample ? sample(id) : t(names[id])}
      </button>
    ))}</div>
  </fieldset>;
}

export default function Personalizer({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { prefs, save } = usePersonalization();
  const [draft, setDraft] = useState(prefs);
  const [layout, setLayout] = useState(false);
  const [notice, setNotice] = useState('');
  const [sessionOnly, setSessionOnly] = useState(false);
  const color = PALETTE[draft.accent];

  function change(patch: Partial<typeof draft>) {
    setNotice('');
    setDraft(current => ({ ...current, ...patch }));
  }
  function move(id: Section, step: -1 | 1) {
    const order = moveSection(draft.order, id, step);
    if (order === draft.order) return;
    change({ order });
    setNotice(t('personalizePosition', {
      name: t(sectionKeys[id]), number: order.indexOf(id) + 1, total: order.length,
    }));
  }

  // A portal keeps the fixed dialog out of the hero's transform and stacking context.
  return createPortal(
    <div className="customize-layer" style={{ '--pc': color.glow, '--pc-edge': color.edge } as React.CSSProperties}>
      <GlassModal open onClose={onClose} className="personalizer" size="md"
        title={t('personalizeTitle')} closeLabel={t('close')}
        description={sessionOnly ? undefined : t('personalizeSavedHere')}
        icon={<SlidersHorizontal size={19} aria-hidden="true" />}>
        {sessionOnly ? <div className="pc-session">
          <p role="status">{t('personalizeSession')}</p>
          <button type="button" onClick={onClose}>{t('close')}</button>
        </div> : <>
          <div className="pc-tabs">
            {[false, true].map(home => (
              <button type="button" key={String(home)} aria-pressed={layout === home}
                onClick={() => { setLayout(home); setNotice(''); }}>
                {t(home ? 'personalizeHome' : 'personalizeLook')}
              </button>
            ))}
          </div>
          <div className="pc-body" key={String(layout)}>
            {!layout ? <>
              <div className="pc-preview" data-sky={draft.sky} data-glass-preview={draft.glass} aria-hidden="true">
                <img src={'/images/orb-' + draft.world + '.webp'} alt="" />
                <div><span>COSMORA</span><b>{t(worldNames[draft.world])}</b></div>
                <i><span /><span /><span /></i>
              </div>
              <Choices label={t('personalizeColor')} options={ACCENTS} value={draft.accent}
                onPick={accent => change({ accent })} sample={id => (
                  <span className="pc-swatch" style={{ backgroundColor: PALETTE[id].glow }}>
                    {id === draft.accent && <Check size={17} aria-hidden="true" />}
                  </span>
                )} />
              <Choices label={t('personalizeSky')} options={SKIES} value={draft.sky} onPick={sky => change({ sky })} />
              <Choices label={t('personalizeWorld')} options={WORLDS} value={draft.world} onPick={world => change({ world })} />
              <Choices label={t('personalizeGlass')} options={GLASS} value={draft.glass} onPick={glass => change({ glass })} />
              <p>{t('personalizeSafe')}</p>
            </> : <>
              <label className="pc-line">
                <input type="checkbox" checked={draft.calendar} onChange={e => change({ calendar: e.target.checked })} />
                {t('orb_moonCalendar')}
              </label>
              <h3>{t('personalizePanels')}</h3>
              <p>{t('personalizeHint')}</p>
              <ol>
                {draft.order.map((id, index) => {
                  const name = t(sectionKeys[id]);
                  const hidden = draft.hidden.includes(id);
                  return <li key={id} data-panel={id} className="pc-line">
                    <label>
                      <input type="checkbox" checked={!hidden} onChange={() => change({
                        hidden: hidden ? draft.hidden.filter(item => item !== id) : [...draft.hidden, id],
                      })} />
                      {name}
                    </label>
                    <button type="button" aria-label={t('personalizeUp', { name })}
                      aria-disabled={index === 0} onClick={() => move(id, -1)}>
                      <ArrowUp size={17} aria-hidden="true" />
                    </button>
                    <button type="button" aria-label={t('personalizeDown', { name })}
                      aria-disabled={index === draft.order.length - 1} onClick={() => move(id, 1)}>
                      <ArrowDown size={17} aria-hidden="true" />
                    </button>
                  </li>;
                })}
              </ol>
            </>}
          </div>
          <div className="pc-notice" role="status">{notice}</div>
          <div className="pc-footer">
            <button type="button" aria-label={t('personalizeDefaults')} title={t('personalizeDefaults')}
              onClick={() => { setDraft(DEFAULTS); setNotice(t('personalizeResetHint')); }}>
              <RotateCcw size={15} aria-hidden="true" /><span>{t('personalizeDefaults')}</span>
            </button>
            <button type="button" onClick={onClose}>{t('personalizeCancel')}</button>
            <button type="button" className="pc-apply" onClick={() => {
              if (save(draft)) onClose();
              else setSessionOnly(true);
            }}>{t('personalizeApply')}</button>
          </div>
        </>}
      </GlassModal>
    </div>, document.body,
  );
}
