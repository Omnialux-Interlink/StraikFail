import React from 'react';
import {
  SlidersHorizontal,
  RotateCcw,
  X,
  Sparkles,
} from 'lucide-react';
import { DisciplineSelection } from '../types/models';
import { CategorySelector } from './CategorySelector';

interface ExploreFilterSidebarProps {
  selectedDisciplines: DisciplineSelection[];
  onChangeDisciplines: (next: DisciplineSelection[]) => void;
  onClearFilters: () => void;
  onApplyProfileSeeking?: () => void;
  profileSeekingCount?: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const ExploreFilterSidebar: React.FC<ExploreFilterSidebarProps> = ({
  selectedDisciplines,
  onChangeDisciplines,
  onClearFilters,
  onApplyProfileSeeking,
  profileSeekingCount = 0,
  mobileOpen,
  onCloseMobile,
}) => {
  const activeCount = selectedDisciplines.length;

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

      {/* Selector jerárquico de categorías y disciplinas (Música, Deportes y Cultura y expresión) */}
      <div className="space-y-2">
        <CategorySelector
          ownDisciplines={[]}
          seekingDisciplines={selectedDisciplines}
          onChangeSeekingDisciplines={onChangeDisciplines}
          lockedMode="seeking"
          compact
          heading="Categorías y disciplinas"
          description="Filtra dentro de Música, Deportes y Cultura y expresión con su nivel correspondiente."
          className="border-[#2A2A35]"
        />
      </div>

      <p className="text-[11px] text-[#8B8B99] leading-relaxed pt-2 border-t border-[#2A2A35]">
        {activeCount === 0
          ? 'Compatibilidad bidireccional automática: solo aparecen perfiles que encajan con tu "Qué busco" y que también buscan lo que ofreces en "Mi perfil".'
          : 'Refinando en tiempo real tus resultados compatibles bidireccionalmente por disciplina y nivel.'}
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
