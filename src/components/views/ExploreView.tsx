import React from 'react';
import {
  Globe,
  Heart,
  Loader2,
  MapPin,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { ExploreFilterSidebar } from '../ExploreFilterSidebar';
import { SwipeCard } from '../SwipeCard';
import {
  DisciplineSelection,
  DiscoveryFeedItem,
  SwipeDirection,
} from '../../types/models';

export interface ExploreViewProps {
  hasDiscoveryDisciplines: boolean;
  missingOwnDisciplines?: boolean;
  missingSeekingDisciplines?: boolean;
  hasProfileCity: boolean;
  isAllSpain: boolean;
  browseAllUsers: boolean;
  radiusKm: number;
  committedRadiusKm: number;
  filterDisciplines: DisciplineSelection[];
  activeDiscoveryFilterCount: number;
  profileSeekingCount: number;
  mobileFiltersOpen: boolean;
  loadingFeed: boolean;
  discoveryFeed: DiscoveryFeedItem[];
  onOpenProfileEditor: () => void;
  onRadiusChange: (nextVal: number) => void;
  onCommitRadius: () => void;
  onToggleAllSpain: () => void;
  onEnableAllSpain: () => void;
  onChangeBrowseAllUsers: (browseAll: boolean) => void;
  onSetMobileFiltersOpen: (open: boolean) => void;
  onChangeFilterDisciplines: (next: DisciplineSelection[]) => void;
  onClearDiscoveryFilters: () => void;
  onApplyProfileSeekingFilters: () => void;
  onRefreshFeed: () => void;
  onSwipe: (candidate: DiscoveryFeedItem, direction: SwipeDirection) => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  hasDiscoveryDisciplines,
  missingOwnDisciplines = false,
  missingSeekingDisciplines = false,
  hasProfileCity,
  isAllSpain,
  browseAllUsers,
  radiusKm,
  committedRadiusKm,
  filterDisciplines,
  activeDiscoveryFilterCount,
  profileSeekingCount,
  mobileFiltersOpen,
  loadingFeed,
  discoveryFeed,
  onOpenProfileEditor,
  onRadiusChange,
  onCommitRadius,
  onToggleAllSpain,
  onEnableAllSpain,
  onChangeBrowseAllUsers,
  onSetMobileFiltersOpen,
  onChangeFilterDisciplines,
  onClearDiscoveryFilters,
  onApplyProfileSeekingFilters,
  onRefreshFeed,
  onSwipe,
}) => {
  const missingProfileMessage =
    missingOwnDisciplines && !missingSeekingDisciplines
      ? 'Completa al menos una disciplina en "Mi perfil" para activar el descubrimiento bidireccional con perfiles compatibles.'
      : !missingOwnDisciplines && missingSeekingDisciplines
        ? 'Añade al menos una disciplina en "Qué busco" para descubrir personas mutuamente compatibles contigo.'
        : 'Para descubrir perfiles mutuamente compatibles, configura al menos una disciplina en "Mi perfil" y otra en "Qué busco".';

  const emptyFeedTitle = browseAllUsers
    ? activeDiscoveryFilterCount > 0
      ? 'No se encontraron perfiles con los filtros seleccionados'
      : isAllSpain
        ? 'No hay más perfiles disponibles en toda España por ahora'
        : `No hay más perfiles disponibles en un radio de ${committedRadiusKm} km`
    : activeDiscoveryFilterCount > 0
      ? 'No se encontraron perfiles compatibles con los filtros seleccionados'
      : isAllSpain
        ? 'No hay más perfiles mutuamente compatibles en toda España por ahora'
        : `No hay más perfiles mutuamente compatibles en un radio de ${committedRadiusKm} km`;

  const emptyFeedSubtitle = browseAllUsers
    ? activeDiscoveryFilterCount > 0
      ? 'Prueba a desmarcar algún filtro en el panel lateral o amplía el radio de búsqueda.'
      : isAllSpain
        ? 'Has revisado todos los perfiles disponibles por ahora. Vuelve a consultar más tarde.'
        : 'Amplía el radio en kilómetros o activa "Toda España" para ver a más personas.'
    : activeDiscoveryFilterCount > 0
      ? 'Prueba a desmarcar algún filtro en el panel lateral o amplía el radio de búsqueda.'
      : isAllSpain
        ? 'Revisa tus selecciones de "Mi perfil" y "Qué busco", cambia a "Todo el mundo" o vuelve más tarde.'
        : 'Amplía el radio en kilómetros, activa "Toda España", prueba "Todo el mundo" o ajusta tu "Mi perfil" y "Qué busco".';

  return (
    <div className="flex-1 flex flex-col">
      {!hasDiscoveryDisciplines && !browseAllUsers ? (
        /* Estado Inicial: faltan disciplinas en "Mi perfil" y/o "Qué busco", con acceso directo a "Ver a todo el mundo" */
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-8 text-center space-y-5">
            <div className="w-14 h-14 rounded-full bg-[#0F0F13] border border-[#00E5FF] flex items-center justify-center mx-auto">
              <Sparkles className="w-6 h-6 text-[#00E5FF]" />
            </div>
            <div className="space-y-2">
              <p className="text-base font-medium text-white leading-relaxed">
                {missingProfileMessage}
              </p>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                También puedes explorar libremente sin configurar intereses usando el modo abierto y descubrir a todas las personas disponibles.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onChangeBrowseAllUsers(true)}
                className="w-full sm:w-auto min-h-[46px] px-6 py-3 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_20px_rgba(0,229,255,0.35)] flex items-center justify-center gap-2"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Ver a todo el mundo</span>
              </button>
              <button
                type="button"
                onClick={onOpenProfileEditor}
                className="w-full sm:w-auto min-h-[46px] px-6 py-3 rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-[#00E5FF] text-white font-bold text-sm transition-colors cursor-pointer"
              >
                Configurar mi perfil
              </button>
            </div>
          </div>
        </div>
      ) : !hasProfileCity && !isAllSpain ? (
        /* Estado informativo: sin municipio configurado para búsqueda por radio km, pero puede activar "Toda España" */
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-8 text-center space-y-5">
            <div className="w-14 h-14 rounded-full bg-[#0F0F13] border border-[#00E5FF] flex items-center justify-center mx-auto">
              <MapPin className="w-6 h-6 text-[#00E5FF]" />
            </div>
            <div className="space-y-2">
              <p className="text-base font-semibold text-white leading-relaxed">
                Para filtrar por distancia en kilómetros necesitas elegir tu municipio en tu perfil.
              </p>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                Si prefieres explorar ya sin configurar ubicación, puedes activar el modo nacional &ldquo;Toda España&rdquo;.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenProfileEditor}
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-xs hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_18px_rgba(0,229,255,0.35)]"
              >
                Elegir mi municipio
              </button>
              <button
                type="button"
                onClick={onEnableAllSpain}
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full bg-[#0F0F13] border border-[#00E5FF] text-[#00E5FF] font-bold text-xs hover:bg-[#00E5FF] hover:text-[#0F0F13] transition-colors cursor-pointer"
              >
                Explorar toda España
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row items-center lg:items-start justify-center p-4 md:p-6 max-w-6xl mx-auto w-full gap-6">
          {/* Barra lateral de filtros por Disciplinas (Desktop fija + Drawer en móvil) */}
          <ExploreFilterSidebar
            selectedDisciplines={filterDisciplines}
            onChangeDisciplines={onChangeFilterDisciplines}
            onClearFilters={onClearDiscoveryFilters}
            onApplyProfileSeeking={onApplyProfileSeekingFilters}
            profileSeekingCount={profileSeekingCount}
            browseAllUsers={browseAllUsers}
            mobileOpen={mobileFiltersOpen}
            onCloseMobile={() => onSetMobileFiltersOpen(false)}
          />

          {/* Columna principal de descubrimiento */}
          <div className="flex-1 flex flex-col items-center justify-between w-full max-w-2xl gap-4 self-stretch">
            {/* Barra superior: selector de modo (Compatibles / Todo el mundo) + radio máximo + Toda España + Filtros móvil */}
            <div className="w-full bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] px-5 py-3.5 flex flex-col gap-3">
              {/* Selector segmentado de modo de descubrimiento accesible en móvil y escritorio */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#2A2A35]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8B8B99]">
                  Modo de descubrimiento
                </span>
                <div
                  role="group"
                  aria-label="Modo de descubrimiento"
                  className="inline-flex items-center p-1 rounded-full bg-[#0F0F13] border border-[#2A2A35]"
                >
                  <button
                    type="button"
                    aria-pressed={!browseAllUsers}
                    onClick={() => onChangeBrowseAllUsers(false)}
                    className={`min-h-[32px] px-3.5 py-1 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      !browseAllUsers
                        ? 'bg-[#00E5FF] text-[#0F0F13] shadow-[0_0_12px_rgba(0,229,255,0.35)]'
                        : 'text-[#8B8B99] hover:text-white'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Compatibles</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={browseAllUsers}
                    onClick={() => onChangeBrowseAllUsers(true)}
                    className={`min-h-[32px] px-3.5 py-1 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      browseAllUsers
                        ? 'bg-[#FF007F] text-white shadow-[0_0_12px_rgba(255,0,127,0.4)]'
                        : 'text-[#8B8B99] hover:text-white'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    <span>Todo el mundo</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center justify-between md:justify-start gap-2.5">
                  <span className="text-xs font-semibold text-white whitespace-nowrap">
                    {isAllSpain
                      ? 'Mostrando perfiles en toda España'
                      : 'Radio máximo de búsqueda:'}
                  </span>
                  {!isAllSpain && (
                    <span className="font-mono text-sm font-bold text-[#00E5FF] tabular-nums">
                      {radiusKm} km
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 flex-1 justify-end">
                  <div
                    className={`flex items-center gap-2.5 flex-1 min-w-[160px] transition-opacity ${
                      isAllSpain ? 'opacity-40' : 'opacity-100'
                    }`}
                  >
                    <span className="font-mono text-[11px] text-[#8B8B99]">
                      10
                    </span>
                    <input
                      type="range"
                      min={10}
                      max={500}
                      step={5}
                      value={radiusKm}
                      onChange={(e) => onRadiusChange(Number(e.target.value))}
                      onMouseUp={onCommitRadius}
                      onTouchEnd={onCommitRadius}
                      onKeyUp={onCommitRadius}
                      className="straik-slider w-full"
                      aria-label="Radio máximo en kilómetros"
                    />
                    <span className="font-mono text-[11px] text-[#8B8B99]">
                      500
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {/* Botón Pill "Toda España" */}
                    <button
                      type="button"
                      onClick={onToggleAllSpain}
                      className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs font-bold border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                        isAllSpain
                          ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF] shadow-[0_0_16px_rgba(0,229,255,0.45)]'
                          : 'bg-[#0F0F13] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                      }`}
                    >
                      Toda España
                    </button>

                    {/* Botón para abrir el panel lateral de filtros en pantallas móviles/tablets (< lg) */}
                    <button
                      type="button"
                      onClick={() => onSetMobileFiltersOpen(true)}
                      className={`lg:hidden min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
                        activeDiscoveryFilterCount > 0
                          ? 'bg-[#00E5FF]/15 text-[#00E5FF] border-[#00E5FF] shadow-[0_0_14px_rgba(0,229,255,0.28)]'
                          : 'bg-[#0F0F13] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                      }`}
                      aria-label="Abrir filtros de disciplinas y nivel"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#00E5FF]" />
                      <span>Filtros</span>
                      {activeDiscoveryFilterCount > 0 && (
                        <span className="font-mono text-[11px] font-bold px-1.5 py-0.2 rounded-full bg-[#00E5FF] text-[#0F0F13]">
                          {activeDiscoveryFilterCount}
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {loadingFeed ? (
              <div className="flex-1 flex items-center justify-center min-h-[420px]">
                <Loader2 className="w-8 h-8 text-[#00E5FF] animate-spin" />
              </div>
            ) : discoveryFeed.length === 0 ? (
              <div className="flex-1 flex items-center justify-center w-full min-h-[420px]">
                <div className="max-w-md w-full bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-8 text-center space-y-4">
                  <p className="text-base font-semibold text-white">
                    {emptyFeedTitle}
                  </p>
                  <p className="text-xs text-[#8B8B99]">{emptyFeedSubtitle}</p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    {activeDiscoveryFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={onClearDiscoveryFilters}
                        className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#0F0F13] border border-[#FF007F] text-[#FF007F] font-bold text-xs cursor-pointer hover:bg-[#FF007F] hover:text-white transition-colors"
                      >
                        Limpiar filtros ({activeDiscoveryFilterCount})
                      </button>
                    )}
                    {!browseAllUsers && (
                      <button
                        type="button"
                        onClick={() => onChangeBrowseAllUsers(true)}
                        className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#0F0F13] border border-[#FF007F] text-[#FF007F] font-bold text-xs cursor-pointer hover:bg-[#FF007F] hover:text-white transition-colors"
                      >
                        Ver a todo el mundo
                      </button>
                    )}
                    {!isAllSpain && (
                      <button
                        type="button"
                        onClick={onEnableAllSpain}
                        className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#0F0F13] border border-[#00E5FF] text-[#00E5FF] font-bold text-xs cursor-pointer"
                      >
                        Activar Toda España
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onRefreshFeed}
                      className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Actualizar búsqueda</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Pila de tarjetas deslizables con animación de entrada suave (fade-in + desplazamiento hacia arriba) */}
                <div className="relative w-full max-w-[440px] h-[540px] md:h-[580px] flex items-center justify-center">
                  {discoveryFeed[1] && (
                    <div
                      key={`preview-${discoveryFeed[1].id}`}
                      className="absolute inset-0 scale-[0.95] translate-y-3 opacity-45 pointer-events-none transition-all duration-300 ease-out"
                    >
                      <SwipeCard profile={discoveryFeed[1]} isPreview />
                    </div>
                  )}
                  <div
                    key={discoveryFeed[0].id}
                    className="relative w-full h-full z-10 animate-card-enter"
                  >
                    <SwipeCard
                      profile={discoveryFeed[0]}
                      onSwipe={(dir) => onSwipe(discoveryFeed[0], dir)}
                    />
                  </div>
                </div>

                {/* Botones de acción Pill (Pass con resplandor #FF007F y Like con resplandor #00E5FF) */}
                <div className="flex items-center justify-center gap-6 pb-2">
                  <button
                    type="button"
                    onClick={() => onSwipe(discoveryFeed[0], 'pass')}
                    className="min-h-[48px] px-8 py-3 rounded-full bg-[#1A1A24] border border-[#FF007F] text-white font-bold text-sm flex items-center gap-2.5 shadow-[0_0_20px_rgba(255,0,127,0.32)] hover:bg-[#FF007F] transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5 text-[#FF007F]" />
                    <span>Pass</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSwipe(discoveryFeed[0], 'like')}
                    className="min-h-[48px] px-8 py-3 rounded-full bg-[#00E5FF] border border-[#00E5FF] text-[#0F0F13] font-bold text-sm flex items-center gap-2.5 shadow-[0_0_22px_rgba(0,229,255,0.42)] hover:opacity-95 transition-opacity cursor-pointer"
                  >
                    <Heart className="w-5 h-5 fill-current" />
                    <span>Like</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
