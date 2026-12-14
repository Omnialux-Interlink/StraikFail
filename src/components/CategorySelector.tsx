import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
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
import { GothicFrame } from './GothicFrame';
import {
  GothicBadge,
  GothicButton,
  GothicCheckbox,
  GothicDivider,
  GothicIconButton,
  GothicPanel,
  GothicRadio,
  GothicSegmentedControl,
} from './GothicPrimitives';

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

    const cardFill = descriptor.isAnyBranch
      ? 'var(--bg-wildcard)'
      : 'var(--bg-surface)';
    const cardStroke = isExpanded
      ? 'var(--accent-cyan)'
      : selected
        ? 'var(--accent-cyan)'
        : descriptor.isAnyBranch
          ? 'rgba(0, 229, 255, 0.45)'
          : 'var(--border-subtle)';

    return (
      <GothicPanel
        key={descriptor.id}
        fill={cardFill}
        stroke={cardStroke}
        glow={isExpanded ? 'cyan-soft' : 'none'}
        cornerRadius={10}
        className={`gothic-transition ${spanFull ? 'col-span-full' : ''}`}
        contentClassName="p-0"
      >
        <button
          type="button"
          onClick={() => handleSelectableCardClick(descriptor)}
          aria-expanded={!descriptor.noLevel ? isExpanded : undefined}
          className={`flex w-full items-center justify-between gap-3 text-left gothic-transition transition-colors cursor-pointer ${
            compact ? 'px-[18px] py-3.5' : 'px-5 py-3.5'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {descriptor.icon && (
              <GothicFrame
                as="span"
                variant="adQuadratum"
                fill={
                  selected || descriptor.isAnyBranch
                    ? 'rgba(0, 229, 255, 0.10)'
                    : 'var(--bg-primary)'
                }
                stroke={
                  selected || descriptor.isAnyBranch
                    ? 'var(--accent-cyan)'
                    : 'var(--border-subtle)'
                }
                strokeWidth={1.1}
                className="h-9 w-9 shrink-0"
                contentClassName="w-full h-full flex items-center justify-center p-[18%] text-sm leading-none"
                aria-hidden="true"
              >
                {descriptor.icon}
              </GothicFrame>
            )}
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

          <div className="flex shrink-0 items-center gap-2">
            {descriptor.noLevel ? (
              <>
                <span className="font-mono text-[11px] font-semibold text-[#00E5FF]">
                  {selected ? 'Activo' : 'Añadir'}
                </span>
                <GothicCheckbox
                  decorative
                  checked={Boolean(selected)}
                  size={20}
                />
              </>
            ) : selected ? (
              <GothicBadge tone="cyan" className="font-mono">
                {selected.level ?? 'Activo'}
              </GothicBadge>
            ) : (
              <span className="font-mono text-[11px] text-[#8B8B99]">
                Nivel
              </span>
            )}
          </div>
        </button>

        {isExpanded && (
          <div className="px-5 pb-5 pt-1 space-y-3">
            <GothicDivider />
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#8B8B99] min-w-0">
                {currentMode === 'seeking'
                  ? 'Nivel que buscas en esta disciplina'
                  : 'Tu nivel en esta disciplina'}
              </span>
              <GothicIconButton
                size="sm"
                onClick={() => setExpandedItemId(null)}
                aria-label="Cerrar selector de nivel"
              >
                <X className="h-3.5 w-3.5" />
              </GothicIconButton>
            </div>

            <div className="flex flex-wrap gap-2">
              {itemAllowedLevels.map((levelOption) => {
                const isActiveLevel = selected?.level === levelOption;
                return (
                  <GothicFrame
                    key={levelOption}
                    as="button"
                    type="button"
                    variant="naveta"
                    tip={10}
                    sagita={1.75}
                    fill={
                      isActiveLevel
                        ? 'rgba(0, 229, 255, 0.12)'
                        : 'var(--bg-primary)'
                    }
                    stroke={
                      isActiveLevel
                        ? 'var(--accent-cyan)'
                        : 'var(--border-subtle)'
                    }
                    strokeWidth={1.25}
                    glow={isActiveLevel ? 'cyan-soft' : 'none'}
                    onClick={() => handleSelectLevel(descriptor, levelOption)}
                    className="gothic-interactive gothic-btn-secondary gothic-transition min-h-[40px] flex-1 basis-[130px] cursor-pointer"
                    contentClassName="flex items-center justify-center gap-2 px-[22px] py-2 font-mono text-xs font-semibold text-white whitespace-nowrap leading-none"
                  >
                    <GothicRadio
                      decorative
                      checked={isActiveLevel}
                      size={18}
                    />
                    <span
                      className={
                        isActiveLevel ? 'text-[#00E5FF]' : 'text-[#E5E5F0]'
                      }
                    >
                      {levelOption}
                    </span>
                  </GothicFrame>
                );
              })}

              {selected && (
                <GothicButton
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => removeSelection(descriptor.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Quitar</span>
                </GothicButton>
              )}
            </div>
          </div>
        )}
      </GothicPanel>
    );
  };

  const gridClassName = compact
    ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'
    : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5';

  return (
    <GothicPanel
      as="section"
      fill="var(--bg-primary)"
      stroke="var(--border-subtle)"
      cornerRadius={compact ? 12 : 14}
      className={`text-white ${className}`}
      contentClassName={compact ? 'p-5' : 'p-6'}
    >
      {(heading || description) && (
        <div className="mb-4">
          {heading && (
            <h3 className="font-display text-xl font-bold tracking-wide text-white">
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

      {/* Conmutador concéntrico de modo dual: Mi perfil vs Qué busco */}
      {!lockedMode && (
        <div className="mb-4">
          <GothicSegmentedControl
            isTablist
            ariaLabel="Modo de selección de disciplinas"
            value={currentMode}
            onChange={(next) => handleModeSwitch(next)}
            className="w-full"
            options={[
              {
                value: 'profile',
                accent: 'cyan',
                label: (
                  <>
                    <User className="h-4 w-4 shrink-0" />
                    <span>Mi perfil</span>
                    <span className="font-mono text-[11px] font-bold">
                      ({ownDisciplines.length})
                    </span>
                  </>
                ),
              },
              {
                value: 'seeking',
                accent: 'cyan',
                label: (
                  <>
                    <Compass className="h-4 w-4 shrink-0" />
                    <span>Qué busco</span>
                    <span className="font-mono text-[11px] font-bold">
                      ({seekingDisciplines.length})
                    </span>
                  </>
                ),
              },
            ]}
          />

          <p className="mt-2 font-mono text-[11px] text-[#8B8B99]">
            {currentMode === 'seeking'
              ? 'Modo búsqueda: elige qué disciplinas y niveles quieres encontrar (incluye "Cualquiera").'
              : 'Modo perfil: añade las disciplinas que practicas e indica tu nivel actual.'}
          </p>
        </div>
      )}

      {/* Barra superior de seleccionadas */}
      <GothicPanel
        fill="var(--bg-surface)"
        cornerRadius={12}
        className="mb-4"
        contentClassName="p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#00E5FF]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-[#E5E5F0]">
              {currentMode === 'seeking' ? 'Buscando' : 'Mis disciplinas'}
            </span>
            <GothicBadge tone="cyan" className="font-mono">
              {activeSelections.length}
            </GothicBadge>
          </div>

          {activeSelections.length > 0 && (
            <GothicButton
              type="button"
              variant="destructive"
              size="xs"
              onClick={clearAllSelections}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Borrar todo</span>
            </GothicButton>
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
                <GothicFrame
                  key={selection.id}
                  variant="naveta"
                  fill="var(--bg-primary)"
                  stroke="rgba(0, 229, 255, 0.45)"
                  strokeWidth={1.1}
                  tip={7}
                  sagita={1.5}
                  title={pathTooltip}
                  className="max-w-full"
                  contentClassName="inline-flex max-w-full items-center gap-1.5 py-1 px-[18px] text-xs text-white"
                >
                  {selection.icon && (
                    <span aria-hidden="true" className="shrink-0">
                      {selection.icon}
                    </span>
                  )}
                  <span className="truncate font-medium">
                    {selection.label}
                  </span>

                  {selection.level !== null && (
                    <button
                      type="button"
                      onClick={() => cycleSelectionLevel(selection)}
                      title="Pulsa para rotar el nivel"
                      aria-label={`Cambiar nivel de ${selection.label}. Actual: ${selection.level}`}
                      className="shrink-0 border-l border-[#2A2A35] pl-1.5 font-mono text-[11px] font-semibold text-[#00E5FF] hover:text-white gothic-transition cursor-pointer"
                    >
                      {selection.level}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => removeSelection(selection.id)}
                    aria-label={`Quitar ${selection.label}`}
                    className="ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-[#8B8B99] hover:text-[#FF007F] gothic-transition cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </GothicFrame>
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
          <p className="mt-2 font-mono text-xs text-[#FF007F]">{limitNotice}</p>
        )}
      </GothicPanel>

      {/* Buscador directo en Escocia Panel */}
      <GothicFrame
        variant="escociaPanel"
        fill="var(--bg-surface)"
        stroke="var(--border-subtle)"
        cornerRadius={8}
        className="gothic-field w-full mb-4"
        contentClassName="px-5 py-3 flex items-center gap-2.5"
      >
        <Search className="h-4 w-4 text-[#8B8B99] shrink-0 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(event) => {
            setSearchQuery(event.target.value);
            setExpandedItemId(null);
          }}
          placeholder="Buscar disciplina o rama (ej. guitarra, jazz, pádel, fotografía, inglés, rol...)"
          aria-label="Buscar disciplinas"
          className="w-full bg-transparent border-0 text-sm text-white placeholder-[#8B8B99] focus:outline-none"
        />
        {isSearching && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setExpandedItemId(null);
            }}
            aria-label="Limpiar búsqueda"
            className="flex h-7 w-7 shrink-0 items-center justify-center text-[#8B8B99] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </GothicFrame>

      {/* Contenido: resultados de búsqueda o navegación jerárquica */}
      {isSearching ? (
        <div>
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-[#8B8B99]">
              Resultados para &ldquo;{trimmedQuery}&rdquo;
            </span>
            <GothicBadge tone="cyan" className="font-mono">
              {searchResults.length}
            </GothicBadge>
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
            <GothicPanel
              fill="var(--bg-surface)"
              cornerRadius={12}
              contentClassName="px-5 py-8 text-center space-y-3"
            >
              <p className="text-sm font-medium text-white">
                No hemos encontrado disciplinas para &ldquo;{trimmedQuery}&rdquo;
              </p>
              <p className="text-xs text-[#8B8B99]">
                Prueba con un término más general o navega por las ramas principales.
              </p>
              <GothicButton
                type="button"
                variant="surface-cyan"
                size="xs"
                onClick={() => setSearchQuery('')}
              >
                Ver todas las categorías
              </GothicButton>
            </GothicPanel>
          )}
        </div>
      ) : (
        <div>
          {/* Cabecera de navegación: Volver + migas de pan */}
          <GothicPanel
            fill="var(--bg-surface)"
            cornerRadius={8}
            className="mb-3"
            contentClassName="px-4 py-3 flex flex-wrap items-center gap-2"
          >
            {pathIds.length > 0 && (
              <GothicButton
                type="button"
                variant="secondary"
                size="xs"
                onClick={handleStepBack}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Volver</span>
              </GothicButton>
            )}

            <nav
              aria-label="Ruta de categorías"
              className="flex min-w-0 flex-wrap items-center gap-1 text-xs"
            >
              <button
                type="button"
                onClick={() => handleBreadcrumbClick(0)}
                className={`px-1.5 py-0.5 font-mono gothic-transition cursor-pointer ${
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
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 font-mono gothic-transition cursor-pointer ${
                        isLast
                          ? 'font-semibold text-[#00E5FF]'
                          : 'text-[#8B8B99] hover:text-white'
                      }`}
                    >
                      {node.icon && <span aria-hidden="true">{node.icon}</span>}
                      <span>{node.label}</span>
                    </button>
                  </React.Fragment>
                );
              })}
            </nav>
          </GothicPanel>

          {/* Grid responsive de ramas y hojas */}
          <div className={gridClassName}>
            {/* Tarjeta superior destacada para seleccionar toda la rama actual */}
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
                    <GothicPanel
                      key={node.id}
                      fill="var(--bg-surface)"
                      stroke={
                        selectedInBranch > 0
                          ? 'var(--accent-cyan)'
                          : 'var(--border-subtle)'
                      }
                      cornerRadius={10}
                      className="gothic-interactive gothic-btn-secondary gothic-transition"
                      contentClassName="p-0"
                    >
                      <button
                        type="button"
                        onClick={() => handleEnterBranch(node.id)}
                        className={`group flex w-full items-center justify-between gap-3 text-left cursor-pointer ${
                          compact ? 'px-[18px] py-3.5' : 'px-5 py-3.5'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {node.icon && (
                            <GothicFrame
                              as="span"
                              variant="adQuadratum"
                              fill={
                                selectedInBranch > 0
                                  ? 'rgba(0, 229, 255, 0.10)'
                                  : 'var(--bg-primary)'
                              }
                              stroke={
                                selectedInBranch > 0
                                  ? 'var(--accent-cyan)'
                                  : 'var(--border-subtle)'
                              }
                              strokeWidth={1.1}
                              className="h-9 w-9 shrink-0"
                              contentClassName="w-full h-full flex items-center justify-center p-[18%] text-sm leading-none"
                              aria-hidden="true"
                            >
                              {node.icon}
                            </GothicFrame>
                          )}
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
                            <GothicBadge tone="cyan" className="font-mono">
                              {selectedInBranch}
                            </GothicBadge>
                          )}
                          <ChevronRight className="h-4 w-4 text-[#8B8B99] gothic-transition group-hover:translate-x-0.5 group-hover:text-[#00E5FF]" />
                        </div>
                      </button>
                    </GothicPanel>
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
    </GothicPanel>
  );
};

export default CategorySelector;
