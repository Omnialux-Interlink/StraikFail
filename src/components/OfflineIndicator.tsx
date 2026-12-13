import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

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

  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-full bg-[#1A1A24] border border-[#FF007F] px-3.5 py-2 text-xs font-semibold text-white shadow-2xl">
      <WifiOff className="w-3.5 h-3.5 text-[#FF007F] shrink-0" />
      <span className="h-2 w-2 rounded-full bg-[#FF007F] animate-pulse shrink-0" />
      <span>Modo sin conexión — Usando caché local de activos</span>
    </div>
  );
};
