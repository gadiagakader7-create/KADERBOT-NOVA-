import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AppConfig } from '../types/kaderbot';
import {
  activateAdminSession,
  apiService,
  onAdminSessionInvalidated,
} from '../services/apiService';
import { stopTtsSpeech } from '../domains/action';

interface UseAdminAuthOptions {
  isMobileNative: boolean;
  setConfig: React.Dispatch<React.SetStateAction<AppConfig>>;
  onLockCleanup: () => void;
}

export function useAdminAuth({
  isMobileNative,
  setConfig,
  onLockCleanup,
}: UseAdminAuthOptions) {
  const [isAdmin, setIsAdmin] = useState(false);

  const onLockCleanupRef = useRef(onLockCleanup);
  onLockCleanupRef.current = onLockCleanup;

  const readAdminUrlParam = useCallback(() => {
    if (typeof window === 'undefined' || isMobileNative) return false;
    return new URLSearchParams(window.location.search).get('admin') === 'true';
  }, [isMobileNative]);

  const [hasAdminUrlParam, setHasAdminUrlParam] = useState<boolean>(() => readAdminUrlParam());

  const lockAdmin = useCallback(() => {
    stopTtsSpeech();
    void apiService.logoutAdminSession();
    setIsAdmin(false);
    onLockCleanupRef.current();
  }, []);

  const exitToPublic = useCallback(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('admin');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', nextUrl || '/');
    }
    setHasAdminUrlParam(false);
    lockAdmin();
  }, [lockAdmin]);

  const handleAdminAuthenticated = useCallback(
    (sessionId: string, tokenToSave: string) => {
      if (isMobileNative) return;
      activateAdminSession(sessionId);
      const trimmedToken = tokenToSave.trim();
      if (trimmedToken) {
        setConfig(prev => {
          if ((prev.adminToken || '').trim() === trimmedToken) return prev;
          const next = { ...prev, adminToken: trimmedToken };
          try {
            localStorage.setItem('kaderbot_config', JSON.stringify(next));
          } catch {}
          return next;
        });
      }
      setIsAdmin(true);
    },
    [isMobileNative, setConfig]
  );

  useEffect(() => {
    const handlePopState = () => {
      const nextHasParam = readAdminUrlParam();
      setHasAdminUrlParam(nextHasParam);
      if (!nextHasParam) {
        lockAdmin();
      }
    };

    const unsubscribe = onAdminSessionInvalidated(() => {
      lockAdmin();
    });

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      unsubscribe();
    };
  }, [lockAdmin, readAdminUrlParam]);

  // Verrouillage automatique côté client après 30 min sans interaction utilisateur.
  useEffect(() => {
    if (!isAdmin) return;
    const IDLE_LOCK_MS = 30 * 60 * 1000;
    let idleTimerId = window.setTimeout(() => {
      lockAdmin();
    }, IDLE_LOCK_MS);

    const resetIdleTimer = () => {
      window.clearTimeout(idleTimerId);
      idleTimerId = window.setTimeout(() => {
        lockAdmin();
      }, IDLE_LOCK_MS);
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    for (const evt of events) {
      window.addEventListener(evt, resetIdleTimer, { passive: true });
    }

    return () => {
      window.clearTimeout(idleTimerId);
      for (const evt of events) {
        window.removeEventListener(evt, resetIdleTimer);
      }
    };
  }, [isAdmin, lockAdmin]);

  return {
    isAdmin,
    hasAdminUrlParam,
    lockAdmin,
    exitToPublic,
    handleAdminAuthenticated,
  };
}
