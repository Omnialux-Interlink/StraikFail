import {
  CategorySelectorMode,
  DISCIPLINE_LEVELS_PROFILE,
  DISCIPLINE_LEVELS_SEARCH,
  MUSIC_INSTRUMENT_LEVELS_PROFILE,
  MUSIC_INSTRUMENT_LEVELS_SEARCH,
  SPORT_LEVELS_PROFILE,
  SPORT_LEVELS_SEARCH,
} from '../types/models';

export interface CategoryNode {
  id: string;
  label: string;
  icon: string;
  noLevel?: true;
  allowedLevels?: readonly string[];
  disableAnyBranch?: true;
  wildcardBranchId?: string;
  searchKeywords?: readonly string[];
  children?: readonly CategoryNode[];
}

export interface FlattenedCategoryItem {
  id: string;
  label: string;
  icon: string;
  noLevel: boolean;
  allowedLevels?: readonly string[];
  isAnyBranch: boolean;
  branchId: string | null;
  wildcardBranchId?: string | null;
  parentId: string | null;
  branchPath: string[];
  pathIds: string[];
  hasChildren: boolean;
  searchText: string;
}

export interface ResolvedDisciplineDisplay {
  id: string;
  label: string;
  icon: string;
  noLevel: boolean;
  allowedLevels?: readonly string[];
  isAnyBranch: boolean;
  wildcardBranchId?: string | null;
  branchPath: string[];
}

export const ANY_BRANCH_PREFIX = 'any-' as const;
export const MUSIC_BRANCH_ID = 'musica' as const;
export const MUSIC_STYLES_BRANCH_ID = 'musica-estilos' as const;
export const MUSIC_STYLE_ALL_ID = 'musica-estilo-todos' as const;
export const MUSIC_INSTRUMENTS_BRANCH_ID = 'musica-instrumentos' as const;
export const SPORTS_BRANCH_ID = 'deportes' as const;
export const CULTURE_BRANCH_ID = 'cultura-expresion' as const;

export function makeAnyBranchId(branchId: string): string {
  return `${ANY_BRANCH_PREFIX}${branchId}`;
}

export function isAnyBranchId(id: string): boolean {
  return id.startsWith(ANY_BRANCH_PREFIX) && id.length > ANY_BRANCH_PREFIX.length;
}

export function getBranchIdFromAnyId(id: string): string | null {
  return isAnyBranchId(id) ? id.slice(ANY_BRANCH_PREFIX.length) : null;
}

export function formatAnyBranchLabel(branchLabel: string): string {
  return `Cualquiera en ${branchLabel}`;
}

