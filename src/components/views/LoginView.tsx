import React, { useState } from 'react';
import { BrandLogo } from '../BrandLogo';
import { OfflineIndicator } from '../OfflineIndicator';
import { SnackbarState } from '../../types/models';

export type AuthTab = 'signin' | 'signup' | 'reset';
export type CookieDecision = 'accepted' | 'rejected';

export interface LoginViewProps {
  authSubmitting: boolean;
  showCookieBanner: boolean;
  snackbar: SnackbarState | null;
  onEmailSignIn: (email: string, password: string) => Promise<void> | void;
  onEmailSignUp: (
    name: string,
    email: string,
    password: string
  ) => Promise<void> | void;
  onRequestPasswordReset?: (email: string) => Promise<boolean> | boolean | void;
  onOAuthLogin: (provider: 'google') => Promise<void> | void;
  onCookieDecision: (decision: CookieDecision) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  authSubmitting,
  showCookieBanner,
  snackbar,
  onEmailSignIn,
  onEmailSignUp,
  onRequestPasswordReset,
  onOAuthLogin,
  onCookieDecision,
}) => {
  const [authTab, setAuthTab] = useState<AuthTab>('signin');
  const [loginEmail, setLoginEmail] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [signupName, setSignupName] = useState<string>('');
  const [signupEmail, setSignupEmail] = useState<string>('');
  const [signupPassword, setSignupPassword] = useState<string>('');
  const [resetEmail, setResetEmail] = useState<string>('');

  const handleSignInSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void onEmailSignIn(loginEmail, loginPassword);
  };

  const handleSignUpSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void onEmailSignUp(signupName, signupEmail, signupPassword);
  };

  const handleResetSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!onRequestPasswordReset) return;
    const ok = await onRequestPasswordReset(resetEmail);
    if (ok) {
      setLoginEmail(resetEmail.trim());
      setAuthTab('signin');
    }
  };

  return (
    <div className="min-h-screen bg-[#0F0F13] text-white flex flex-col justify-center items-center p-6 relative">
      <div className="w-full max-w-md bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <BrandLogo />
          </div>
          <p className="text-sm text-[#8B8B99]">
            Conecta por afinidad mutua en Música, Deportes y Cultura y expresión cerca de tu municipio.
          </p>
        </div>

        {/* Selector de pestañas: Iniciar sesión | Crear cuenta */}
        <div className="grid grid-cols-2 p-1 bg-[#0F0F13] rounded-full border border-[#2A2A35]">
          <button
            type="button"
            onClick={() => setAuthTab('signin')}
            className={`min-h-[40px] rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              authTab === 'signin'
                ? 'bg-[#00E5FF] text-[#0F0F13]'
                : 'text-[#8B8B99] hover:text-white'
            }`}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            onClick={() => setAuthTab('signup')}
            className={`min-h-[40px] rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              authTab === 'signup'
                ? 'bg-[#00E5FF] text-[#0F0F13]'
                : 'text-[#8B8B99] hover:text-white'
            }`}
          >
            Crear cuenta
          </button>
        </div>

        {authTab === 'signin' ? (
          /* 1) Iniciar sesión (Email y Contraseña) */
          <form onSubmit={handleSignInSubmit} className="space-y-5">
            <div>
              <label className="block text-xs text-[#8B8B99] mb-1">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="tu@correo.com"
                className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 text-sm text-white transition-colors"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1 gap-2">
                <label className="block text-xs text-[#8B8B99]">
                  Contraseña
                </label>
                {onRequestPasswordReset && (
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(loginEmail);
                      setAuthTab('reset');
                    }}
                    className="text-[11px] font-semibold text-[#00E5FF] hover:underline cursor-pointer"
                  >
                    ¿Has olvidado tu contraseña?
                  </button>
                )}
              </div>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 text-sm text-white transition-colors"
              />
            </div>
            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full min-h-[46px] rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_20px_rgba(0,229,255,0.3)] disabled:opacity-50"
            >
              {authSubmitting ? 'Iniciando sesión...' : 'Iniciar sesión'}
            </button>
          </form>
        ) : authTab === 'reset' ? (
          /* 1b) Recuperación de contraseña (Supabase resetPasswordForEmail) */
          <form onSubmit={handleResetSubmit} className="space-y-5">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-white">
                Recuperar contraseña
              </h2>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                Introduce tu correo electrónico y te enviaremos un enlace seguro para establecer una nueva contraseña.
              </p>
            </div>
            <div>
              <label className="block text-xs text-[#8B8B99] mb-1">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="tu@correo.com"
                className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 text-sm text-white transition-colors"
              />
            </div>
            <div className="space-y-2.5">
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full min-h-[46px] rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_20px_rgba(0,229,255,0.3)] disabled:opacity-50"
              >
                {authSubmitting
                  ? 'Enviando enlace...'
                  : 'Enviar enlace de recuperación'}
              </button>
              <button
                type="button"
                disabled={authSubmitting}
                onClick={() => setAuthTab('signin')}
                className="w-full min-h-[40px] rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-[#00E5FF] text-[#8B8B99] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Volver a iniciar sesión
              </button>
            </div>
          </form>
        ) : (
          /* 2) Dar de alta / Crear cuenta (ÚNICAMENTE Nombre, Correo electrónico y Contraseña) */
          <form onSubmit={handleSignUpSubmit} className="space-y-4">
            <div>
              <label className="block text-xs text-[#8B8B99] mb-1">
                Nombre
              </label>
              <input
                type="text"
                required
                value={signupName}
                onChange={(e) => setSignupName(e.target.value)}
                placeholder="Tu nombre o alias"
                className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2 text-sm text-white transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs text-[#8B8B99] mb-1">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={signupEmail}
                onChange={(e) => setSignupEmail(e.target.value)}
                placeholder="tu@correo.com"
                className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2 text-sm text-white transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs text-[#8B8B99] mb-1">
                Contraseña
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={signupPassword}
                onChange={(e) => setSignupPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2 text-sm text-white transition-colors"
              />
            </div>
            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full min-h-[46px] rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_20px_rgba(0,229,255,0.3)] disabled:opacity-50"
            >
              {authSubmitting ? 'Creando cuenta...' : 'Crear cuenta'}
            </button>
          </form>
        )}

        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-[#2A2A35]" />
          <span className="text-xs text-[#8B8B99]">O continúa con</span>
          <div className="h-px flex-1 bg-[#2A2A35]" />
        </div>

        {/* 3) Continuar con Google */}
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={authSubmitting}
            onClick={() => void onOAuthLogin('google')}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-[#00E5FF] text-white text-xs font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <svg
              className="w-4 h-4 shrink-0"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                fill="#4285F4"
                d="M23.49 12.275c0-.79-.07-1.54-.19-2.275H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.815z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            <span>Continuar con Google</span>
          </button>
        </div>
      </div>

      {/* Banner flotante inferior de Política de Cookies (No bloqueante) */}
      {showCookieBanner && (
        <div className="fixed bottom-4 inset-x-4 z-40 pointer-events-none flex justify-center">
          <div className="pointer-events-auto max-w-2xl w-full bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-4 shadow-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <p className="text-xs text-[#8B8B99] leading-relaxed">
              <strong className="text-white">Política de Cookies:</strong> Utilizamos almacenamiento local únicamente para mantener tu sesión activa y recordar tus preferencias de privacidad.
            </p>
            <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={() => onCookieDecision('rejected')}
                className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#0F0F13] border border-[#FF007F] text-[#FF007F] text-xs font-bold hover:bg-[#FF007F] hover:text-white transition-colors cursor-pointer"
              >
                Rechazar
              </button>
              <button
                type="button"
                onClick={() => onCookieDecision('accepted')}
                className="min-h-[38px] px-5 py-1.5 rounded-full bg-[#00E5FF] text-[#0F0F13] text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
              >
                Aceptar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SnackBar en pantalla de Login */}
      {snackbar && (
        <div className="fixed top-6 right-4 z-50 max-w-md bg-[#1A1A24] border border-[#2A2A35] rounded-xl px-4 py-3 shadow-2xl flex items-center gap-3">
          <div
            className={`w-2 h-6 rounded-full shrink-0 ${
              snackbar.type === 'error' ? 'bg-[#FF007F]' : 'bg-[#00E5FF]'
            }`}
          />
          <p className="text-xs font-medium text-white">{snackbar.message}</p>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
};
