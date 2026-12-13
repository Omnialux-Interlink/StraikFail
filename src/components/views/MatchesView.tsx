import React, { Suspense } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import {
  formatProfileDisciplinesSummary,
  getPrimaryImageUrl,
} from '../../lib/profileUtils';
import { MatchRecord, UserProfile } from '../../types/models';

const StraikExperienceContainer = React.lazy(() =>
  import('../StraikExperienceContainer').then((m) => ({
    default: m.StraikExperienceContainer,
  }))
);

export interface MatchesViewProps {
  matches: MatchRecord[];
  loadingMatches: boolean;
  activeMatch: MatchRecord | undefined;
  currentUserId: string | null;
  currentProfile: UserProfile | null;
  onlineUserIds: ReadonlySet<string>;
  mobileExperienceOpen: boolean;
  onSelectMatch: (matchId: string) => void;
  onBackMobile: () => void;
  onRefreshMatches: () => void;
  onOpenExplore: () => void;
  onOpenPartnerProfile: (partner: MatchRecord['partner']) => void;
  onOpenProfileEditor: () => void;
  onUnmatch: (matchId: string) => void;
  onRequestBlockUser: (match: MatchRecord) => void;
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
}

export const MatchesView: React.FC<MatchesViewProps> = ({
  matches,
  loadingMatches,
  activeMatch,
  currentUserId,
  currentProfile,
  onlineUserIds,
  mobileExperienceOpen,
  onSelectMatch,
  onBackMobile,
  onRefreshMatches,
  onOpenExplore,
  onOpenPartnerProfile,
  onOpenProfileEditor,
  onUnmatch,
  onRequestBlockUser,
  onShowSnackbar,
}) => {
  return (
    <div
      className={`w-full max-w-6xl mx-auto my-0 md:my-6 bg-[#1A1A24] md:border border-[#2A2A35] md:rounded-[16px] overflow-hidden flex ${
        mobileExperienceOpen
          ? 'h-[100dvh] max-h-[100dvh] flex-col md:flex-row'
          : 'h-[calc(100dvh-7rem)]'
      } md:h-[calc(100dvh-6.5rem)] md:max-h-[820px]`}
    >
      {/* Lista de usuarios con straik (Pantalla completa en móvil cuando no hay experiencia abierta) */}
      <div
        className={`w-full md:w-80 lg:w-96 md:border-r border-[#2A2A35] bg-[#0F0F13]/60 flex-col h-full overflow-hidden ${
          mobileExperienceOpen ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#2A2A35] flex items-center justify-between shrink-0">
          <h2 className="text-base font-bold text-white">
            Straiks ({matches.length})
          </h2>
          <button
            type="button"
            onClick={onRefreshMatches}
            className="min-w-[36px] min-h-[36px] rounded-full bg-[#1A1A24] border border-[#2A2A35] text-[#8B8B99] hover:text-white flex items-center justify-center cursor-pointer"
            aria-label="Refrescar Straiks"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {loadingMatches ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <Loader2 className="w-6 h-6 text-[#00E5FF] animate-spin" />
          </div>
        ) : matches.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <p className="text-sm text-[#8B8B99] mb-4">
              Todavía no tienes Straiks activos.
            </p>
            <button
              type="button"
              onClick={onOpenExplore}
              className="min-h-[44px] px-5 py-2 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-xs cursor-pointer"
            >
              Explorar perfiles
            </button>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#2A2A35]">
            {matches.map((m) => {
              const isSelected = m.id === activeMatch?.id;
              const partnerAvatar = getPrimaryImageUrl(m.partner.media_urls);
              const isPartnerOnline = onlineUserIds.has(m.partner.id);
              const partnerSummary = formatProfileDisciplinesSummary(
                m.partner,
                2
              );
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMatch(m.id)}
                  className={`w-full text-left px-4 sm:px-5 py-3.5 transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                    isSelected ? 'bg-[#1A1A24]' : 'hover:bg-[#1A1A24]/50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="relative shrink-0">
                      <div className="w-11 h-11 rounded-full bg-[#1A1A24] border border-[#2A2A35] overflow-hidden flex items-center justify-center">
                        {partnerAvatar ? (
                          <img
                            src={partnerAvatar}
                            alt={m.partner.full_name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-sm font-bold text-[#00E5FF]">
                            {(m.partner.full_name?.[0] || 'S').toUpperCase()}
                          </span>
                        )}
                      </div>
                      {isPartnerOnline && (
                        <span
                          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 ring-2 ring-[#0F0F13] shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                          title="Activo ahora"
                          aria-label="Usuario activo ahora"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-white truncate">
                        {m.partner.full_name}
                      </p>
                      <p className="text-xs text-[#8B8B99] truncate mt-0.5">
                        {m.partner.city_name}
                        {partnerSummary ? ` · ${partnerSummary}` : ''}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Contenedor de experiencia compartida de 5 etapas vinculada al match_id (carga diferida) */}
      <div
        className={`flex flex-col h-[100dvh] overflow-hidden w-full bg-[#1A1A24] md:flex-1 md:h-full ${
          !mobileExperienceOpen ? 'max-md:hidden' : ''
        }`}
      >
        {!activeMatch || !currentUserId ? (
          <div className="flex-1 flex items-center justify-center text-sm text-[#8B8B99] p-6 text-center">
            Selecciona un Straik para iniciar o continuar la experiencia de 5 etapas.
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center p-8 bg-[#1A1A24]">
                <Loader2 className="w-7 h-7 text-[#00E5FF] animate-spin" />
              </div>
            }
          >
            <StraikExperienceContainer
              key={activeMatch.id}
              match={activeMatch}
              currentUserId={currentUserId}
              currentProfile={currentProfile}
              isPartnerOnline={onlineUserIds.has(activeMatch.partner.id)}
              onBackMobile={onBackMobile}
              onOpenPartnerProfile={onOpenPartnerProfile}
              onOpenProfileEditor={onOpenProfileEditor}
              onUnmatch={onUnmatch}
              onRequestBlockUser={onRequestBlockUser}
              onShowSnackbar={onShowSnackbar}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
};