export const CATEGORIES_TREE: readonly CategoryNode[] = [
  {
    id: MUSIC_BRANCH_ID,
    label: 'Música',
    icon: '🎵',
    allowedLevels: MUSIC_INSTRUMENT_LEVELS_PROFILE,
    searchKeywords: [
      'banda',
      'grupo',
      'ensayo',
      'concierto',
      'jam',
      'instrumento',
      'estilo musical',
      'musica',
    ],
    children: [
      {
        id: MUSIC_STYLES_BRANCH_ID,
        label: 'Estilos musicales',
        icon: '🎶',
        noLevel: true,
        disableAnyBranch: true,
        searchKeywords: [
          'estilos',
          'generos',
          'musica',
          'escuchar',
          'tocar',
          'gustos musicales',
        ],
        children: [
          {
            id: MUSIC_STYLE_ALL_ID,
            label: 'Todos',
            icon: '✨',
            noLevel: true,
            wildcardBranchId: MUSIC_STYLES_BRANCH_ID,
            searchKeywords: [
              'todos los estilos',
              'cualquier estilo',
              'cualquiera',
              'abierto',
              'variado',
              'eclectico',
            ],
          },
          {
            id: 'musica-estilo-rock',
            label: 'Rock',
            icon: '🤘',
            noLevel: true,
            searchKeywords: [
              'rock',
              'indie rock',
              'punk',
              'metal',
              'alternativo',
              'hard rock',
            ],
          },
          {
            id: 'musica-estilo-pop',
            label: 'Pop',
            icon: '🎤',
            noLevel: true,
            searchKeywords: ['pop', 'indie pop', 'synthpop', 'comercial', 'melodico'],
          },
          {
            id: 'musica-estilo-rap',
            label: 'Rap',
            icon: '🎙️',
            noLevel: true,
            searchKeywords: ['rap', 'hip hop', 'hip-hop', 'trap', 'freestyle', 'urbano'],
          },
          {
            id: 'musica-estilo-clasica',
            label: 'Clásica',
            icon: '🎻',
            noLevel: true,
            searchKeywords: [
              'clasica',
              'orquesta',
              'camara',
              'sinfonica',
              'conservatorio',
              'opera',
            ],
          },
          {
            id: 'musica-estilo-jazz',
            label: 'Jazz',
            icon: '🎷',
            noLevel: true,
            searchKeywords: [
              'jazz',
              'blues',
              'swing',
              'bebop',
              'fusion',
              'soul',
              'funk',
              'improvisacion',
            ],
          },
          {
            id: 'musica-estilo-otro',
            label: 'Otro',
            icon: '🎧',
            noLevel: true,
            searchKeywords: [
              'otro estilo',
              'electronica',
              'flamenco',
              'folk',
              'reggae',
              'latina',
              'experimental',
            ],
          },
        ],
      },
      {
        id: MUSIC_INSTRUMENTS_BRANCH_ID,
        label: 'Instrumentos y especialidades',
        icon: '🎼',
        allowedLevels: MUSIC_INSTRUMENT_LEVELS_PROFILE,
        searchKeywords: [
          'instrumentos',
          'especialidades',
          'musico',
          'tocar',
          'banda',
          'ensayo',
        ],
        children: [
          {
            id: 'musica-piano',
            label: 'Piano',
            icon: '🎹',
            allowedLevels: MUSIC_INSTRUMENT_LEVELS_PROFILE,
            searchKeywords: ['piano', 'pianista', 'teclado', 'teclados', 'synth', 'organo'],
          },
          {
            id: 'musica-guitarra',
            label: 'Guitarra',
            icon: '🎸',
            allowedLevels: MUSIC_INSTRUMENT_LEVELS_PROFILE,
            searchKeywords: [
              'guitarra',
              'guitarrista',
              'acustica',
              'electrica',
              'española',
              'clasica',
            ],
          },
          {
            id: 'musica-percusion',
            label: 'Percusión',
            icon: '🥁',
            allowedLevels: MUSIC_INSTRUMENT_LEVELS_PROFILE,
            searchKeywords: [
              'percusion',
              'percusionista',
              'bateria',
              'baterista',
              'cajon',
              'congas',
              'ritmo',
            ],
          },
          {
            id: 'musica-voz',
            label: 'Voz',
            icon: '🎤',
            allowedLevels: MUSIC_INSTRUMENT_LEVELS_PROFILE,
            searchKeywords: [
              'voz',
              'cantante',
              'canto',
              'vocalista',
              'coro',
              'coros',
              'lirico',
            ],
          },
          {
            id: 'musica-saxofon',
            label: 'Saxofón',
            icon: '🎷',
            allowedLevels: MUSIC_INSTRUMENT_LEVELS_PROFILE,
            searchKeywords: ['saxofon', 'saxo', 'saxofonista', 'viento', 'metales'],
          },
          {
            id: 'musica-bajo',
            label: 'Bajo',
            icon: '🎸',
            allowedLevels: MUSIC_INSTRUMENT_LEVELS_PROFILE,
            searchKeywords: ['bajo', 'bajista', 'contrabajo', 'groove', 'slap'],
          },
          {
            id: 'musica-otros',
            label: 'Otros',
            icon: '🎵',
            allowedLevels: MUSIC_INSTRUMENT_LEVELS_PROFILE,
            searchKeywords: [
              'otros instrumentos',
              'violin',
              'chelo',
              'trompeta',
              'flauta',
              'ukelele',
              'dj',
              'produccion',
            ],
          },
        ],
      },
    ],
  },
  {
    id: SPORTS_BRANCH_ID,
    label: 'Deportes',
    icon: '🏅',
    allowedLevels: SPORT_LEVELS_PROFILE,
    searchKeywords: [
      'deporte',
      'deportes',
      'entrenar',
      'actividad fisica',
      'partido',
      'fitness',
      'aire libre',
    ],
    children: [
      {
        id: 'deportes-running',
        label: 'Running',
        icon: '🏃',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: ['running', 'correr', 'atletismo', 'maraton', 'trail', 'carrera'],
      },
      {
        id: 'deportes-futbol',
        label: 'Fútbol',
        icon: '⚽',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: ['futbol', 'futbol sala', 'futsal', 'pachanga', 'balon', 'equipo'],
      },
      {
        id: 'deportes-senderismo',
        label: 'Senderismo',
        icon: '🥾',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: [
          'senderismo',
          'montaña',
          'trekking',
          'rutas',
          'naturaleza',
          'caminar',
          'bosque',
        ],
      },
      {
        id: 'deportes-bici',
        label: 'Bici',
        icon: '🚴',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: [
          'bici',
          'bicicleta',
          'ciclismo',
          'mtb',
          'carretera',
          'gravel',
          'ruta',
        ],
      },
      {
        id: 'deportes-skate',
        label: 'Skate',
        icon: '🛹',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: [
          'skate',
          'skateboard',
          'longboard',
          'surfskate',
          'skatepark',
          'patineta',
        ],
      },
      {
        id: 'deportes-ski',
        label: 'Ski',
        icon: '⛷️',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: ['ski', 'esqui', 'nieve', 'snow', 'snowboard', 'pistas', 'invierno'],
      },
      {
        id: 'deportes-padel',
        label: 'Pádel',
        icon: '🎾',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: ['padel', 'pala', 'pista', 'raqueta', 'partido', 'dobles'],
      },
      {
        id: 'deportes-yoga',
        label: 'Yoga',
        icon: '🧘',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: [
          'yoga',
          'estiramientos',
          'flexibilidad',
          'movilidad',
          'meditacion',
          'vinyasa',
          'hatha',
        ],
      },
      {
        id: 'deportes-escalada',
        label: 'Escalada',
        icon: '🧗',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: [
          'escalada',
          'boulder',
          'rocodromo',
          'roca',
          'bloque',
          'cuerda',
          'montaña',
        ],
      },
      {
        id: 'deportes-artes-marciales',
        label: 'Artes marciales',
        icon: '🥋',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: [
          'artes marciales',
          'boxeo',
          'kickboxing',
          'muay thai',
          'bjj',
          'jiu jitsu',
          'judo',
          'karate',
          'taekwondo',
          'mma',
          'tatami',
        ],
      },
      {
        id: 'deportes-airsoft',
        label: 'Airsoft',
        icon: '🎯',
        allowedLevels: SPORT_LEVELS_PROFILE,
        searchKeywords: [
          'airsoft',
          'tactico',
          'milsim',
          'campo',
          'partida',
          'replicas',
          'equipo',
        ],
      },
    ],
  },
  {
    id: CULTURE_BRANCH_ID,
    label: 'Cultura y expresión',
    icon: '🎭',
    noLevel: true,
    searchKeywords: [
      'cultura',
      'expresion',
      'arte',
      'creatividad',
      'idiomas',
      'baile',
      'ocio',
    ],
    children: [
      {
        id: 'cultura-dibujo',
        label: 'Dibujo',
        icon: '✏️',
        noLevel: true,
        searchKeywords: [
          'dibujo',
          'dibujar',
          'ilustracion',
          'boceto',
          'sketch',
          'pintura',
          'lapiz',
          'tinta',
        ],
      },
      {
        id: 'cultura-fotografia',
        label: 'Fotografía',
        icon: '📷',
        noLevel: true,
        searchKeywords: [
          'fotografia',
          'foto',
          'camara',
          'analogica',
          'retrato',
          'street',
          'fotopaseo',
        ],
      },
      {
        id: 'cultura-graffiti',
        label: 'Graffiti',
        icon: '🎨',
        noLevel: true,
        searchKeywords: [
          'graffiti',
          'grafitti',
          'arte urbano',
          'street art',
          'spray',
          'mural',
          'muralismo',
        ],
      },
      {
        id: 'cultura-teatro',
        label: 'Teatro',
        icon: '🎭',
        noLevel: true,
        searchKeywords: [
          'teatro',
          'interpretacion',
          'actuacion',
          'improvisacion',
          'escena',
          'obra',
        ],
      },
      {
        id: 'cultura-voluntariado',
        label: 'Voluntariado',
        icon: '🤝',
        noLevel: true,
        searchKeywords: [
          'voluntariado',
          'solidaridad',
          'ong',
          'comunidad',
          'ayuda social',
          'ecologia',
          'protectora',
        ],
      },
      {
        id: 'cultura-idiomas',
        label: 'Intercambio de idiomas',
        icon: '🗣️',
        noLevel: true,
        searchKeywords: [
          'intercambio de idiomas',
          'idiomas',
          'tandem',
          'conversacion',
          'practicar',
          'lenguas',
        ],
        children: [
          {
            id: 'cultura-idiomas-ingles',
            label: 'Inglés',
            icon: '🇬🇧',
            noLevel: true,
            searchKeywords: ['ingles', 'english', 'idioma', 'tandem', 'speaking'],
          },
          {
            id: 'cultura-idiomas-frances',
            label: 'Francés',
            icon: '🇫🇷',
            noLevel: true,
            searchKeywords: ['frances', 'francais', 'french', 'idioma', 'tandem'],
          },
          {
            id: 'cultura-idiomas-italiano',
            label: 'Italiano',
            icon: '🇮🇹',
            noLevel: true,
            searchKeywords: ['italiano', 'italian', 'idioma', 'tandem'],
          },
          {
            id: 'cultura-idiomas-ruso',
            label: 'Ruso',
            icon: '🇷🇺',
            noLevel: true,
            searchKeywords: ['ruso', 'russian', 'idioma', 'tandem'],
          },
          {
            id: 'cultura-idiomas-chino',
            label: 'Chino',
            icon: '🇨🇳',
            noLevel: true,
            searchKeywords: ['chino', 'mandarin', 'chinese', 'idioma', 'tandem'],
          },
        ],
      },
      {
        id: 'cultura-baile',
        label: 'Baile',
        icon: '💃',
        noLevel: true,
        searchKeywords: ['baile', 'bailar', 'danza', 'ritmo', 'coreografia', 'social'],
        children: [
          {
            id: 'cultura-baile-latino',
            label: 'Latino',
            icon: '💃',
            noLevel: true,
            searchKeywords: ['latino', 'salsa', 'bachata', 'kizomba', 'merengue', 'cumbia'],
          },
          {
            id: 'cultura-baile-break',
            label: 'Break',
            icon: '🕺',
            noLevel: true,
            searchKeywords: ['break', 'breakdance', 'breaking', 'bboy', 'bgirl'],
          },
          {
            id: 'cultura-baile-urbano',
            label: 'Urbano',
            icon: '🔥',
            noLevel: true,
            searchKeywords: ['urbano', 'hip hop', 'hip-hop', 'popping', 'house', 'afro', 'commercial'],
          },
          {
            id: 'cultura-baile-salon',
            label: 'Salón',
            icon: '🎶',
            noLevel: true,
            searchKeywords: ['salon', 'baile de salon', 'tango', 'vals', 'swing', 'lindy hop', 'pasodoble'],
          },
          {
            id: 'cultura-baile-tradicional',
            label: 'Tradicional',
            icon: '🪘',
            noLevel: true,
            searchKeywords: ['tradicional', 'folclore', 'regional', 'flamenco', 'sevillanas', 'jota', 'sardana'],
          },
        ],
      },
      {
        id: 'cultura-ajedrez',
        label: 'Ajedrez',
        icon: '♟️',
        noLevel: true,
        searchKeywords: ['ajedrez', 'chess', 'tablero', 'blitz', 'partidas', 'estrategia'],
      },
      {
        id: 'cultura-equitacion',
        label: 'Equitación',
        icon: '🐎',
        noLevel: true,
        searchKeywords: ['equitacion', 'caballo', 'caballos', 'hipica', 'montar a caballo', 'doma'],
      },
      {
        id: 'cultura-juegos-rol',
        label: 'Juegos de rol',
        icon: '🐉',
        noLevel: true,
        searchKeywords: [
          'juegos de rol',
          'rol',
          'ttrpg',
          'd&d',
          'dnd',
          'dungeons',
          'pathfinder',
          'cthulhu',
          'master',
          'campaña',
        ],
      },
    ],
  },
];

