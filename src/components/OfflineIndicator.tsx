import React, { useEffect, useMemo, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { buildAdQuadratumPath } from '../lib/gothicGeometry';
import { GothicFrame } from './GothicFrame';

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const diamondPath = useMemo(() => buildAdQuadratumPath(8, 0.5), []);

  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 md:bottom-4 left-4 z-[60] max-w-[calc(100vw-2rem)]">
      <GothicFrame
        variant="naveta"
        tip={10}
        sagita={2}
        fill="var(--bg-surface)"
        stroke="var(--accent-pink)"
        strokeWidth={1.25}
        glow="pink-soft"
        contentClassName="flex items-center gap-2.5 px-[22px] py-2 text-xs font-semibold text-white"
      >
        <WifiOff className="w-3.5 h-3.5 text-[#FF007F] shrink-0" />
        <svg
          width={8}
          height={8}
          viewBox="0 0 8 8"
          aria-hidden="true"
          className="shrink-0 overflow-visible drop-shadow-[0_0_6px_rgba(255,0,127,0.85)]"
        >
          <path d={diamondPath} fill="var(--accent-pink)" />
        </svg>
        <span className="min-w-0">Modo sin conexión — Usando caché local de activos</span>
      </GothicFrame>
    </div>
  );
};
