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
import { GothicFrame } from '../GothicFrame';
import {
  GothicButton,
  GothicDivider,
  GothicPanel,
  GothicSegmentedControl,
} from '../GothicPrimitives';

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
          <GothicPanel
            className="max-w-md w-full"
            contentClassName="p-8 text-center space-y-5"
          >
            <GothicFrame
              variant="adQuadratum"
              fill="var(--bg-primary)"
              stroke="var(--accent-cyan)"
              strokeWidth={1.25}
              glow="cyan-soft"
              className="w-14 h-14 mx-auto"
              contentClassName="w-full h-full flex items-center justify-center p-[18%]"
            >
              <Sparkles className="w-6 h-6 text-[#00E5FF]" />
            </GothicFrame>
            <div className="space-y-2">
              <p className="text-base font-medium text-white leading-relaxed">
                {missingProfileMessage}
              </p>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                También puedes explorar libremente sin configurar intereses usando el modo abierto y descubrir a todas las personas disponibles.
              </p>
            </div>
            <GothicDivider />
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <GothicButton
                type="button"
                variant="primary"
                size="md"
                onClick={() => onChangeBrowseAllUsers(true)}
                className="w-full sm:w-auto"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Ver a todo el mundo</span>
              </GothicButton>
              <GothicButton
                type="button"
                variant="secondary"
                size="md"
                onClick={onOpenProfileEditor}
                className="w-full sm:w-auto"
              >
                Configurar mi perfil
              </GothicButton>
            </div>
          </GothicPanel>
        </div>
      ) : !hasProfileCity && !isAllSpain ? (
        /* Estado informativo: sin municipio configurado para búsqueda por radio km, pero puede activar "Toda España" */
        <div className="flex-1 flex items-center justify-center p-6">
          <GothicPanel
            className="max-w-md w-full"
            contentClassName="p-8 text-center space-y-5"
          >
            <GothicFrame
              variant="adQuadratum"
              fill="var(--bg-primary)"
              stroke="var(--accent-cyan)"
              strokeWidth={1.25}
              glow="cyan-soft"
              className="w-14 h-14 mx-auto"
              contentClassName="w-full h-full flex items-center justify-center p-[18%]"
            >
              <MapPin className="w-6 h-6 text-[#00E5FF]" />
            </GothicFrame>
            <div className="space-y-2">
              <p className="text-base font-semibold text-white leading-relaxed">
                Para filtrar por distancia en kilómetros necesitas elegir tu municipio en tu perfil.
              </p>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                Si prefieres explorar ya sin configurar ubicación, puedes activar el modo nacional &ldquo;Toda España&rdquo;.
              </p>
            </div>
            <GothicDivider />
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <GothicButton
                type="button"
                variant="primary"
                size="md"
                onClick={onOpenProfileEditor}
                className="w-full sm:w-auto"
              >
                Elegir mi municipio
              </GothicButton>
              <GothicButton
                type="button"
                variant="surface-cyan"
                size="md"
                onClick={onEnableAllSpain}
                className="w-full sm:w-auto"
              >
                Explorar toda España
              </GothicButton>
            </div>
          </GothicPanel>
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
          <div className="flex-1 min-w-0 flex flex-col items-center justify-between w-full max-w-2xl gap-4 self-stretch">
            {/* Barra superior: selector de modo concéntrico + radio máximo + Toda España + Filtros móvil */}
            <GothicPanel
              className="w-full"
              contentClassName="p-6 flex flex-col gap-3.5"
            >
              {/* Selector segmentado concéntrico (p = 3.5px) de modo de descubrimiento */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8B8B99]">
                  Modo de descubrimiento
                </span>
                <GothicSegmentedControl
                  ariaLabel="Modo de descubrimiento"
                  value={browseAllUsers ? 'all' : 'compatible'}
                  onChange={(next) => onChangeBrowseAllUsers(next === 'all')}
                  className="w-full sm:w-auto"
                  options={[
                    {
                      value: 'compatible',
                      accent: 'cyan',
                      label: (
                        <>
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>Compatibles</span>
                        </>
                      ),
                    },
                    {
                      value: 'all',
                      accent: 'pink',
                      label: (
                        <>
                          <Globe className="w-3.5 h-3.5 shrink-0" />
                          <span>Todo el mundo</span>
                        </>
                      ),
                    },
                  ]}
                />
              </div>

              <GothicDivider />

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
                    className={`flex items-center gap-2.5 flex-1 min-w-[160px] gothic-transition transition-opacity ${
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
                    {/* Botón Naveta "Toda España" */}
                    <GothicButton
                      type="button"
                      variant={isAllSpain ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={onToggleAllSpain}
                      className="shrink-0"
                    >
                      Toda España
                    </GothicButton>

                    {/* Botón para abrir el panel lateral de filtros en pantallas móviles/tablets (< lg) */}
                    <GothicButton
                      type="button"
                      variant={
                        activeDiscoveryFilterCount > 0
                          ? 'surface-cyan'
                          : 'secondary'
                      }
                      size="sm"
                      onClick={() => onSetMobileFiltersOpen(true)}
                      className="lg:hidden shrink-0"
                      aria-label="Abrir filtros de disciplinas y nivel"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#00E5FF]" />
                      <span>Filtros</span>
                      {activeDiscoveryFilterCount > 0 && (
                        <span className="font-mono text-[11px] font-bold text-[#00E5FF]">
                          ({activeDiscoveryFilterCount})
                        </span>
                      )}
                    </GothicButton>
                  </div>
                </div>
              </div>
            </GothicPanel>

            {loadingFeed ? (
              <div className="flex-1 flex items-center justify-center min-h-[420px]">
                <Loader2 className="w-8 h-8 text-[#00E5FF] animate-spin" />
              </div>
            ) : discoveryFeed.length === 0 ? (
              <div className="flex-1 flex items-center justify-center w-full min-h-[420px]">
                <GothicPanel
                  className="max-w-md w-full"
                  contentClassName="p-8 text-center space-y-4"
                >
                  <p className="font-display text-xl font-bold text-white">
                    {emptyFeedTitle}
                  </p>
                  <p className="text-xs text-[#8B8B99]">{emptyFeedSubtitle}</p>
                  <GothicDivider />
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    {activeDiscoveryFilterCount > 0 && (
                      <GothicButton
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={onClearDiscoveryFilters}
                      >
                        Limpiar filtros ({activeDiscoveryFilterCount})
                      </GothicButton>
                    )}
                    {!browseAllUsers && (
                      <GothicButton
                        type="button"
                        variant="surface-pink"
                        size="sm"
                        onClick={() => onChangeBrowseAllUsers(true)}
                      >
                        Ver a todo el mundo
                      </GothicButton>
                    )}
                    {!isAllSpain && (
                      <GothicButton
                        type="button"
                        variant="surface-cyan"
                        size="sm"
                        onClick={onEnableAllSpain}
                      >
                        Activar Toda España
                      </GothicButton>
                    )}
                    <GothicButton
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={onRefreshFeed}
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Actualizar búsqueda</span>
                    </GothicButton>
                  </div>
                </GothicPanel>
              </div>
            ) : (
              <>
                {/* Pila de tarjetas deslizables con entrada seca gótica */}
                <div className="relative w-full max-w-[440px] h-[540px] md:h-[580px] flex items-center justify-center overflow-visible">
                  {discoveryFeed[1] && (
                    <div
                      key={`preview-${discoveryFeed[1].id}`}
                      className="absolute inset-0 translate-y-3 opacity-40 pointer-events-none gothic-transition"
                    >
                      <SwipeCard profile={discoveryFeed[1]} isPreview />
                    </div>
                  )}
                  <div
                    key={discoveryFeed[0].id}
                    className="relative w-full h-full z-10 animate-card-enter overflow-visible"
                  >
                    <SwipeCard
                      profile={discoveryFeed[0]}
                      onSwipe={(dir) => onSwipe(discoveryFeed[0], dir)}
                    />
                  </div>
                </div>

                {/* Botones de acción Naveta: Pass (#FF007F + #FFFFFF) y Like (#00E5FF + #0F0F13) */}
                <div className="flex items-center justify-center gap-6 py-2 overflow-visible">
                  <GothicButton
                    type="button"
                    variant="destructive"
                    size="lg"
                    glow="pink-strong"
                    onClick={() => onSwipe(discoveryFeed[0], 'pass')}
                  >
                    <X className="w-5 h-5 text-white" />
                    <span>Pass</span>
                  </GothicButton>

                  <GothicButton
                    type="button"
                    variant="primary"
                    size="lg"
                    glow="cyan-strong"
                    onClick={() => onSwipe(discoveryFeed[0], 'like')}
                  >
                    <Heart className="w-5 h-5 fill-current" />
                    <span>Like</span>
                  </GothicButton>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
