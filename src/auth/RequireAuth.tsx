/**
 * Workspace gate.
 *
 * Three states, each stated plainly:
 *   loading        — a status card, so the shell never flashes a sign-in form;
 *   device mode    — "use this device" (data stays in this browser) with an
 *                    explanation, because device mode has no account to sign in
 *                    to and no email to send;
 *   cloud signed-out — the real sign-in panel.
 *
 * Before this, a device workspace that had been signed out simply opened again:
 * the fallback session was re-created on the next auth read, so sign-out was a
 * decoration. It now requires an explicit choice.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { HardDrive, Loader2 } from 'lucide-react';
import AuthPanel from './AuthPanel';
import { useAuth } from './AuthProvider';

export interface RequireAuthProps {
  children: ReactNode;
  notice?: string;
  title?: string;
}

function DeviceModeGate({ notice }: { notice?: string }) {
  const { t } = useTranslation();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const enter = () => {
    setBusy(true);
    void auth.enterDeviceMode().finally(() => setBusy(false));
  };

  return (
    <div className="nova-gate">
      <div className="nova-card flex max-w-md flex-col gap-3 p-5">
        <div className="flex items-center gap-2">
          <HardDrive size={16} aria-hidden="true" className="text-ws-text-3" />
          <h1 className="text-[15px] font-medium text-ws-text">{t('wsDeviceGateTitle')}</h1>
        </div>
        {notice ? <p className="text-[13px] text-ws-text-2">{notice}</p> : null}
        <p className="text-[13px] text-ws-text-2">{t('wsDeviceGateBody')}</p>
        <p className="text-[12px] text-ws-text-3">{t('wsDeviceGateNoEmail')}</p>
        <button
          type="button"
          className="nova-btn nova-btn--primary self-start"
          onClick={enter}
          disabled={busy}
        >
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
          {t('wsDeviceGateCta')}
        </button>
      </div>
    </div>
  );
}

export default function RequireAuth({ children, title, notice }: RequireAuthProps) {
  const { t } = useTranslation();
  const auth = useAuth();

  if (auth.status === 'loading') {
    return (
      <div className="nova-gate" role="status" aria-live="polite">
        {title ? <h1 className="sr-only">{title}</h1> : null}
        <div className="nova-card flex items-center gap-3 p-5">
          <Loader2 size={16} className="animate-spin text-ws-text-3" aria-hidden="true" />
          <p className="text-[13px] text-ws-text-2">{t('wsAuthLoading')}</p>
        </div>
      </div>
    );
  }

  if (auth.status === 'signed-out') {
    if (auth.mode === 'device') return <DeviceModeGate notice={notice} />;
    return <AuthPanel layout="immersive" notice={notice} />;
  }

  return <>{children}</>;
}
