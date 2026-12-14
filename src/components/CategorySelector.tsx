import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Compass,
  Layers,
  Search,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  CATEGORIES_TREE,
  CategoryNode,
  FlattenedCategoryItem,
  countSelectionsInBranch,
  findCategoryPathNodes,
  formatAnyBranchLabel,
  getAllowedLevelsForDiscipline,
  getCategoryChildrenAtPath,
  makeAnyBranchId,
  searchCategories,
} from '../data/categoriesCatalog';
import {
  CategorySelectorMode,
  DisciplineSelection,
} from '../types/models';

export interface CategorySelectorProps {
  ownDisciplines: DisciplineSelection[];
  seekingDisciplines: DisciplineSelection[];
  onChangeOwnDisciplines?: (next: DisciplineSelection[]) => void;
  onChangeSeekingDisciplines?: (next: DisciplineSelection[]) => void;
  initialMode?: CategorySelectorMode;
  activeMode?: CategorySelectorMode;
  onModeChange?: (mode: CategorySelectorMode) => void;
  lockedMode?: CategorySelectorMode;
  maxSelectionsPerMode?: number;
  compact?: boolean;
  className?: string;
  heading?: string;
  description?: string;
}

interface SelectableCardDescriptor {
  id: string;
  label: string;
  icon: string;
  noLevel: boolean;
  isAnyBranch: boolean;
  branchPath: string[];
  subtitle?: string;
}

