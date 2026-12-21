import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { getErrorMessage } from '../lib/profileUtils';
import {
  clearPrivatePhotoUrlCache,
  deleteAllOwnR2AccountPhotos,
} from '../lib/photoStorageClient';
import { CookieDecision } from '../components/views/LoginView';

const COOKIE_CONSENT_STORAGE_KEY = 'straikfail_cookie_consent';

export interface UseAuthSessionOptions {
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
  onSessionCleared?: () => void;
}

export function useAuthSession({
  onShowSnackbar,
  onSessionCleared,
}: UseAuthSessionOptions) {
  const [session, setSession] = useState<Session | null>(null);
  const [authInitializing, setAuthInitializing] = useState<boolean>(true);
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);

  // Política de Cookies (persistida en localStorage)
  const [showCookieBanner, setShowCookieBanner] = useState<boolean>(false);

  // Eliminación definitiva de cuenta
  const [isDeleteAccountModalOpen, setIsDeleteAccountModalOpen] =
    useState<boolean>(false);
  const [deletingAccount, setDeletingAccount] = useState<boolean>(false);

  const onSessionClearedRef = useRef<(() => void) | undefined>(
    onSessionCleared
  );
  onSessionClearedRef.current = onSessionCleared;

  const currentUserId = session?.user?.id ?? null;

  const defaultDisplayName = useMemo(() => {
    const metadata = session?.user?.user_metadata as
      | Record<string, unknown>
      | undefined;
    if (typeof metadata?.full_name === 'string' && metadata.full_name.trim()) {
      return metadata.full_name.trim();
    }
    if (typeof metadata?.name === 'string' && metadata.name.trim()) {
      return metadata.name.trim();
    }
    return '';
  }, [session?.user?.user_metadata]);

  const resetAuthModalsState = useCallback(() => {
    setIsDeleteAccountModalOpen(false);
  }, []);

  // 1. Verificar decisión previa de Política de Cookies
  useEffect(() => {
    try {
      const decision = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
      if (!decision) {
        setShowCookieBanner(true);
      }
    } catch {
      setShowCookieBanner(true);
    }
  }, []);

  const handleCookieDecision = useCallback((decision: CookieDecision) => {
    try {
      window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, decision);
    } catch {
      // Ignorar restricciones de navegador en modo incógnito
    }
    setShowCookieBanner(false);
  }, []);

  // 2. Verificar sesión real en Supabase (getSession + onAuthStateChange)
  useEffect(() => {
    let isActive = true;

    const initSession = async () => {
      try {
        const {
          data: { session: activeSession },
          error,
        } = await supabase.auth.getSession();
        if (!isActive) return;
        if (error) {
          onShowSnackbar(error.message, 'error');
        }
        setSession(activeSession);
      } catch (err: unknown) {
        if (isActive) {
          onShowSnackbar(
            `Error al verificar la sesión: ${getErrorMessage(err)}`,
            'error'
          );
        }
      } finally {
        if (isActive) {
          setAuthInitializing(false);
        }
      }
    };

    void initSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!isActive) return;
      setSession(newSession);
      if (!newSession) {
        resetAuthModalsState();
        onSessionClearedRef.current?.();
      }
    });

    return () => {
      isActive = false;
      subscription.unsubscribe();
    };
  }, [onShowSnackbar, resetAuthModalsState]);

  const handleEmailSignIn = useCallback(
    async (email: string, password: string) => {
      if (!email.trim() || !password) {
        onShowSnackbar('Introduce tu correo electrónico y contraseña.', 'error');
        return;
      }

      setAuthSubmitting(true);
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          onShowSnackbar(error.message, 'error');
        }
      } catch (err: unknown) {
        onShowSnackbar(
          `Error de red al iniciar sesión: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setAuthSubmitting(false);
      }
    },
    [onShowSnackbar]
  );

  const handleEmailSignUp = useCallback(
    async (rawName: string, rawEmail: string, password: string) => {
      const name = rawName.trim();
      const email = rawEmail.trim();
      if (!name || !email || password.length < 6) {
        onShowSnackbar(
          'Completa Nombre, Correo electrónico y una contraseña de al menos 6 caracteres.',
          'error'
        );
        return;
      }

      setAuthSubmitting(true);
      try {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: name },
          },
        });
        if (error) {
          onShowSnackbar(error.message, 'error');
        } else if (data.user && !data.session) {
          onShowSnackbar(
            'Cuenta creada. Inicia sesión con tu correo y contraseña (asegúrate de tener desactivada la confirmación por correo en Supabase Auth).',
            'error'
          );
        } else {
          onShowSnackbar('Cuenta creada correctamente.');
        }
      } catch (err: unknown) {
        onShowSnackbar(
          `Error de red al crear la cuenta: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setAuthSubmitting(false);
      }
    },
    [onShowSnackbar]
  );

  const handleOAuthLogin = useCallback(
    async (provider: 'google') => {
      setAuthSubmitting(true);
      try {
        const { error } = await supabase.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo: window.location.origin,
          },
        });
        if (error) {
          onShowSnackbar(error.message, 'error');
        }
      } catch (err: unknown) {
        onShowSnackbar(
          `Error al iniciar OAuth con ${provider}: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setAuthSubmitting(false);
      }
    },
    [onShowSnackbar]
  );

  const handleSignOut = useCallback(async () => {
    try {
      clearPrivatePhotoUrlCache();
      const { error } = await supabase.auth.signOut();
      if (error) {
        onShowSnackbar(`Error al cerrar sesión: ${error.message}`, 'error');
      }
    } catch (err: unknown) {
      onShowSnackbar(
        `Error de red al cerrar sesión: ${getErrorMessage(err)}`,
        'error'
      );
    }
  }, [onShowSnackbar]);

  const handleDeleteOwnAccount = useCallback(async () => {
    setDeletingAccount(true);
    try {
      // Limpieza best-effort en Cloudflare R2 (y en Storage si hubiese audio/vídeo) antes de eliminar el usuario.
      if (currentUserId) {
        try {
          await deleteAllOwnR2AccountPhotos();
        } catch {
          // No bloquear el derecho de eliminación de cuenta si falla la limpieza auxiliar en R2
        }
        try {
          const { data: listedFiles } = await supabase.storage
            .from('profile-media')
            .list(currentUserId, { limit: 1000 });
          const objectPaths = (listedFiles ?? [])
            .filter((entry) => entry.name && !entry.name.endsWith('/'))
            .map((entry) => `${currentUserId}/${entry.name}`);
          if (objectPaths.length > 0) {
            await supabase.storage.from('profile-media').remove(objectPaths);
          }
        } catch {
          // No bloquear el derecho de eliminación de cuenta si falla la limpieza auxiliar
        }
      }

      const { error } = await supabase.rpc('delete_own_account');
      if (error) {
        onShowSnackbar(`Error al eliminar cuenta: ${error.message}`, 'error');
        return;
      }

      clearPrivatePhotoUrlCache();
      resetAuthModalsState();
      onSessionClearedRef.current?.();
      setSession(null);

      try {
        await supabase.auth.signOut();
      } catch {
        // Sesión ya cerrada o token revocado al eliminar la cuenta
      }

      onShowSnackbar('Tu cuenta ha sido eliminada definitivamente.');
    } catch (err: unknown) {
      onShowSnackbar(
        `Error de red al eliminar cuenta: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setDeletingAccount(false);
    }
  }, [currentUserId, onShowSnackbar, resetAuthModalsState]);

  return {
    session,
    currentUserId,
    defaultDisplayName,
    authInitializing,
    authSubmitting,
    showCookieBanner,
    isDeleteAccountModalOpen,
    setIsDeleteAccountModalOpen,
    deletingAccount,
    handleCookieDecision,
    handleEmailSignIn,
    handleEmailSignUp,
    handleOAuthLogin,
    handleSignOut,
    handleDeleteOwnAccount,
  };
}
