/**
 * Device chip for the top bar.
 *
 * There are no accounts, so there is nothing to sign in to and nothing to sign
 * out of: the chip opens a two-item menu that names where the data lives and
 * links to the screen that can export, import or delete it.
 *
 * History: this used to be an account menu — "Sign in" when signed out, the
 * account's email and a sign-out item when signed in.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HardDrive, UserRound } from 'lucide-react';
import { Link } from '../app/router';
import { useEscape } from '../app/hooks';

export default function AccountMenu({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const wasOpen = useRef(false);

  const close = useCallback(() => setOpen(false), []);
  useEscape(open, close);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [close, open]);

  // Move focus into the menu when it opens, back to the chip when it closes.
  useEffect(() => {
    if (open) {
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    } else if (wasOpen.current && document.activeElement === document.body) {
      buttonRef.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open]);

  return (
    <div className="relative" ref={menuRef} onBlur={(event) => {
      if (open && !event.currentTarget.contains(event.relatedTarget)) close();
    }}>
      <button
        ref={buttonRef}
        type="button"
        className="nova-icon-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t('wsDeviceChipHint')}
        onClick={() => setOpen((value) => !value)}
      >
        <span
          className="grid h-6 w-6 place-items-center rounded-full"
          style={{
            background: 'color-mix(in srgb, var(--color-ws-accent) 22%, transparent)',
            color: 'var(--color-ws-accent-ink)',
          }}
          aria-hidden="true"
        >
          <HardDrive size={13} strokeWidth={1.9} />
        </span>
        {compact ? null : (
          <span className="hidden text-[12px] sm:inline">{t('wsDeviceChip')}</span>
        )}
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={t('wsDeviceChip')}
          className="absolute right-0 max-sm:left-1/2 max-[426px]:ml-7 max-sm:right-auto max-sm:-translate-x-1/2 top-[calc(100%+0.375rem)] z-50 w-64 overflow-hidden rounded-xl border border-ws-line bg-ws-surface p-1.5"
          style={{ boxShadow: 'var(--ws-shadow-2)' }}
        >
          <div className="px-2.5 py-2">
            <p className="text-[11px] uppercase tracking-[0.14em] text-ws-text-3">
              {t('wsProfileDeviceTitle')}
            </p>
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-ws-text-2">
              {t('wsDeviceChipHint')}
            </p>
          </div>
          <hr className="nova-divider" />
          <Link
            to="/profile"
            role="menuitem"
            className="nova-nav-item"
            onClick={close}
            style={{ height: '2.25rem' }}
          >
            <span className="nova-nav-item__icon">
              <UserRound size={14} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="nova-nav-item__label">{t('wsManageProfile')}</span>
          </Link>
        </div>
      ) : null}
    </div>
  );
}