export const CategorySelector: React.FC<CategorySelectorProps> = ({
  ownDisciplines,
  seekingDisciplines,
  onChangeOwnDisciplines,
  onChangeSeekingDisciplines,
  initialMode = 'profile',
  activeMode,
  onModeChange,
  lockedMode,
  maxSelectionsPerMode,
  compact = false,
  className = '',
  heading,
  description,
}) => {
  const [internalMode, setInternalMode] =
    useState<CategorySelectorMode>(initialMode);
  const [pathIds, setPathIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);

  const currentMode: CategorySelectorMode =
    lockedMode ?? activeMode ?? internalMode;

  const activeSelections =
    currentMode === 'seeking' ? seekingDisciplines : ownDisciplines;

  const updateActiveSelections = (next: DisciplineSelection[]): void => {
    setLimitNotice(null);
    if (currentMode === 'seeking') {
      onChangeSeekingDisciplines?.(next);
    } else {
      onChangeOwnDisciplines?.(next);
    }
  };

  const handleModeSwitch = (nextMode: CategorySelectorMode): void => {
    if (lockedMode || nextMode === currentMode) return;
    setInternalMode(nextMode);
    onModeChange?.(nextMode);
    setExpandedItemId(null);
    setLimitNotice(null);
  };

  const selectedMap = useMemo(() => {
    const map = new Map<string, DisciplineSelection>();
    for (const item of activeSelections) {
      map.set(item.id, item);
    }
    return map;
  }, [activeSelections]);

  const selectedIdSet = useMemo(
    () => new Set(activeSelections.map((item) => item.id)),
    [activeSelections]
  );

  const pathNodes = useMemo(() => findCategoryPathNodes(pathIds), [pathIds]);
  const currentBranch: CategoryNode | null =
    pathNodes.length > 0 ? pathNodes[pathNodes.length - 1] : null;

  const currentChildren = useMemo(
    () => getCategoryChildrenAtPath(pathIds),
    [pathIds]
  );

  const currentBranchLabels = useMemo(
    () => pathNodes.map((node) => node.label),
    [pathNodes]
  );

  const trimmedQuery = searchQuery.trim();
  const isSearching = trimmedQuery.length > 0;

  const searchResults = useMemo<FlattenedCategoryItem[]>(
    () => (isSearching ? searchCategories(trimmedQuery, 48) : []),
    [isSearching, trimmedQuery]
  );

  const upsertSelection = (
    descriptor: SelectableCardDescriptor,
    level: string | null
  ): void => {
    const existingIndex = activeSelections.findIndex(
      (item) => item.id === descriptor.id
    );

    if (
      existingIndex === -1 &&
      typeof maxSelectionsPerMode === 'number' &&
      activeSelections.length >= maxSelectionsPerMode
    ) {
      setLimitNotice(
        `Puedes seleccionar un máximo de ${maxSelectionsPerMode} disciplinas en este modo.`
      );
      return;
    }

    const nextEntry: DisciplineSelection = {
      id: descriptor.id,
      label: descriptor.label,
      icon: descriptor.icon,
      level: descriptor.noLevel ? null : level,
      ...(descriptor.branchPath.length > 0
        ? { branchPath: descriptor.branchPath }
        : {}),
    };

    if (existingIndex >= 0) {
      const nextList = [...activeSelections];
      nextList[existingIndex] = nextEntry;
      updateActiveSelections(nextList);
    } else {
      updateActiveSelections([...activeSelections, nextEntry]);
    }
  };

  const removeSelection = (id: string): void => {
    updateActiveSelections(activeSelections.filter((item) => item.id !== id));
    if (expandedItemId === id) {
      setExpandedItemId(null);
    }
  };

  const clearAllSelections = (): void => {
    updateActiveSelections([]);
    setExpandedItemId(null);
  };

  const cycleSelectionLevel = (selection: DisciplineSelection): void => {
    if (selection.level === null) return;
    const itemAllowedLevels = getAllowedLevelsForDiscipline(
      selection.id,
      currentMode
    );
    if (itemAllowedLevels.length === 0) return;

    const currentIndex = itemAllowedLevels.indexOf(selection.level);
    const nextLevel =
      currentIndex >= 0
        ? itemAllowedLevels[(currentIndex + 1) % itemAllowedLevels.length]
        : itemAllowedLevels[0];

    const nextList = activeSelections.map((item) =>
      item.id === selection.id ? { ...item, level: nextLevel } : item
    );
    updateActiveSelections(nextList);
  };

  const handleSelectableCardClick = (
    descriptor: SelectableCardDescriptor
  ): void => {
    setLimitNotice(null);
    if (descriptor.noLevel) {
      if (selectedMap.has(descriptor.id)) {
        removeSelection(descriptor.id);
      } else {
        upsertSelection(descriptor, null);
      }
      setExpandedItemId(null);
      return;
    }

    setExpandedItemId((prev) =>
      prev === descriptor.id ? null : descriptor.id
    );
  };

  const handleSelectLevel = (
    descriptor: SelectableCardDescriptor,
    level: string
  ): void => {
    upsertSelection(descriptor, level);
    setExpandedItemId(null);
  };

  const handleEnterBranch = (branchId: string): void => {
    setPathIds((prev) => [...prev, branchId]);
    setExpandedItemId(null);
    setLimitNotice(null);
  };

  const handleStepBack = (): void => {
    setPathIds((prev) => prev.slice(0, -1));
    setExpandedItemId(null);
    setLimitNotice(null);
  };

  const handleBreadcrumbClick = (depth: number): void => {
    setPathIds((prev) => prev.slice(0, depth));
    setExpandedItemId(null);
    setLimitNotice(null);
  };

  const renderSelectableCard = (
    descriptor: SelectableCardDescriptor,
    options?: { forceFullWidth?: boolean }
  ): React.ReactNode => {
    const selected = selectedMap.get(descriptor.id);
    const itemAllowedLevels = descriptor.noLevel
      ? []
      : getAllowedLevelsForDiscipline(descriptor.id, currentMode);
    const effectiveNoLevel = descriptor.noLevel || itemAllowedLevels.length === 0;
    const isExpanded = !effectiveNoLevel && expandedItemId === descriptor.id;
    const spanFull = Boolean(options?.forceFullWidth || isExpanded);

    return (
      <div
        key={descriptor.id}
        className={`rounded-xl border transition-all duration-200 ${
          spanFull ? 'col-span-full' : ''
        } ${
          isExpanded
            ? 'border-[#00E5FF] bg-[#1A1A24] shadow-[0_0_24px_rgba(0,229,255,0.14)]'
            : selected
              ? 'border-[#00E5FF]/70 bg-[#1A1A24] shadow-[0_0_16px_rgba(0,229,255,0.08)]'
              : descriptor.isAnyBranch
                ? 'border-[#00E5FF]/35 bg-[#151824] hover:border-[#00E5FF]/70 hover:bg-[#1A1A24]'
                : 'border-[#2A2A35] bg-[#1A1A24] hover:border-[#00E5FF]/50 hover:bg-[#20202C]'
        }`}
      >
        <button
          type="button"
          onClick={() => handleSelectableCardClick(descriptor)}
          aria-expanded={!descriptor.noLevel ? isExpanded : undefined}
          className={`flex w-full items-center justify-between gap-3 text-left transition-colors ${
            compact ? 'px-3 py-2.5' : 'px-3.5 py-3'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`flex shrink-0 items-center justify-center rounded-lg border text-base ${
                descriptor.isAnyBranch
                  ? 'h-9 w-9 border-[#00E5FF]/40 bg-[#00E5FF]/10'
                  : selected
                    ? 'h-9 w-9 border-[#00E5FF]/40 bg-[#00E5FF]/10'
                    : 'h-9 w-9 border-[#2A2A35] bg-[#0F0F13]'
              }`}
              aria-hidden="true"
            >
              {descriptor.icon}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {descriptor.isAnyBranch && (
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" />
                )}
                <span className="truncate text-sm font-semibold text-white">
                  {descriptor.label}
                </span>
              </div>
              {descriptor.subtitle && (
                <p className="mt-0.5 truncate font-mono text-[11px] text-[#8B8B99]">
                  {descriptor.subtitle}
                </p>
              )}
              {descriptor.noLevel && !descriptor.subtitle && (
                <p className="mt-0.5 font-mono text-[11px] text-[#8B8B99]">
                  Sin nivel · selección directa
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {selected ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#00E5FF]/50 bg-[#00E5FF]/15 px-2 py-0.5 font-mono text-[11px] font-medium text-[#00E5FF]">
                <Check className="h-3 w-3" />
                {selected.level ?? 'Activo'}
              </span>
            ) : descriptor.noLevel ? (
              <span className="rounded-md border border-[#2A2A35] bg-[#0F0F13] px-2 py-0.5 font-mono text-[11px] text-[#8B8B99]">
                Añadir
              </span>
            ) : (
              <span className="rounded-md border border-[#2A2A35] bg-[#0F0F13] px-2 py-0.5 font-mono text-[11px] text-[#8B8B99]">
                Nivel
              </span>
            )}
          </div>
        </button>

        {isExpanded && (
          <div className="border-t border-[#2A2A35] bg-[#0F0F13]/85 px-3.5 py-3">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#8B8B99]">
                {currentMode === 'seeking'
                  ? 'Nivel que buscas en esta disciplina'
                  : 'Tu nivel en esta disciplina'}
              </span>
              <button
                type="button"
                onClick={() => setExpandedItemId(null)}
                aria-label="Cerrar selector de nivel"
                className="rounded-md p-1 text-[#8B8B99] transition-colors hover:bg-[#1A1A24] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {itemAllowedLevels.map((levelOption) => {
                const isActiveLevel = selected?.level === levelOption;
                return (
                  <button
                    key={levelOption}
                    type="button"
                    onClick={() => handleSelectLevel(descriptor, levelOption)}
                    className={`min-h-[40px] flex-1 basis-[110px] rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition-all ${
                      isActiveLevel
                        ? 'border-[#00E5FF] bg-[#00E5FF] text-[#0F0F13] shadow-[0_0_16px_rgba(0,229,255,0.28)]'
                        : 'border-[#2A2A35] bg-[#1A1A24] text-[#E5E5F0] hover:border-[#00E5FF]/60 hover:text-[#00E5FF]'
                    }`}
                  >
                    {levelOption}
                  </button>
                );
              })}

              {selected && (
                <button
                  type="button"
                  onClick={() => removeSelection(descriptor.id)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#FF007F]/50 bg-[#FF007F]/12 px-3 py-2 font-mono text-xs font-semibold text-[#FF007F] transition-colors hover:border-[#FF007F] hover:bg-[#FF007F]/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Quitar
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const gridClassName = compact
    ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'
    : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5';

  return (
    <section
      className={`rounded-2xl border border-[#2A2A35] bg-[#0F0F13] text-white ${
        compact ? 'p-3.5' : 'p-4 sm:p-5'
      } ${className}`}
    >
      {(heading || description) && (
        <div className="mb-4">
          {heading && (
            <h3 className="text-base font-bold tracking-tight text-white sm:text-lg">
              {heading}
            </h3>
          )}
          {description && (
            <p className="mt-1 text-xs text-[#8B8B99] sm:text-sm">
              {description}
            </p>
          )}
        </div>
      )}

      {/* Conmutador de modo dual: Mi perfil vs Qué busco */}
      {!lockedMode && (
        <div className="mb-4">
          <div
            role="tablist"
            aria-label="Modo de selección de disciplinas"
            className="grid grid-cols-2 gap-2 rounded-xl border border-[#2A2A35] bg-[#1A1A24] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={currentMode === 'profile'}
              onClick={() => handleModeSwitch('profile')}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                currentMode === 'profile'
                  ? 'bg-[#00E5FF] text-[#0F0F13] shadow-[0_0_20px_rgba(0,229,255,0.22)]'
                  : 'text-[#B8B8C7] hover:bg-[#0F0F13]/60 hover:text-white'
              }`}
            >
              <User className="h-4 w-4 shrink-0" />
              <span>Mi perfil</span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                  currentMode === 'profile'
                    ? 'bg-[#0F0F13]/15 text-[#0F0F13]'
                    : 'bg-[#0F0F13] text-[#00E5FF]'
                }`}
              >
                {ownDisciplines.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={currentMode === 'seeking'}
              onClick={() => handleModeSwitch('seeking')}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                currentMode === 'seeking'
                  ? 'bg-[#00E5FF] text-[#0F0F13] shadow-[0_0_20px_rgba(0,229,255,0.22)]'
                  : 'text-[#B8B8C7] hover:bg-[#0F0F13]/60 hover:text-white'
              }`}
            >
              <Compass className="h-4 w-4 shrink-0" />
              <span>Qué busco</span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                  currentMode === 'seeking'
                    ? 'bg-[#0F0F13]/15 text-[#0F0F13]'
                    : 'bg-[#0F0F13] text-[#00E5FF]'
                }`}
              >
                {seekingDisciplines.length}
              </span>
            </button>
          </div>

          <p className="mt-2 font-mono text-[11px] text-[#8B8B99]">
            {currentMode === 'seeking'
              ? 'Modo búsqueda: elige qué disciplinas y niveles quieres encontrar (incluye "Cualquiera").'
              : 'Modo perfil: añade las disciplinas que practicas e indica tu nivel actual.'}
          </p>
        </div>
      )}

      {/* Barra superior de seleccionadas */}
      <div className="mb-4 rounded-xl border border-[#2A2A35] bg-[#1A1A24]/90 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#00E5FF]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-[#E5E5F0]">
              {currentMode === 'seeking'
                ? 'Buscando'
                : 'Mis disciplinas'}
            </span>
            <span className="rounded-md border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-2 py-0.5 font-mono text-xs font-bold text-[#00E5FF]">
              {activeSelections.length}
            </span>
          </div>

          {activeSelections.length > 0 && (
            <button
              type="button"
              onClick={clearAllSelections}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF007F]/45 bg-[#FF007F]/12 px-2.5 py-1 font-mono text-xs font-semibold text-[#FF007F] transition-colors hover:border-[#FF007F] hover:bg-[#FF007F]/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Borrar todo
            </button>
          )}
        </div>

        {activeSelections.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {activeSelections.map((selection) => {
              const pathTooltip =
                selection.branchPath && selection.branchPath.length > 0
                  ? selection.branchPath.join(' › ')
                  : undefined;

              return (
                <div
                  key={selection.id}
                  title={pathTooltip}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#00E5FF]/40 bg-[#0F0F13] py-1 pl-2.5 pr-1.5 text-xs text-white"
                >
                  <span aria-hidden="true" className="shrink-0">
                    {selection.icon}
                  </span>
                  <span className="truncate font-medium">
                    {selection.label}
                  </span>

                  {selection.level !== null && (
                    <button
                      type="button"
                      onClick={() => cycleSelectionLevel(selection)}
                      title="Pulsa para rotar el nivel"
                      aria-label={`Cambiar nivel de ${selection.label}. Actual: ${selection.level}`}
                      className="shrink-0 rounded-md border border-[#00E5FF]/40 bg-[#00E5FF]/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#00E5FF] transition-colors hover:border-[#00E5FF] hover:bg-[#00E5FF]/25"
                    >
                      {selection.level}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => removeSelection(selection.id)}
                    aria-label={`Quitar ${selection.label}`}
                    className="ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[#8B8B99] transition-colors hover:bg-[#FF007F]/20 hover:text-[#FF007F]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-2.5 text-xs text-[#8B8B99]">
            {currentMode === 'seeking'
              ? 'Todavía no has seleccionado ninguna disciplina para buscar. Explora las categorías o usa el buscador.'
              : 'Todavía no has añadido disciplinas a tu perfil. Pulsa en cualquier rama o busca directamente.'}
          </p>
        )}

        {activeSelections.some((item) => item.level !== null) && (
          <p className="mt-2 font-mono text-[10px] text-[#8B8B99]">
            Tip: pulsa sobre la etiqueta de nivel en cualquier ficha para rotarlo al instante.
          </p>
        )}

        {limitNotice && (
          <p className="mt-2 rounded-lg border border-[#FF007F]/40 bg-[#FF007F]/10 px-2.5 py-1.5 font-mono text-xs text-[#FF007F]">
            {limitNotice}
          </p>
        )}
      </div>

      {/* Buscador directo */}
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B8B99]" />
        <input
          type="text"
          value={searchQuery}
          onChange={(event) => {
            setSearchQuery(event.target.value);
            setExpandedItemId(null);
          }}
          placeholder="Buscar disciplina o rama (ej. guitarra, jazz, pádel, fotografía, inglés, rol...)"
          aria-label="Buscar disciplinas"
          className="w-full rounded-xl border border-[#2A2A35] bg-[#1A1A24] py-2.5 pl-10 pr-10 text-sm text-white placeholder-[#8B8B99] outline-none transition-colors focus:border-[#00E5FF]"
        />
        {isSearching && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setExpandedItemId(null);
            }}
            aria-label="Limpiar búsqueda"
            className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#8B8B99] transition-colors hover:bg-[#0F0F13] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Contenido: resultados de búsqueda o navegación jerárquica */}
      {isSearching ? (
        <div>
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-[#8B8B99]">
              Resultados para &ldquo;{trimmedQuery}&rdquo;
            </span>
            <span className="rounded-md border border-[#2A2A35] bg-[#1A1A24] px-2 py-0.5 font-mono text-[11px] text-[#00E5FF]">
              {searchResults.length}
            </span>
          </div>

          {searchResults.length > 0 ? (
            <div className={gridClassName}>
              {searchResults.map((item) =>
                renderSelectableCard({
                  id: item.id,
                  label: item.label,
                  icon: item.icon,
                  noLevel: item.noLevel,
                  isAnyBranch: item.isAnyBranch,
                  branchPath: item.branchPath,
                  subtitle:
                    item.branchPath.length > 0
                      ? item.branchPath.join(' › ')
                      : undefined,
                })
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#2A2A35] bg-[#1A1A24]/50 px-4 py-8 text-center">
              <p className="text-sm font-medium text-white">
                No hemos encontrado disciplinas para &ldquo;{trimmedQuery}&rdquo;
              </p>
              <p className="mt-1 text-xs text-[#8B8B99]">
                Prueba con un término más general o navega por las ramas principales.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-3 rounded-lg border border-[#00E5FF]/50 bg-[#00E5FF]/10 px-3 py-1.5 font-mono text-xs font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/20"
              >
                Ver todas las categorías
              </button>
            </div>
          )}
        </div>
      ) : (
        <div>
          {/* Cabecera de navegación: Volver + migas de pan */}
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#2A2A35] bg-[#1A1A24]/70 px-3 py-2">
            {pathIds.length > 0 && (
              <button
                type="button"
                onClick={handleStepBack}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A35] bg-[#0F0F13] px-2.5 py-1 text-xs font-semibold text-[#E5E5F0] transition-colors hover:border-[#00E5FF]/60 hover:text-[#00E5FF]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Volver
              </button>
            )}

            <nav
              aria-label="Ruta de categorías"
              className="flex min-w-0 flex-wrap items-center gap-1 text-xs"
            >
              <button
                type="button"
                onClick={() => handleBreadcrumbClick(0)}
                className={`rounded-md px-1.5 py-0.5 font-mono transition-colors ${
                  pathNodes.length === 0
                    ? 'font-semibold text-[#00E5FF]'
                    : 'text-[#8B8B99] hover:text-white'
                }`}
              >
                Categorías
              </button>

              {pathNodes.map((node, index) => {
                const isLast = index === pathNodes.length - 1;
                return (
                  <React.Fragment key={node.id}>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8B8B99]" />
                    <button
                      type="button"
                      onClick={() => handleBreadcrumbClick(index + 1)}
                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono transition-colors ${
                        isLast
                          ? 'font-semibold text-[#00E5FF]'
                          : 'text-[#8B8B99] hover:text-white'
                      }`}
                    >
                      <span aria-hidden="true">{node.icon}</span>
                      <span>{node.label}</span>
                    </button>
                  </React.Fragment>
                );
              })}
            </nav>
          </div>

          {/* Grid responsive de ramas y hojas */}
          <div className={gridClassName}>
            {/* Tarjeta superior destacada para seleccionar toda la rama actual (salvo si ya existe una opción explícita como "Todos") */}
            {currentBranch &&
              !currentBranch.disableAnyBranch &&
              currentBranch.children &&
              currentBranch.children.length > 0 &&
              renderSelectableCard(
                {
                  id: makeAnyBranchId(currentBranch.id),
                  label: formatAnyBranchLabel(currentBranch.label),
                  icon: currentBranch.icon,
                  noLevel: Boolean(currentBranch.noLevel),
                  isAnyBranch: true,
                  branchPath: currentBranchLabels,
                  subtitle: `Incluye toda la rama ${currentBranch.label}`,
                },
                { forceFullWidth: true }
              )}

            {(pathIds.length === 0 ? CATEGORIES_TREE : currentChildren).map(
              (node) => {
                const hasChildren = Boolean(
                  node.children && node.children.length > 0
                );

                if (hasChildren && node.children) {
                  const selectedInBranch = countSelectionsInBranch(
                    node.id,
                    selectedIdSet
                  );

                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => handleEnterBranch(node.id)}
                      className={`group flex w-full items-center justify-between gap-3 rounded-xl border text-left transition-all duration-200 ${
                        compact ? 'px-3 py-2.5' : 'px-3.5 py-3'
                      } ${
                        selectedInBranch > 0
                          ? 'border-[#00E5FF]/55 bg-[#1A1A24] shadow-[0_0_16px_rgba(0,229,255,0.08)]'
                          : 'border-[#2A2A35] bg-[#1A1A24] hover:border-[#00E5FF]/50 hover:bg-[#20202C]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-base ${
                            selectedInBranch > 0
                              ? 'border-[#00E5FF]/40 bg-[#00E5FF]/10'
                              : 'border-[#2A2A35] bg-[#0F0F13]'
                          }`}
                        >
                          {node.icon}
                        </span>
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-white">
                            {node.label}
                          </span>
                          <span className="mt-0.5 block font-mono text-[11px] text-[#8B8B99]">
                            {node.children.length}{' '}
                            {node.children.length === 1
                              ? 'opción'
                              : 'opciones'}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {selectedInBranch > 0 && (
                          <span className="rounded-md border border-[#00E5FF]/50 bg-[#00E5FF]/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#00E5FF]">
                            {selectedInBranch}
                          </span>
                        )}
                        <ChevronRight className="h-4 w-4 text-[#8B8B99] transition-transform group-hover:translate-x-0.5 group-hover:text-[#00E5FF]" />
                      </div>
                    </button>
                  );
                }

                return renderSelectableCard({
                  id: node.id,
                  label: node.label,
                  icon: node.icon,
                  noLevel: Boolean(node.noLevel),
                  isAnyBranch: false,
                  branchPath: currentBranchLabels,
                });
              }
            )}
          </div>
        </div>
      )}
    </section>
  );
};

export default CategorySelector;
