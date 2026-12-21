import React from 'react';
import {
  Globe,
  SlidersHorizontal,
  RotateCcw,
  X,
  Sparkles,
} from 'lucide-react';
import { DisciplineSelection } from '../types/models';
import { CategorySelector } from './CategorySelector';
import {
  GothicBadge,
  GothicButton,
  GothicDivider,
  GothicIconButton,
  GothicPanel,
} from './GothicPrimitives';

interface ExploreFilterSidebarProps {
  selectedDisciplines: DisciplineSelection[];
  onChangeDisciplines: (next: DisciplineSelection[]) => void;
  onClearFilters: () => void;
  onApplyProfileSeeking?: () => void;
  profileSeekingCount?: number;
  browseAllUsers?: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const ExploreFilterSidebar: React.FC<ExploreFilterSidebarProps> = ({
  selectedDisciplines,
  onChangeDisciplines,
  onClearFilters,
  onApplyProfileSeeking,
  profileSeekingCount = 0,
  browseAllUsers = false,
  mobileOpen,
  onCloseMobile,
}) => {
  const activeCount = selectedDisciplines.length;

  const sidebarContent = (
    <div className="flex flex-col gap-5">
      {/* Cabecera del panel lateral de filtros */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="w-4 h-4 text-[#00E5FF] shrink-0" />
          <h2 className="font-display text-lg font-bold text-white tracking-wide truncate">
            Filtros de Afinidad
          </h2>
          {activeCount > 0 && (
            <GothicBadge tone="cyan-solid" className="font-mono shrink-0">
              {activeCount}
            </GothicBadge>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeCount > 0 && (
            <GothicButton
              type="button"
              variant="tertiary"
              size="xs"
              onClick={onClearFilters}
              className="text-[#FF007F] hover:text-[#FF007F]"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Limpiar</span>
            </GothicButton>
          )}
          <GothicIconButton
            size="sm"
            onClick={onCloseMobile}
            className="lg:hidden"
            aria-label="Cerrar filtros"
          >
            <X className="w-4 h-4" />
          </GothicIconButton>
        </div>
      </div>

      <GothicDivider />

      {/* Aviso claro del modo de descubrimiento activo */}
      <GothicPanel
        fill={
          browseAllUsers
            ? 'rgba(255, 0, 127, 0.10)'
            : 'rgba(0, 229, 255, 0.08)'
        }
        stroke={browseAllUsers ? 'var(--accent-pink)' : 'var(--accent-cyan)'}
        cornerRadius={12}
        contentClassName="p-5 text-xs leading-relaxed flex items-start gap-2.5"
      >
        {browseAllUsers ? (
          <Globe className="w-4 h-4 text-[#FF007F] shrink-0 mt-0.5" />
        ) : (
          <Sparkles className="w-4 h-4 text-[#00E5FF] shrink-0 mt-0.5" />
        )}
        <div className="space-y-0.5 min-w-0">
          <p className="font-bold text-white">
            {browseAllUsers
              ? 'Modo activo: Ver a todo el mundo'
              : 'Modo activo: Compatibilidad bidireccional'}
          </p>
          <p className="text-[11px] text-[#8B8B99]">
            {browseAllUsers
              ? 'Mostrando todos los perfiles disponibles. Puedes refinar opcionalmente por categoría o disciplina.'
              : 'Solo aparecen perfiles que encajan con tu "Qué busco" y que también buscan lo que ofreces.'}
          </p>
        </div>
      </GothicPanel>

      {/* Acceso rápido a preferencias guardadas en "Qué busco" */}
      {profileSeekingCount > 0 && onApplyProfileSeeking && (
        <GothicButton
          type="button"
          variant="surface-cyan"
          size="sm"
          fullWidth
          onClick={onApplyProfileSeeking}
          contentClassName="justify-between"
        >
          <span className="flex items-center gap-1.5 truncate">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Usar mi &ldquo;Qué busco&rdquo;</span>
          </span>
          <span className="font-mono text-[11px] font-bold text-[#00E5FF] shrink-0">
            {profileSeekingCount}
          </span>
        </GothicButton>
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
          description={
            browseAllUsers
              ? 'Opcional: selecciona disciplinas concretas para filtrar dentro de todos los perfiles disponibles.'
              : 'Filtra dentro de Música, Deportes y Cultura y expresión con su nivel correspondiente.'
          }
        />
      </div>

      <GothicDivider />

      <p className="text-[11px] text-[#8B8B99] leading-relaxed">
        {browseAllUsers
          ? activeCount === 0
            ? 'Descubrimiento abierto: exploras todos los perfiles disponibles sin exigir intereses previos en tu perfil.'
            : 'Refinando en tiempo real los perfiles disponibles según las disciplinas y niveles seleccionados.'
          : activeCount === 0
            ? 'Compatibilidad bidireccional automática: solo aparecen perfiles que encajan con tu "Qué busco" y que también buscan lo que ofreces en "Mi perfil".'
            : 'Refinando en tiempo real tus resultados compatibles bidireccionalmente por disciplina y nivel.'}
      </p>
    </div>
  );

  return (
    <>
      {/* Sidebar fijo en escritorio (lg+) */}
      <aside className="hidden lg:block sticky top-[4.5rem] w-80 xl:w-[360px] shrink-0 self-start">
        <GothicPanel contentClassName="p-6 max-h-[calc(100vh-5.5rem)] overflow-y-auto">
          {sidebarContent}
        </GothicPanel>
      </aside>

      {/* Drawer / Modal lateral en pantallas móviles y tablets (< lg) */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 gothic-modal-backdrop flex justify-end p-2 sm:p-4">
          <GothicPanel
            stroke="var(--border-subtle)"
            className="w-full max-w-sm sm:max-w-md h-full"
            contentClassName="p-6 h-full overflow-y-auto flex flex-col justify-between gap-6"
          >
            {sidebarContent}
            <GothicButton
              type="button"
              variant="primary"
              size="md"
              fullWidth
              onClick={onCloseMobile}
              className="shrink-0"
            >
              Ver resultados
            </GothicButton>
          </GothicPanel>
        </div>
      )}
    </>
  );
};
