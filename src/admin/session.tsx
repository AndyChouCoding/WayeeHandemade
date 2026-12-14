'use client';

import { hasPermission, type Permission } from '@/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setSessionLostHandler, type Me } from './api';

type Session = {
  status: 'loading' | 'signed-out' | 'signed-in';
  me: Me | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Re-reads the profile, e.g. after the studio was renamed. */
  reload: () => Promise<void>;
  can: (permission: Permission) => boolean;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Session['status']>('loading');
  const [me, setMe] = useState<Me | null>(null);

  const signOut = useCallback(() => {
    setMe(null);
    setStatus('signed-out');
  }, []);

  const loadMe = useCallback(async () => {
    setMe(await api.me());
    setStatus('signed-in');
  }, []);

  useEffect(() => {
    setSessionLostHandler(signOut);
    loadMe().catch(signOut);
  }, [loadMe, signOut]);

  const value = useMemo<Session>(
    () => ({
      status,
      me,
      async login(email, password) {
        setMe(await api.login(email, password));
        setStatus('signed-in');
      },
      async logout() {
        await api.logout();
        signOut();
      },
      reload: loadMe,
      can: (permission) => !!me && hasPermission(me.role, permission),
    }),
    [status, me, loadMe, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside <SessionProvider>');
  return session;
}
