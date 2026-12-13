import React, { useState } from 'react';
import {
  SlidersHorizontal,
  RotateCcw,
  Music,
  Disc3,
  X,
  Gauge,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  DISCIPLINE_LEVELS_SEARCH,
  DisciplineLevelSearch,
  DisciplineSelection,
  INSTRUMENT_TYPES,
  GENRE_TYPES,
  InstrumentType,
  GenreType,
} from '../types/models';
import { CategorySelector } from './CategorySelector';

interface ExploreFilterSidebarProps {
  selectedDisciplines: DisciplineSelection[];
  selectedLevel: DisciplineLevelSearch | null;
  selectedInstruments: InstrumentType[];
  selectedGenres: GenreType[];
  onChangeDisciplines: (next: DisciplineSelection[]) => void;
  onChangeLevel: (level: DisciplineLevelSearch | null) => void;
  onToggleInstrument: (instrument: InstrumentType) => void;
  onToggleGenre: (genre: GenreType) => void;
  onClearFilters: () => void;
  onApplyProfileSeeking?: () => void;
  profileSeekingCount?: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const ExploreFilterSidebar: React.FC<ExploreFilterSidebarProps> = ({
  selectedDisciplines,
  selectedLevel,
  selectedInstruments,
  selectedGenres,
  onChangeDisciplines,
  onChangeLevel,
  onToggleInstrument,
  onToggleGenre,
  onClearFilters,
  onApplyProfileSeeking,
  profileSeekingCount = 0,
  mobileOpen,
  onCloseMobile,
}) => {
  const [showLegacyMusicFilters, setShowLegacyMusicFilters] =
    useState<boolean>(false);

  const hasSpecificLevel = Boolean(
    selectedLevel && selectedLevel !== 'Cualquiera'
  );
  const legacyMusicCount = selectedInstruments.length + selectedGenres.length;
  const activeCount =
    selectedDisciplines.length +
    (hasSpecificLevel ? 1 : 0) +
    legacyMusicCount;

  const sidebarContent = (
    <div className="flex flex-col gap-5">
      {/* Cabecera del panel lateral de filtros */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#2A2A35]">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[#00E5FF] shrink-0" />
          <h2 className="text-sm font-bold text-white tracking-tight">
            Filtros de Afinidad
          </h2>
          {activeCount > 0 && (
            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#00E5FF] text-[#0F0F13]">
              {activeCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {activeCount > 0 && (
            <button
              type="button"
              onClick={onClearFilters}
              className="text-[11px] font-semibold text-[#FF007F] hover:opacity-80 flex items-center gap-1 transition-opacity cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Limpiar</span>
            </button>
          )}
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden w-8 h-8 rounded-full bg-[#0F0F13] border border-[#2A2A35] text-[#8B8B99] hover:text-white flex items-center justify-center cursor-pointer"
            aria-label="Cerrar filtros"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Acceso rápido a preferencias guardadas en "Qué busco" */}
      {profileSeekingCount > 0 && onApplyProfileSeeking && (
        <button
          type="button"
          onClick={onApplyProfileSeeking}
          className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-[#0F0F13] border border-[#00E5FF]/45 hover:border-[#00E5FF] hover:bg-[#00E5FF]/10 text-[#00E5FF] text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-1.5 truncate">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Usar mi &ldquo;Qué busco&rdquo;</span>
          </span>
          <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-[#00E5FF]/15 text-[#00E5FF] shrink-0">
            {profileSeekingCount}
          </span>
        </button>
      )}

      {/* Selector jerárquico de categorías y disciplinas */}
      <div className="space-y-2">
        <CategorySelector
          ownDisciplines={[]}
          seekingDisciplines={selectedDisciplines}
          onChangeSeekingDisciplines={onChangeDisciplines}
          lockedMode="seeking"
          compact
          heading="Categorías y disciplinas"
          description="Explora ramas, elige comodines de rama o fija un nivel por disciplina."
          className="border-[#2A2A35]"
        />
      </div>

      {/* Filtro rápido por nivel general */}
      <div className="space-y-2.5 pt-2 border-t border-[#2A2A35]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8B8B99]">
            <Gauge className="w-3.5 h-3.5 text-[#00E5FF]" />
            <span>Nivel general</span>
          </div>
          {hasSpecificLevel && (
            <span className="font-mono text-[11px] text-[#00E5FF]">
              {selectedLevel}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {DISCIPLINE_LEVELS_SEARCH.map((levelOption) => {
            const isActive =
              levelOption === 'Cualquiera'
                ? !hasSpecificLevel
                : selectedLevel === levelOption;
            return (
              <button
                key={levelOption}
                type="button"
                onClick={() =>
                  onChangeLevel(
                    levelOption === 'Cualquiera' ? null : levelOption
                  )
                }
                className={`min-h-[34px] px-3 py-1.5 rounded-full font-mono text-[11px] font-semibold border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF] font-bold shadow-[0_0_12px_rgba(0,229,255,0.35)]'
                    : 'bg-[#0F0F13] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                }`}
              >
                {levelOption}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filtros musicales adicionales (Géneros e Instrumentos legacy) */}
      <div className="space-y-3 pt-2 border-t border-[#2A2A35]">
        <button
          type="button"
          onClick={() => setShowLegacyMusicFilters((prev) => !prev)}
          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8B8B99] group-hover:text-white transition-colors">
            <Disc3 className="w-3.5 h-3.5 text-[#00E5FF]" />
            <span>Géneros e instrumentos musicales</span>
          </div>
          <div className="flex items-center gap-1.5">
            {legacyMusicCount > 0 && (
              <span className="font-mono text-[11px] text-[#00E5FF]">
                {legacyMusicCount} act.
              </span>
            )}
            {showLegacyMusicFilters ? (
              <ChevronUp className="w-4 h-4 text-[#8B8B99]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#8B8B99]" />
            )}
          </div>
        </button>

        {(showLegacyMusicFilters || legacyMusicCount > 0) && (
          <div className="space-y-4 pt-1">
            {/* Filtro por Géneros Musicales */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8B8B99]">
                  <Disc3 className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>Géneros musicales</span>
                </div>
                {selectedGenres.length > 0 && (
                  <span className="font-mono text-[11px] text-[#00E5FF]">
                    {selectedGenres.length} act.
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {GENRE_TYPES.map((genre) => {
                  const isActive = selectedGenres.includes(genre);
                  return (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => onToggleGenre(genre)}
                      className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF] font-bold shadow-[0_0_12px_rgba(0,229,255,0.35)]'
                          : 'bg-[#0F0F13] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                      }`}
                    >
                      {genre}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Filtro rápido por Instrumentos clásicos */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8B8B99]">
                  <Music className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>Instrumentos clásicos</span>
                </div>
                {selectedInstruments.length > 0 && (
                  <span className="font-mono text-[11px] text-[#00E5FF]">
                    {selectedInstruments.length} act.
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {INSTRUMENT_TYPES.map((instrument) => {
                  const isActive = selectedInstruments.includes(instrument);
                  return (
                    <button
                      key={instrument}
                      type="button"
                      onClick={() => onToggleInstrument(instrument)}
                      className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF] font-bold shadow-[0_0_12px_rgba(0,229,255,0.35)]'
                          : 'bg-[#0F0F13] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                      }`}
                    >
                      {instrument}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      <p className="text-[11px] text-[#8B8B99] leading-relaxed pt-1 border-t border-[#2A2A35]">
        {activeCount === 0
          ? 'Mostrando perfiles de todas las disciplinas dentro del radio seleccionado, priorizando tus preferencias de "Qué busco".'
          : 'Filtrando perfiles en tiempo real por disciplina, nivel y afinidad.'}
      </p>
    </div>
  );

  return (
    <>
      {/* Sidebar fijo en escritorio (lg+) */}
      <aside className="hidden lg:block w-80 xl:w-[360px] shrink-0 bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-5 self-start max-h-[calc(100vh-5.5rem)] overflow-y-auto">
        {sidebarContent}
      </aside>

      {/* Drawer / Modal lateral en pantallas móviles y tablets (< lg) */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-sm sm:max-w-md bg-[#1A1A24] border-l border-[#2A2A35] h-full p-5 overflow-y-auto flex flex-col justify-between">
            {sidebarContent}
            <button
              type="button"
              onClick={onCloseMobile}
              className="mt-6 min-h-[44px] w-full rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-xs cursor-pointer shadow-[0_0_16px_rgba(0,229,255,0.35)] shrink-0"
            >
              Ver resultados
            </button>
          </div>
        </div>
      )}
    </>
  );
};
