/**
 * Mobile primary bar (phones and small tablets).
 *
 * Four destinations plus "More", which opens the same drawer as the top-bar
 * menu. Short labels keep all five controls visible on narrow phones.
 *
 * Rendered as the floating liquid-glass dock (`.lg-dock`): a single capsule
 * springs behind the active destination and its icon glows, via the shared
 * `DockIndicator` / `DockIcon` primitives in `src/ui/LiquidGlassDock.tsx` —
 * the same primitives the Explore dock uses, so both bars move identically.
 */
import { useTranslation } from 'react-i18next';
import { Menu } from 'lucide-react';
import { Link } from './router';
import type { AppRoute } from './router';
import { findNavItem, MOBILE_NAV_IDS } from './navConfig';
import { DockIcon, DockIndicator } from '../ui/LiquidGlassDock';

const shortLabels = { workspace: 'wsMobileWorkspace', news: 'wsMobileNews', explore: 'navExplore' } as const;

export default function MobileBar({
  route,
  onOpenMenu,
  menuOpen = false,
}: {
  route: AppRoute;
  onOpenMenu: () => void;
  menuOpen?: boolean;
}) {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t('wsMobileNavigation')}
      className="nova-mobile-bar lg-dock lg-nav lg-specular fixed z-[var(--lg-z-nav)] lg:hidden"
    >
      <ul className="mx-auto flex max-w-lg list-none items-stretch justify-between px-1.5 pt-1.5 pb-1">
        {MOBILE_NAV_IDS.map((id) => {
          const item = findNavItem(id);
          if (!item) return null;
          const Icon = item.icon;
          const active = route.name === item.route;
          return (
            <li key={id} className="min-w-0 flex-1">
              <Link
                to={item.href}
                title={t(item.labelKey)}
                aria-current={active ? 'page' : undefined}
                className="nova-mobile-bar__item lg-dock__item relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-lg py-1.5"
              >
                <DockIndicator layoutId="cosmora-workspace-dock-indicator" active={active} />
                <DockIcon
                  active={active}
                  className="nova-mobile-bar__icon grid h-7 w-12 place-items-center rounded-full"
                >
                  <Icon size={18} strokeWidth={active ? 2.1 : 1.7} aria-hidden="true" />
                </DockIcon>
                <span className="lg-dock__label max-w-full truncate text-[10.5px] font-medium">{id === 'chat' ? 'NOVA' : t(shortLabels[id])}</span>
              </Link>
            </li>
          );
        })}
        <li className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-expanded={menuOpen}
            aria-label={t('wsMore')}
            title={t('wsDrawerNavigation')}
            className="nova-mobile-bar__item lg-dock__item relative flex min-h-[48px] w-full flex-col items-center justify-center gap-1 rounded-lg py-1.5"
          >
            <DockIndicator layoutId="cosmora-workspace-dock-indicator" active={menuOpen} />
            <DockIcon
              active={menuOpen}
              className="nova-mobile-bar__icon grid h-7 w-12 place-items-center rounded-full"
            >
              <Menu size={18} strokeWidth={1.7} aria-hidden="true" />
            </DockIcon>
            <span className="lg-dock__label max-w-full truncate text-[10.5px] font-medium">{t('wsMore')}</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
