import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#00E5FF]/15 border border-[#00E5FF] text-[#00E5FF] hover:bg-[#00E5FF] hover:text-[#0F0F13] text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-[0_0_12px_rgba(0,229,255,0.25)]"
        title="Instalar aplicación en tu dispositivo"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#1A1A24] border border-[#00E5FF]/60 text-[#00E5FF] hover:border-[#00E5FF] text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Instalar en iPhone / iPad"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Instalar en iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-[16px] bg-[#1A1A24] border border-[#2A2A35] p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#00E5FF]">
                  <Share className="w-5 h-5 shrink-0" />
                  <h3 className="text-base font-bold text-white">
                    Instalar en iPhone / iPad
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-8 h-8 rounded-full bg-[#0F0F13] border border-[#2A2A35] flex items-center justify-center text-[#8B8B99] hover:text-white cursor-pointer"
                  aria-label="Cerrar guía de instalación"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                1. Pulsa el botón <strong className="text-white">Compartir</strong> en la barra inferior de Safari.
                <br />
                2. Desliza hacia abajo y selecciona{' '}
                <strong className="text-[#00E5FF]">Añadir a pantalla de inicio</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="min-h-[42px] w-full rounded-full bg-[#00E5FF] text-[#0F0F13] text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
