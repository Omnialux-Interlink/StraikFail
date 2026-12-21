import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  GothicButton,
  GothicDivider,
  GothicIconButton,
  GothicPanel,
} from './GothicPrimitives';
import { ModalDialog } from './ModalDialog';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <GothicButton
        type="button"
        variant="surface-cyan"
        size="sm"
        onClick={install}
        className="shrink-0"
        title="Instalar aplicación en tu dispositivo"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Instalar App</span>
      </GothicButton>
    );
  }

  if (isIOS) {
    return (
      <>
        <GothicButton
          type="button"
          variant="surface-cyan"
          size="sm"
          onClick={() => setShowIOSGuide(true)}
          className="shrink-0"
          title="Instalar en iPhone / iPad"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Instalar en iOS</span>
        </GothicButton>

        <ModalDialog
          isOpen={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          titleId="ios-pwa-install-guide-title"
          contentClassName="w-full max-w-sm my-auto"
        >
          <GothicPanel
            stroke="var(--accent-cyan)"
            glow="cyan-soft"
            className="w-full shadow-2xl"
            contentClassName="p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[#00E5FF] min-w-0">
                <Share className="w-5 h-5 shrink-0" />
                <h3
                  id="ios-pwa-install-guide-title"
                  className="font-display text-lg font-bold text-white leading-snug"
                >
                  Instalar en iPhone / iPad
                </h3>
              </div>
              <GothicIconButton
                size="sm"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Cerrar guía de instalación"
              >
                <X className="w-4 h-4" />
              </GothicIconButton>
            </div>
            <GothicDivider />
            <p className="text-xs text-[#8B8B99] leading-relaxed">
              1. Pulsa el botón <strong className="text-white">Compartir</strong> en la barra inferior de Safari.
              <br />
              2. Desliza hacia abajo y selecciona{' '}
              <strong className="text-[#00E5FF]">Añadir a pantalla de inicio</strong>.
            </p>
            <GothicButton
              type="button"
              variant="primary"
              size="md"
              fullWidth
              onClick={() => setShowIOSGuide(false)}
            >
              Entendido
            </GothicButton>
          </GothicPanel>
        </ModalDialog>
      </>
    );
  }

  return null;
};
