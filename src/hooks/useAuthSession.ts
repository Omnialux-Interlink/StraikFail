import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { getErrorMessage } from '../lib/profileUtils';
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

  // Recuperación de contraseña
  const [isPasswordRecoveryOpen, setIsPasswordRecoveryOpen] =
    useState<boolean>(false);
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmNewPassword, setConfirmNewPassword] = useState<string>('');
  const [updatingPassword, setUpdatingPassword] = useState<boolean>(false);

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
    setIsPasswordRecoveryOpen(false);
    setNewPassword('');
    setConfirmNewPassword('');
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
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!isActive) return;
      setSession(newSession);
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecoveryOpen(true);
      }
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
            'Cuenta creada. Revisa tu correo electrónico para confirmar tu cuenta.'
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

  const handlePasswordResetRequest = useCallback(
    async (rawEmail: string): Promise<boolean> => {
      const email = rawEmail.trim();
      if (!email) {
        onShowSnackbar(
          'Introduce tu correo electrónico para recuperar tu contraseña.',
          'error'
        );
        return false;
      }

      setAuthSubmitting(true);
      try {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        });
        if (error) {
          onShowSnackbar(error.message, 'error');
          return false;
        }
        onShowSnackbar(
          'Hemos enviado un enlace de recuperación a tu correo electrónico.'
        );
        return true;
      } catch (err: unknown) {
        onShowSnackbar(
          `Error de red al solicitar recuperación: ${getErrorMessage(err)}`,
          'error'
        );
        return false;
      } finally {
        setAuthSubmitting(false);
      }
    },
    [onShowSnackbar]
  );

  const handleClosePasswordRecovery = useCallback(() => {
    if (updatingPassword) return;
    setIsPasswordRecoveryOpen(false);
    setNewPassword('');
    setConfirmNewPassword('');
  }, [updatingPassword]);

  const handleCompletePasswordRecovery = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (newPassword.length < 6) {
        onShowSnackbar(
          'La nueva contraseña debe tener al menos 6 caracteres.',
          'error'
        );
        return;
      }
      if (newPassword !== confirmNewPassword) {
        onShowSnackbar('Las contraseñas no coinciden.', 'error');
        return;
      }

      setUpdatingPassword(true);
      try {
        const { error } = await supabase.auth.updateUser({
          password: newPassword,
        });
        if (error) {
          onShowSnackbar(error.message, 'error');
          return;
        }
        setIsPasswordRecoveryOpen(false);
        setNewPassword('');
        setConfirmNewPassword('');
        onShowSnackbar('Contraseña actualizada correctamente.');
      } catch (err: unknown) {
        onShowSnackbar(
          `Error de red al actualizar contraseña: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setUpdatingPassword(false);
      }
    },
    [newPassword, confirmNewPassword, onShowSnackbar]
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
      // Limpieza best-effort en Storage mediante la API oficial antes de eliminar el usuario
      // (en instancias modernas de Supabase, DELETE directo sobre storage.objects está protegido).
      if (currentUserId) {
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
    isPasswordRecoveryOpen,
    newPassword,
    setNewPassword,
    confirmNewPassword,
    setConfirmNewPassword,
    updatingPassword,
    isDeleteAccountModalOpen,
    setIsDeleteAccountModalOpen,
    deletingAccount,
    handleCookieDecision,
    handleEmailSignIn,
    handleEmailSignUp,
    handlePasswordResetRequest,
    handleClosePasswordRecovery,
    handleCompletePasswordRecovery,
    handleOAuthLogin,
    handleSignOut,
    handleDeleteOwnAccount,
  };
}