function normalizeSearchString(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function flattenCategoriesTree(
  nodes: readonly CategoryNode[] = CATEGORIES_TREE
): FlattenedCategoryItem[] {
  const result: FlattenedCategoryItem[] = [];

  const visit = (
    nodeList: readonly CategoryNode[],
    parentId: string | null,
    ancestorLabels: string[],
    ancestorIds: string[],
    inheritedNoLevel: boolean,
    inheritedAllowedLevels?: readonly string[]
  ): void => {
    for (const node of nodeList) {
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const currentPathIds = [...ancestorIds, node.id];
      const keywordsText = (node.searchKeywords ?? []).join(' ');
      const effectiveNoLevel = Boolean(node.noLevel || inheritedNoLevel);
      const effectiveAllowedLevels = effectiveNoLevel
        ? undefined
        : (node.allowedLevels ?? inheritedAllowedLevels);

      if (hasChildren && node.children) {
        const anyBranchPath = [...ancestorLabels, node.label];

        if (!node.disableAnyBranch) {
          const anyId = makeAnyBranchId(node.id);
          const anyLabel = formatAnyBranchLabel(node.label);

          result.push({
            id: anyId,
            label: anyLabel,
            icon: node.icon,
            noLevel: effectiveNoLevel,
            ...(effectiveAllowedLevels
              ? { allowedLevels: effectiveAllowedLevels }
              : {}),
            isAnyBranch: true,
            branchId: node.id,
            wildcardBranchId: node.id,
            parentId: node.id,
            branchPath: anyBranchPath,
            pathIds: [...currentPathIds, anyId],
            hasChildren: false,
            searchText: normalizeSearchString(
              `${anyLabel} ${node.label} ${ancestorLabels.join(' ')} ${keywordsText} cualquiera todo`
            ),
          });
        }

        visit(
          node.children,
          node.id,
          anyBranchPath,
          currentPathIds,
          effectiveNoLevel,
          effectiveAllowedLevels
        );
      } else {
        result.push({
          id: node.id,
          label: node.label,
          icon: node.icon,
          noLevel: effectiveNoLevel,
          ...(effectiveAllowedLevels
            ? { allowedLevels: effectiveAllowedLevels }
            : {}),
          isAnyBranch: false,
          branchId: parentId,
          wildcardBranchId: node.wildcardBranchId ?? null,
          parentId,
          branchPath: [...ancestorLabels],
          pathIds: currentPathIds,
          hasChildren: false,
          searchText: normalizeSearchString(
            `${node.label} ${ancestorLabels.join(' ')} ${keywordsText}`
          ),
        });
      }
    }
  };

  visit(nodes, null, [], [], false, undefined);
  return result;
}

export const FLATTENED_CATEGORIES: readonly FlattenedCategoryItem[] =
  flattenCategoriesTree(CATEGORIES_TREE);

interface NodeLookupEntry {
  node: CategoryNode;
  ancestorLabels: string[];
  ancestorIds: string[];
  noLevel: boolean;
  allowedLevels?: readonly string[];
}

const NODE_LOOKUP_MAP = new Map<string, NodeLookupEntry>();
const DESCENDANT_SELECTABLE_IDS_MAP = new Map<string, Set<string>>();

function buildLookupIndexes(
  nodes: readonly CategoryNode[],
  ancestorLabels: string[],
  ancestorIds: string[],
  inheritedNoLevel: boolean,
  inheritedAllowedLevels?: readonly string[]
): Set<string> {
  const collected = new Set<string>();

  for (const node of nodes) {
    const effectiveNoLevel = Boolean(node.noLevel || inheritedNoLevel);
    const effectiveAllowedLevels = effectiveNoLevel
      ? undefined
      : (node.allowedLevels ?? inheritedAllowedLevels);

    NODE_LOOKUP_MAP.set(node.id, {
      node,
      ancestorLabels,
      ancestorIds,
      noLevel: effectiveNoLevel,
      allowedLevels: effectiveAllowedLevels,
    });

    if (node.children && node.children.length > 0) {
      const anyId = makeAnyBranchId(node.id);
      const childIds = buildLookupIndexes(
        node.children,
        [...ancestorLabels, node.label],
        [...ancestorIds, node.id],
        effectiveNoLevel,
        effectiveAllowedLevels
      );
      childIds.add(anyId);
      DESCENDANT_SELECTABLE_IDS_MAP.set(node.id, childIds);
      for (const id of childIds) {
        collected.add(id);
      }
    } else {
      collected.add(node.id);
    }
  }

  return collected;
}

buildLookupIndexes(CATEGORIES_TREE, [], [], false, undefined);

const FLATTENED_BY_ID = new Map<string, FlattenedCategoryItem>(
  FLATTENED_CATEGORIES.map((item) => [item.id, item])
);

export function findCategoryPathNodes(pathIds: readonly string[]): CategoryNode[] {
  const trail: CategoryNode[] = [];
  let currentList: readonly CategoryNode[] = CATEGORIES_TREE;

  for (const id of pathIds) {
    const match = currentList.find((item) => item.id === id);
    if (!match) break;
    trail.push(match);
    currentList = match.children ?? [];
  }

  return trail;
}

export function getCategoryChildrenAtPath(
  pathIds: readonly string[]
): readonly CategoryNode[] {
  if (pathIds.length === 0) return CATEGORIES_TREE;
  const trail = findCategoryPathNodes(pathIds);
  if (trail.length === 0) return CATEGORIES_TREE;
  return trail[trail.length - 1].children ?? [];
}

export function resolveDisciplineDisplay(
  id: string
): ResolvedDisciplineDisplay | null {
  const flattened = FLATTENED_BY_ID.get(id);
  if (flattened) {
    return {
      id: flattened.id,
      label: flattened.label,
      icon: flattened.icon,
      noLevel: flattened.noLevel,
      ...(flattened.allowedLevels
        ? { allowedLevels: flattened.allowedLevels }
        : {}),
      isAnyBranch: flattened.isAnyBranch,
      wildcardBranchId: flattened.wildcardBranchId ?? null,
      branchPath: [...flattened.branchPath],
    };
  }

  const branchId = getBranchIdFromAnyId(id);
  if (branchId) {
    const branchEntry = NODE_LOOKUP_MAP.get(branchId);
    if (branchEntry) {
      return {
        id,
        label: formatAnyBranchLabel(branchEntry.node.label),
        icon: branchEntry.node.icon,
        noLevel: branchEntry.noLevel,
        ...(branchEntry.allowedLevels
          ? { allowedLevels: branchEntry.allowedLevels }
          : {}),
        isAnyBranch: true,
        wildcardBranchId: branchId,
        branchPath: [...branchEntry.ancestorLabels, branchEntry.node.label],
      };
    }
  }

  const nodeEntry = NODE_LOOKUP_MAP.get(id);
  if (nodeEntry) {
    return {
      id: nodeEntry.node.id,
      label: nodeEntry.node.label,
      icon: nodeEntry.node.icon,
      noLevel: nodeEntry.noLevel,
      ...(nodeEntry.allowedLevels
        ? { allowedLevels: nodeEntry.allowedLevels }
        : {}),
      isAnyBranch: false,
      wildcardBranchId: nodeEntry.node.wildcardBranchId ?? null,
      branchPath: [...nodeEntry.ancestorLabels],
    };
  }

  return null;
}

export function getWildcardBranchId(id: string): string | null {
  const branchFromAny = getBranchIdFromAnyId(id);
  if (branchFromAny) return branchFromAny;
  const resolved = resolveDisciplineDisplay(id);
  return resolved?.wildcardBranchId ?? null;
}

export function getAllowedLevelsForDiscipline(
  id: string,
  mode: CategorySelectorMode = 'profile'
): readonly string[] {
  const resolved = resolveDisciplineDisplay(id);

  if (resolved) {
    if (resolved.noLevel) {
      return [];
    }

    const baseLevels = resolved.allowedLevels;
    if (baseLevels && baseLevels.length > 0) {
      if (mode === 'seeking') {
        if (baseLevels === MUSIC_INSTRUMENT_LEVELS_PROFILE) {
          return MUSIC_INSTRUMENT_LEVELS_SEARCH;
        }
        if (baseLevels === SPORT_LEVELS_PROFILE) {
          return SPORT_LEVELS_SEARCH;
        }
        return ['Cualquiera', ...baseLevels];
      }
      return baseLevels;
    }
  }

  // Fallback coherente para IDs heredados anteriores a la nueva taxonomía
  const baseId = getBranchIdFromAnyId(id) ?? id;
  if (
    baseId === MUSIC_STYLES_BRANCH_ID ||
    baseId.startsWith('musica-estilo-') ||
    baseId === CULTURE_BRANCH_ID ||
    baseId.startsWith('cultura-')
  ) {
    return [];
  }

  if (baseId === MUSIC_BRANCH_ID || baseId.startsWith('musica-')) {
    return mode === 'seeking'
      ? MUSIC_INSTRUMENT_LEVELS_SEARCH
      : MUSIC_INSTRUMENT_LEVELS_PROFILE;
  }

  if (
    baseId === SPORTS_BRANCH_ID ||
    baseId.startsWith('deportes-') ||
    baseId === 'deporte' ||
    baseId.startsWith('deporte-')
  ) {
    return mode === 'seeking' ? SPORT_LEVELS_SEARCH : SPORT_LEVELS_PROFILE;
  }

  return mode === 'seeking'
    ? DISCIPLINE_LEVELS_SEARCH
    : DISCIPLINE_LEVELS_PROFILE;
}

export function isDisciplineWithoutLevel(id: string): boolean {
  const resolved = resolveDisciplineDisplay(id);
  if (resolved) return resolved.noLevel;
  return getAllowedLevelsForDiscipline(id, 'profile').length === 0;
}

export function countSelectionsInBranch(
  branchId: string,
  selectedIds: ReadonlySet<string>
): number {
  const descendants = DESCENDANT_SELECTABLE_IDS_MAP.get(branchId);
  if (!descendants) {
    return selectedIds.has(branchId) ? 1 : 0;
  }
  let count = 0;
  for (const id of selectedIds) {
    if (descendants.has(id)) {
      count += 1;
    }
  }
  return count;
}

export function searchCategories(
  rawQuery: string,
  limit = 40
): FlattenedCategoryItem[] {
  const normalizedQuery = normalizeSearchString(rawQuery);
  if (!normalizedQuery) return [];

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const scored: Array<{ item: FlattenedCategoryItem; score: number }> = [];

  for (const item of FLATTENED_CATEGORIES) {
    const matchesAllTokens = tokens.every((token) =>
      item.searchText.includes(token)
    );
    if (!matchesAllTokens) continue;

    const normalizedLabel = normalizeSearchString(item.label);
    const normalizedPath = normalizeSearchString(item.branchPath.join(' '));

    let score = 10;
    if (normalizedLabel === normalizedQuery) {
      score += 100;
    } else if (normalizedLabel.startsWith(normalizedQuery)) {
      score += 65;
    } else if (normalizedLabel.includes(normalizedQuery)) {
      score += 45;
    } else if (normalizedPath.includes(normalizedQuery)) {
      score += 25;
    }

    if (item.isAnyBranch) {
      score -= 12;
    }

    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.label.localeCompare(b.item.label, 'es');
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}
