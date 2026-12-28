/**
 * Workspace gate.
 *
 * There is nothing to sign into any more: the workspace opens on this device's
 * own store. The only state worth waiting for is the first read of that store,
 * which shows a status card so the shell never flashes an empty workspace.
 *
 * History: this used to branch three ways — loading, "use this device" (a device
 * workspace with no account), and a cloud sign-in panel. The panel and the cloud
 * branch were removed with cloud storage.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { useAuth } from './AuthProvider';

export interface RequireAuthProps {
  children: ReactNode;
  notice?: string;
  title?: string;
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

  return (
    <>
      {notice ? (
        <p className="mx-auto max-w-3xl px-4 pt-3 text-[12.5px] text-ws-text-3" role="status">
          {notice}
        </p>
      ) : null}
      {children}
    </>
  );
}
