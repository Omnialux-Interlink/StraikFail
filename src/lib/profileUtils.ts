import {
  CULTURAL_WORK_CATEGORIES,
  CategorySelectorMode,
  CitySpain,
  CulturalWorkCategory,
  CulturalWorkInfo,
  DisciplineSelection,
  DiscoveryFeedItem,
  DiscoveryFeedRpcRow,
  ExternalContactLinks,
  GenreType,
  InstrumentType,
  MatchPartner,
  MatchRecord,
  MediaItem,
  MediaType,
  OwnPrivateProfileData,
  PaginatedMatchRpcRow,
  SkillLevel,
  SupabaseMatchRow,
  UnlockedPartnerProfileRewards,
  UserProfile,
} from '../types/models';
import {
  MUSIC_BRANCH_ID,
  MUSIC_INSTRUMENTS_BRANCH_ID,
  MUSIC_STYLES_BRANCH_ID,
  MUSIC_STYLE_ALL_ID,
  countSelectionsInBranch,
  getAllowedLevelsForDiscipline,
  getBranchIdFromAnyId,
  getWildcardBranchId,
  resolveDisciplineDisplay,
} from '../data/categoriesCatalog';
import { supabase } from './supabase';

const EARTH_RADIUS_KM = 6371.0;

/**
 * Columnas públicas legibles de `public.profiles` para cualquier usuario autenticado.
 * Excluye explícitamente todos los campos privados y desbloqueables progresivos
 * (`favorite_photo_url`, `proud_photo_url`, `proud_photo_caption`,
 * `favorite_cultural_work`, `external_contacts` y `seeking_disciplines`),
 * que quedan protegidos por permisos de columna en PostgreSQL y solo se entregan
 * mediante RPCs `SECURITY DEFINER` (`get_own_private_profile_data` y
 * `get_straik_unlocked_profile_rewards`).
 */
export const PROFILE_PUBLIC_SELECT =
  'id, full_name, bio, level, city_id, instruments, genres, media_urls, disciplines_profile, updated_at, last_active_at, cities_spain(id, name, province, latitude, longitude)';

/**
 * Ventana de actividad reciente para considerar a un compañero conectado sin
 * depender de un canal global de Supabase Realtime Presence (O(N^2)).
 */
export const ONLINE_ACTIVITY_WINDOW_MS = 5 * 60 * 1000;

export function isUserRecentlyActive(
  lastActiveAt: string | null | undefined,
  nowMs: number = Date.now(),
  windowMs: number = ONLINE_ACTIVITY_WINDOW_MS
): boolean {
  if (!lastActiveAt) return false;
  const parsed = Date.parse(lastActiveAt);
  if (!Number.isFinite(parsed)) return false;
  const elapsed = nowMs - parsed;
  return elapsed >= -60_000 && elapsed <= windowMs;
}

export async function fetchOwnPrivateProfileData(): Promise<OwnPrivateProfileData> {
  const { data, error } = await supabase.rpc('get_own_private_profile_data');
  if (error) {
    throw error;
  }

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : data && typeof data === 'object'
      ? (data as Record<string, unknown>)
      : undefined;

  return {
    favorite_photo_url: sanitizeSafeHttpUrl(row?.favorite_photo_url),
    proud_photo_url: sanitizeSafeHttpUrl(row?.proud_photo_url),
    proud_photo_caption:
      typeof row?.proud_photo_caption === 'string' &&
      row.proud_photo_caption.trim()
        ? row.proud_photo_caption.trim()
        : null,
    favorite_cultural_work: normalizeCulturalWork(row?.favorite_cultural_work),
    external_contacts: normalizeExternalContacts(row?.external_contacts),
    seeking_disciplines: normalizeDisciplineSelections(
      row?.seeking_disciplines,
      'seeking'
    ),
  };
}

export async function fetchStraikUnlockedPartnerRewards(
  matchId: string
): Promise<UnlockedPartnerProfileRewards | null> {
  const { data, error } = await supabase.rpc(
    'get_straik_unlocked_profile_rewards',
    {
      p_match_id: matchId,
    }
  );
  if (error) {
    throw error;
  }

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : data && typeof data === 'object'
      ? (data as Record<string, unknown>)
      : undefined;

  if (!row || typeof row.partner_id !== 'string') {
    return null;
  }

  return {
    partner_id: row.partner_id,
    favorite_photo_url: sanitizeSafeHttpUrl(row.favorite_photo_url),
    proud_photo_url: sanitizeSafeHttpUrl(row.proud_photo_url),
    proud_photo_caption:
      typeof row.proud_photo_caption === 'string' &&
      row.proud_photo_caption.trim()
        ? row.proud_photo_caption.trim()
        : null,
    favorite_cultural_work: normalizeCulturalWork(row.favorite_cultural_work),
    external_contacts: normalizeExternalContacts(row.external_contacts),
  };
}

export interface FormattedExternalContactChannel {
  key: 'instagram' | 'whatsapp' | 'telegram' | 'other';
  platformLabel: string;
  displayValue: string;
  href: string | null;
}

export function normalizeCulturalWork(
  raw: unknown
): CulturalWorkInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const title =
    typeof candidate.title === 'string' ? candidate.title.trim() : '';
  if (!title) return null;

  const rawCategory =
    typeof candidate.category === 'string' ? candidate.category : 'Otro';
  const category: CulturalWorkCategory = (
    CULTURAL_WORK_CATEGORIES as readonly string[]
  ).includes(rawCategory)
    ? (rawCategory as CulturalWorkCategory)
    : 'Otro';

  const note =
    typeof candidate.note === 'string' && candidate.note.trim()
      ? candidate.note.trim()
      : undefined;

  return {
    category,
    title,
    ...(note ? { note } : {}),
  };
}

export function normalizeExternalContacts(
  raw: unknown
): ExternalContactLinks | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;

  const clean = (val: unknown, maxLen: number): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim().slice(0, maxLen);
    return trimmed ? trimmed : undefined;
  };

  const instagram = clean(candidate.instagram, 120);
  const whatsapp = clean(candidate.whatsapp, 60);
  const telegram = clean(candidate.telegram, 120);
  const otherValue = clean(candidate.other_value, 180);
  const otherLabel = otherValue ? clean(candidate.other_label, 48) : undefined;

  if (!instagram && !whatsapp && !telegram && !otherValue) {
    return null;
  }

  return {
    ...(instagram ? { instagram } : {}),
    ...(whatsapp ? { whatsapp } : {}),
    ...(telegram ? { telegram } : {}),
    ...(otherLabel ? { other_label: otherLabel } : {}),
    ...(otherValue ? { other_value: otherValue } : {}),
  };
}

export function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return isSafeHttpUrl(trimmed) ? trimmed : null;
}

export function formatExternalContactChannels(
  contacts?: ExternalContactLinks | null
): FormattedExternalContactChannel[] {
  const normalized = normalizeExternalContacts(contacts);
  if (!normalized) return [];

  const channels: FormattedExternalContactChannel[] = [];

  if (normalized.instagram) {
    const raw = normalized.instagram;
    let href: string | null = null;
    let displayValue = raw;
    if (isSafeHttpUrl(raw)) {
      href = raw;
    } else {
      const handle = raw.replace(/^@+/, '').replace(/\s+/g, '');
      if (handle) {
        displayValue = `@${handle}`;
        href = `https://instagram.com/${encodeURIComponent(handle)}`;
      }
    }
    channels.push({
      key: 'instagram',
      platformLabel: 'Instagram',
      displayValue,
      href,
    });
  }

  if (normalized.whatsapp) {
    const raw = normalized.whatsapp;
    let href: string | null = null;
    if (isSafeHttpUrl(raw)) {
      href = raw;
    } else {
      const digits = raw.replace(/[^\d]/g, '');
      if (digits.length >= 7) {
        href = `https://wa.me/${digits}`;
      }
    }
    channels.push({
      key: 'whatsapp',
      platformLabel: 'WhatsApp',
      displayValue: raw,
      href,
    });
  }

  if (normalized.telegram) {
    const raw = normalized.telegram;
    let href: string | null = null;
    let displayValue = raw;
    if (isSafeHttpUrl(raw)) {
      href = raw;
    } else {
      const handle = raw.replace(/^@+/, '').replace(/\s+/g, '');
      if (handle) {
        displayValue = `@${handle}`;
        href = `https://t.me/${encodeURIComponent(handle)}`;
      }
    }
    channels.push({
      key: 'telegram',
      platformLabel: 'Telegram',
      displayValue,
      href,
    });
  }

  if (normalized.other_value) {
    const raw = normalized.other_value;
    let href: string | null = null;
    if (isSafeHttpUrl(raw)) {
      href = raw;
    } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
      href = `mailto:${raw}`;
    }
    channels.push({
      key: 'other',
      platformLabel: normalized.other_label || 'Otro contacto',
      displayValue: raw,
      href,
    });
  }

  return channels;
}

export function normalizeDisciplineSelection(
  raw: unknown,
  mode: CategorySelectorMode = 'profile'
): DisciplineSelection | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  if (!id) return null;

  const resolved = resolveDisciplineDisplay(id);
  const label =
    resolved?.label ??
    (typeof candidate.label === 'string' && candidate.label.trim()
      ? candidate.label.trim().slice(0, 80)
      : id);
  const icon = '';

  const rawBranchPath = Array.isArray(candidate.branchPath)
    ? candidate.branchPath
        .filter((segment): segment is string => typeof segment === 'string')
        .map((segment) => segment.trim())
        .filter(Boolean)
    : [];
  const branchPath =
    resolved && resolved.branchPath.length > 0
      ? resolved.branchPath
      : rawBranchPath;

  const allowedLevels = getAllowedLevelsForDiscipline(id, mode);

  let normalizedLevel: string | null;
  if (resolved?.noLevel || allowedLevels.length === 0) {
    normalizedLevel = null;
  } else {
    const rawLevel =
      typeof candidate.level === 'string' ? candidate.level.trim() : null;

    if (rawLevel && allowedLevels.includes(rawLevel)) {
      normalizedLevel = rawLevel;
    } else if (
      (rawLevel === 'Profesional' || rawLevel === 'Avanzado') &&
      allowedLevels.includes('Avanzado/Profesional')
    ) {
      normalizedLevel = 'Avanzado/Profesional';
    } else if (
      (rawLevel === 'Profesional' || rawLevel === 'Avanzado/Profesional') &&
      allowedLevels.includes('Avanzado')
    ) {
      normalizedLevel = 'Avanzado';
    } else if (rawLevel === null && !resolved) {
      normalizedLevel = null;
    } else if (mode === 'seeking' && allowedLevels.includes('Cualquiera')) {
      normalizedLevel = 'Cualquiera';
    } else if (allowedLevels.includes('Intermedio')) {
      normalizedLevel = 'Intermedio';
    } else {
      normalizedLevel = allowedLevels[0] ?? null;
    }
  }

  return {
    id,
    label,
    icon,
    level: normalizedLevel,
    ...(branchPath.length > 0 ? { branchPath } : {}),
  };
}

export function normalizeDisciplineSelections(
  raw: unknown,
  mode: CategorySelectorMode = 'profile'
): DisciplineSelection[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const normalized: DisciplineSelection[] = [];

  for (const item of raw) {
    const entry = normalizeDisciplineSelection(item, mode);
    if (!entry || seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    normalized.push(entry);
  }

  return normalized;
}

/**
 * Indica si la lista de disciplinas incluye al menos una disciplina de la rama Música.
 */
export function hasSelectedMusicDiscipline(
  ownDisciplines: readonly DisciplineSelection[]
): boolean {
  return ownDisciplines.some((selection) => {
    const baseId = getBranchIdFromAnyId(selection.id) ?? selection.id;
    return baseId === MUSIC_BRANCH_ID || baseId.startsWith(`${MUSIC_BRANCH_ID}-`);
  });
}

/**
 * Deriva los campos compatibles de instrumentos musicales (`public.instrument_type`),
 * géneros musicales (`public.genre_type`) y nivel general máximo (`public.skill_level`)
 * directamente desde las disciplinas seleccionadas en `CategorySelector`.
 */
export function deriveLegacyMusicFieldsFromDisciplines(
  ownDisciplines: readonly DisciplineSelection[]
): {
  instruments: InstrumentType[];
  genres: GenreType[];
  level: SkillLevel | null;
} {
  const instruments = new Set<InstrumentType>();
  const genres = new Set<GenreType>();
  let highestLevelRank = 0;

  const rankOfLevel = (level: string | null): number => {
    if (level === 'Avanzado/Profesional' || level === 'Profesional') return 4;
    if (level === 'Avanzado') return 3;
    if (level === 'Intermedio') return 2;
    if (level === 'Principiante') return 1;
    return 0;
  };

  for (const selection of ownDisciplines) {
    highestLevelRank = Math.max(highestLevelRank, rankOfLevel(selection.level));

    const baseId = getBranchIdFromAnyId(selection.id) ?? selection.id;
    const isMusic =
      baseId === MUSIC_BRANCH_ID || baseId.startsWith(`${MUSIC_BRANCH_ID}-`);
    if (!isMusic) continue;

    // 1. Estilos musicales -> GenreType compatibles con el ENUM PostgreSQL `public.genre_type`
    if (
      baseId === MUSIC_STYLES_BRANCH_ID ||
      baseId.startsWith('musica-estilo-')
    ) {
      if (baseId === 'musica-estilo-rock') {
        genres.add('Rock');
      } else if (baseId === 'musica-estilo-clasica') {
        genres.add('Clásica');
      } else if (baseId === 'musica-estilo-rap') {
        genres.add('Rap');
      } else if (
        baseId === MUSIC_STYLE_ALL_ID ||
        baseId === MUSIC_STYLES_BRANCH_ID
      ) {
        genres.add('Rock');
        genres.add('Clásica');
        genres.add('Rap');
      }
      continue;
    }

    // 2. Instrumentos y especialidades -> InstrumentType compatibles con `public.instrument_type`
    if (baseId === 'musica-piano' || baseId === 'musica-sintetizadores') {
      instruments.add('Piano');
    } else if (
      baseId === 'musica-guitarra' ||
      baseId === 'musica-acustica-jam'
    ) {
      instruments.add('Guitarra');
    } else if (baseId === 'musica-percusion' || baseId === 'musica-bateria') {
      instruments.add('Batería');
    } else if (
      baseId === 'musica-voz' ||
      baseId === 'musica-canto-coro' ||
      baseId === 'musica-canto-solista' ||
      baseId === 'musica-coro' ||
      baseId === 'musica-rap-freestyle'
    ) {
      instruments.add('Cantante');
    } else if (baseId === 'musica-bajo') {
      instruments.add('Bajo');
    } else if (
      baseId === 'musica-saxofon' ||
      baseId === 'musica-otros' ||
      baseId === MUSIC_INSTRUMENTS_BRANCH_ID ||
      baseId === MUSIC_BRANCH_ID
    ) {
      instruments.add('Otro');
    } else if (
      baseId === 'musica-produccion-mezcla' ||
      baseId === 'musica-produccion-musical' ||
      baseId === 'musica-mezcla-mastering' ||
      baseId === 'musica-dj' ||
      baseId.startsWith('musica-dj-')
    ) {
      instruments.add('Mesa de mezclas');
    } else {
      instruments.add('Otro');
    }
  }

  const level: SkillLevel | null =
    highestLevelRank === 4
      ? 'Profesional'
      : highestLevelRank === 3
        ? 'Avanzado'
        : highestLevelRank === 2
          ? 'Intermedio'
          : highestLevelRank === 1
            ? 'Principiante'
            : null;

  return {
    instruments: Array.from(instruments),
    genres: Array.from(genres),
    level,
  };
}

/**
 * Convierte instrumentos, nivel y (opcionalmente) géneros heredados en selecciones
 * estructuradas del catálogo actual para mantener compatibilidad con perfiles antiguos.
 */
export function buildLegacyDisciplinesFromInstruments(
  instruments: readonly InstrumentType[],
  level: SkillLevel | null,
  genres: readonly GenreType[] = []
): DisciplineSelection[] {
  const rawSelections: Array<{ id: string; level: string | null }> = [];

  if (Array.isArray(instruments) && instruments.length > 0) {
    const normalizedInstrumentLevel =
      level === 'Profesional' || level === 'Avanzado'
        ? 'Avanzado/Profesional'
        : level === 'Principiante' || level === 'Intermedio'
          ? level
          : 'Intermedio';

    for (const inst of instruments) {
      switch (inst) {
        case 'Piano':
          rawSelections.push({
            id: 'musica-piano',
            level: normalizedInstrumentLevel,
          });
          break;
        case 'Guitarra':
          rawSelections.push({
            id: 'musica-guitarra',
            level: normalizedInstrumentLevel,
          });
          break;
        case 'Batería':
          rawSelections.push({
            id: 'musica-percusion',
            level: normalizedInstrumentLevel,
          });
          break;
        case 'Cantante':
          rawSelections.push({
            id: 'musica-voz',
            level: normalizedInstrumentLevel,
          });
          break;
        case 'Bajo':
          rawSelections.push({
            id: 'musica-bajo',
            level: normalizedInstrumentLevel,
          });
          break;
        case 'Mesa de mezclas':
        case 'Otro':
        default:
          rawSelections.push({
            id: 'musica-otros',
            level: normalizedInstrumentLevel,
          });
          break;
      }
    }
  }

  if (Array.isArray(genres) && genres.length > 0) {
    for (const genre of genres) {
      if (genre === 'Rock') {
        rawSelections.push({ id: 'musica-estilo-rock', level: null });
      } else if (genre === 'Clásica') {
        rawSelections.push({ id: 'musica-estilo-clasica', level: null });
      } else if (genre === 'Rap') {
        rawSelections.push({ id: 'musica-estilo-rap', level: null });
      }
    }
  }

  if (rawSelections.length === 0) return [];
  return normalizeDisciplineSelections(rawSelections, 'profile');
}

export interface DiscoveryProfileReadiness {
  hasOwnDisciplines: boolean;
  hasSeekingDisciplines: boolean;
  hasCity: boolean;
  missingOwnDisciplines: boolean;
  missingSeekingDisciplines: boolean;
  missingCity: boolean;
  isReady: boolean;
}

/**
 * Evalúa el estado detallado de preparación de un perfil para el descubrimiento:
 * - En modo de compatibilidad mutua (`browseAllUsers` en `false`), requiere al menos un elemento
 *   en `disciplines_profile` (o `instruments` legacy), al menos una preferencia en `seeking_disciplines`
 *   y `city_id` cuando no se explora en modo "Toda España".
 * - En modo abierto "Ver a todo el mundo" (`browseAllUsers: true`), solo requiere ubicación si
 *   `allowWithoutCity` es `false`, sin exigir disciplinas en "Mi perfil" ni en "Qué busco".
 */
export function getDiscoveryProfileReadiness(
  profile: UserProfile | null | undefined,
  options?: { allowWithoutCity?: boolean; browseAllUsers?: boolean }
): DiscoveryProfileReadiness {
  const browseAllUsers = Boolean(options?.browseAllUsers);

  if (!profile) {
    const missingCity = !options?.allowWithoutCity;
    return {
      hasOwnDisciplines: false,
      hasSeekingDisciplines: false,
      hasCity: false,
      missingOwnDisciplines: true,
      missingSeekingDisciplines: true,
      missingCity,
      isReady: browseAllUsers && !missingCity,
    };
  }

  const hasOwnDisciplines =
    (Array.isArray(profile.disciplines_profile) &&
      profile.disciplines_profile.length > 0) ||
    (Array.isArray(profile.instruments) && profile.instruments.length > 0);

  const hasSeekingDisciplines =
    Array.isArray(profile.seeking_disciplines) &&
    profile.seeking_disciplines.length > 0;

  const hasCity = profile.city_id !== null && profile.city_id !== undefined;
  const missingCity = !options?.allowWithoutCity && !hasCity;

  return {
    hasOwnDisciplines,
    hasSeekingDisciplines,
    hasCity,
    missingOwnDisciplines: !hasOwnDisciplines,
    missingSeekingDisciplines: !hasSeekingDisciplines,
    missingCity,
    isReady: browseAllUsers
      ? !missingCity
      : hasOwnDisciplines && hasSeekingDisciplines && !missingCity,
  };
}

export function normalizeComparableLevel(
  level: string | null | undefined
): string | null {
  if (!level) return null;
  const trimmed = level.trim();
  if (!trimmed) return null;
  if (trimmed === 'Profesional' || trimmed === 'Avanzado/Profesional') {
    return 'Avanzado/Profesional';
  }
  return trimmed;
}

/**
 * Obtiene las disciplinas efectivas de un candidato (usando `disciplines_profile` si existe
 * o derivándolas de sus instrumentos legacy para no perder compatibilidad).
 */
export function getEffectiveCandidateDisciplines(
  candidate: Pick<
    DiscoveryFeedItem,
    'disciplines_profile' | 'instruments' | 'level'
  >
): DisciplineSelection[] {
  if (
    Array.isArray(candidate.disciplines_profile) &&
    candidate.disciplines_profile.length > 0
  ) {
    return candidate.disciplines_profile;
  }
  return buildLegacyDisciplinesFromInstruments(
    candidate.instruments,
    candidate.level
  );
}

/**
 * Evalúa si una disciplina de perfil cumple un criterio de búsqueda
 * soportando coincidencia exacta, comodines de rama (`any-<branchId>`),
 * la opción explícita `Todos` en Estilos musicales y niveles diferenciados
 * (`Avanzado` y `Avanzado/Profesional`).
 */
export function matchesDisciplineCriterion(
  candidateDiscipline: DisciplineSelection,
  criterion: DisciplineSelection
): boolean {
  const candId = candidateDiscipline.id;
  const critId = criterion.id;

  let idMatches = candId === critId;

  if (!idMatches) {
    const critWildcardBranchId = getWildcardBranchId(critId);
    if (critWildcardBranchId) {
      idMatches =
        countSelectionsInBranch(critWildcardBranchId, new Set([candId])) > 0;
    }
  }

  if (!idMatches) {
    const candWildcardBranchId = getWildcardBranchId(candId);
    if (candWildcardBranchId) {
      idMatches =
        countSelectionsInBranch(candWildcardBranchId, new Set([critId])) > 0;
    }
  }

  if (!idMatches) return false;

  const critLevel = normalizeComparableLevel(criterion.level);
  if (!critLevel || critLevel === 'Cualquiera') {
    return true;
  }

  const candLevel = normalizeComparableLevel(candidateDiscipline.level);
  if (!candLevel) {
    return false;
  }

  if (candLevel === critLevel) {
    return true;
  }

  // Equivalencia del nivel superior al comparar datos legacy ('Avanzado') con instrumentos ('Avanzado/Profesional')
  const isTopTier = (lvl: string): boolean =>
    lvl === 'Avanzado' || lvl === 'Avanzado/Profesional';
  return isTopTier(candLevel) && isTopTier(critLevel);
}

/**
 * Evalúa la compatibilidad mutua en ambas direcciones entre dos perfiles:
 * A busca algo que B ofrece en `disciplines_profile` Y B busca algo que A ofrece.
 */
export function matchesMutualDisciplines(
  profileA: Pick<
    UserProfile,
    'disciplines_profile' | 'seeking_disciplines' | 'instruments' | 'level'
  >,
  profileB: Pick<
    UserProfile,
    'disciplines_profile' | 'seeking_disciplines' | 'instruments' | 'level'
  >
): boolean {
  const ownA = getEffectiveCandidateDisciplines(profileA);
  const ownB = getEffectiveCandidateDisciplines(profileB);
  const seekingA = normalizeDisciplineSelections(
    profileA.seeking_disciplines ?? [],
    'seeking'
  );
  const seekingB = normalizeDisciplineSelections(
    profileB.seeking_disciplines ?? [],
    'seeking'
  );

  if (
    ownA.length === 0 ||
    ownB.length === 0 ||
    seekingA.length === 0 ||
    seekingB.length === 0
  ) {
    return false;
  }

  const aMatchesB = seekingA.some((criterion) =>
    ownB.some((candDisc) => matchesDisciplineCriterion(candDisc, criterion))
  );
  if (!aMatchesB) return false;

  const bMatchesA = seekingB.some((criterion) =>
    ownA.some((candDisc) => matchesDisciplineCriterion(candDisc, criterion))
  );
  return bMatchesA;
}

/**
 * Formatea un resumen corto de las disciplinas de un perfil (o sus instrumentos heredados
 * si aún no usa la taxonomía ampliada) para cabeceras, listas de Straiks y celebraciones.
 */
export function formatProfileDisciplinesSummary(
  source:
    | Pick<UserProfile, 'disciplines_profile' | 'instruments' | 'level'>
    | Pick<DiscoveryFeedItem, 'disciplines_profile' | 'instruments' | 'level'>
    | Pick<MatchPartner, 'disciplines_profile' | 'instruments' | 'level'>
    | null
    | undefined,
  maxItems = 2,
  options?: { includeLevel?: boolean; separator?: string }
): string {
  if (!source) return '';
  const separator = options?.separator ?? ' · ';
  const includeLevel = options?.includeLevel ?? false;

  const structured =
    Array.isArray(source.disciplines_profile) &&
    source.disciplines_profile.length > 0
      ? normalizeDisciplineSelections(source.disciplines_profile, 'profile')
      : [];

  if (structured.length > 0) {
    const visible = structured.slice(0, maxItems).map((item) => {
      const base = item.icon ? `${item.icon} ${item.label}` : item.label;
      return includeLevel && item.level ? `${base} (${item.level})` : base;
    });
    const extra = structured.length - visible.length;
    return extra > 0
      ? `${visible.join(separator)}${separator}+${extra}`
      : visible.join(separator);
  }

  if (Array.isArray(source.instruments) && source.instruments.length > 0) {
    const visible = source.instruments.slice(0, maxItems);
    const extra = source.instruments.length - visible.length;
    return extra > 0
      ? `${visible.join(separator)}${separator}+${extra}`
      : visible.join(separator);
  }

  return '';
}

/**
 * Devuelve las disciplinas en las que coinciden dos perfiles (ya sea por disciplinas
 * compartidas en "Mi perfil" o por coincidencia con "Qué busco").
 */
export function getSharedDisciplineHighlights(
  currentProfile:
    | Pick<
        UserProfile,
        'disciplines_profile' | 'seeking_disciplines' | 'instruments' | 'level'
      >
    | null
    | undefined,
  partner:
    | Pick<
        MatchPartner,
        'disciplines_profile' | 'seeking_disciplines' | 'instruments' | 'level'
      >
    | null
    | undefined,
  maxItems = 4
): DisciplineSelection[] {
  if (!currentProfile || !partner) return [];

  const partnerDisciplines = getEffectiveCandidateDisciplines(partner);
  if (partnerDisciplines.length === 0) return [];

  const myOwn = getEffectiveCandidateDisciplines(currentProfile);
  const mySeeking = Array.isArray(currentProfile.seeking_disciplines)
    ? normalizeDisciplineSelections(currentProfile.seeking_disciplines, 'seeking')
    : [];

  const myCriteria: DisciplineSelection[] = [
    ...mySeeking,
    ...myOwn.map((item) => ({ ...item, level: item.level ? 'Cualquiera' : null })),
  ];

  if (myCriteria.length === 0) return [];

  const matched: DisciplineSelection[] = [];
  const seenIds = new Set<string>();

  for (const partnerDisc of partnerDisciplines) {
    if (seenIds.has(partnerDisc.id)) continue;
    const hasMatch = myCriteria.some((criterion) =>
      matchesDisciplineCriterion(partnerDisc, criterion)
    );
    if (hasMatch) {
      seenIds.add(partnerDisc.id);
      matched.push(partnerDisc);
      if (matched.length >= maxItems) break;
    }
  }

  return matched;
}

/**
 * Extrae de forma segura un mensaje legible desde cualquier excepción capturada.
 */
export function getErrorMessage(
  error: unknown,
  fallback = 'Error desconocido'
): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string' &&
    (error as { message: string }).message.trim().length > 0
  ) {
    return (error as { message: string }).message;
  }
  if (typeof error === 'string' && error.trim().length > 0) {
    return error;
  }
  return fallback;
}

/**
 * Normaliza un registro de perfil garantizando arrays tipados para instrumentos, géneros, multimedia
 * y recompensas permanentes desbloqueables del Straik.
 */
export function normalizeUserProfile(raw: UserProfile): UserProfile {
  return {
    ...raw,
    instruments: Array.isArray(raw.instruments) ? raw.instruments : [],
    genres: Array.isArray(raw.genres) ? raw.genres : [],
    media_urls: Array.isArray(raw.media_urls) ? raw.media_urls : [],
    favorite_photo_url: sanitizeSafeHttpUrl(raw.favorite_photo_url),
    proud_photo_url: sanitizeSafeHttpUrl(raw.proud_photo_url),
    proud_photo_caption:
      typeof raw.proud_photo_caption === 'string' &&
      raw.proud_photo_caption.trim()
        ? raw.proud_photo_caption.trim()
        : null,
    favorite_cultural_work: normalizeCulturalWork(raw.favorite_cultural_work),
    external_contacts: normalizeExternalContacts(raw.external_contacts),
    disciplines_profile: normalizeDisciplineSelections(
      raw.disciplines_profile,
      'profile'
    ),
    seeking_disciplines: normalizeDisciplineSelections(
      raw.seeking_disciplines,
      'seeking'
    ),
    last_active_at:
      typeof raw.last_active_at === 'string' ? raw.last_active_at : null,
  };
}

/**
 * Normaliza una fila devuelta por el RPC `get_discovery_feed` de Supabase.
 * No expone `seeking_disciplines` (se usa solo internamente en servidor para afinidad).
 */
export function normalizeDiscoveryFeedRow(
  row: DiscoveryFeedRpcRow
): DiscoveryFeedItem {
  const parsedDistance =
    row.distance_km === null || row.distance_km === undefined
      ? null
      : Number(row.distance_km);

  return {
    id: String(row.id),
    full_name: row.full_name || 'Perfil',
    bio: row.bio || '',
    level: row.level || null,
    city_id: typeof row.city_id === 'number' ? row.city_id : null,
    city_name: row.city_name || null,
    province: row.province ?? null,
    instruments: Array.isArray(row.instruments) ? row.instruments : [],
    genres: Array.isArray(row.genres) ? row.genres : [],
    media_urls: Array.isArray(row.media_urls) ? row.media_urls : [],
    disciplines_profile: normalizeDisciplineSelections(
      row.disciplines_profile,
      'profile'
    ),
    distance_km:
      parsedDistance !== null && Number.isFinite(parsedDistance)
        ? parsedDistance
        : null,
  };
}

/**
 * Construye un objeto `MatchPartner` consistente a partir de un `UserProfile` o `DiscoveryFeedItem`.
 */
export function buildMatchPartner(
  source: UserProfile | DiscoveryFeedItem
): MatchPartner {
  const cityName =
    'city_name' in source && source.city_name
      ? source.city_name
      : 'cities_spain' in source && source.cities_spain?.name
        ? source.cities_spain.name
        : 'España';

  const distanceKm =
    'distance_km' in source && typeof source.distance_km === 'number'
      ? source.distance_km
      : null;

  const favoritePhotoUrl =
    'favorite_photo_url' in source ? source.favorite_photo_url ?? null : null;
  const proudPhotoUrl =
    'proud_photo_url' in source ? source.proud_photo_url ?? null : null;
  const proudPhotoCaption =
    'proud_photo_caption' in source ? source.proud_photo_caption ?? null : null;
  const favoriteCulturalWork =
    'favorite_cultural_work' in source
      ? normalizeCulturalWork(source.favorite_cultural_work)
      : null;
  const externalContacts =
    'external_contacts' in source
      ? normalizeExternalContacts(source.external_contacts)
      : null;
  const disciplinesProfile =
    'disciplines_profile' in source
      ? normalizeDisciplineSelections(source.disciplines_profile, 'profile')
      : [];
  const seekingDisciplines =
    'seeking_disciplines' in source
      ? normalizeDisciplineSelections(source.seeking_disciplines, 'seeking')
      : [];

  const lastActiveAt =
    'last_active_at' in source && typeof source.last_active_at === 'string'
      ? source.last_active_at
      : null;

  return {
    id: source.id,
    full_name: source.full_name || 'Perfil',
    bio: source.bio || '',
    level: source.level || null,
    city_id: source.city_id ?? null,
    city_name: cityName,
    instruments: Array.isArray(source.instruments) ? source.instruments : [],
    genres: Array.isArray(source.genres) ? source.genres : [],
    media_urls: Array.isArray(source.media_urls) ? source.media_urls : [],
    favorite_photo_url: favoritePhotoUrl,
    proud_photo_url: proudPhotoUrl,
    proud_photo_caption: proudPhotoCaption,
    favorite_cultural_work: favoriteCulturalWork,
    external_contacts: externalContacts,
    disciplines_profile: disciplinesProfile,
    seeking_disciplines: seekingDisciplines,
    last_active_at: lastActiveAt,
    ...(distanceKm !== undefined ? { distance_km: distanceKm } : {}),
  };
}

/**
 * Construye un `MatchRecord` hidratado a partir de una fila de `matches` y el perfil del compañero.
 */
export function buildMatchRecord(
  row: SupabaseMatchRow,
  partnerSource: UserProfile | DiscoveryFeedItem
): MatchRecord {
  return {
    id: row.id,
    user1_id: row.user1_id,
    user2_id: row.user2_id,
    created_at: row.created_at,
    partner: buildMatchPartner(partnerSource),
  };
}

/**
 * Construye un `MatchRecord` a partir de una fila devuelta por la RPC paginada
 * `get_own_matches_paginated` (1 sola ida y vuelta a PostgreSQL).
 */
export function buildMatchRecordFromPaginatedRow(
  row: PaginatedMatchRpcRow
): MatchRecord {
  return {
    id: String(row.match_id),
    user1_id: String(row.user1_id),
    user2_id: String(row.user2_id),
    created_at: String(row.created_at),
    partner: {
      id: String(row.partner_id),
      full_name: row.partner_full_name || 'Perfil',
      bio: row.partner_bio || '',
      level: row.partner_level || null,
      city_id: typeof row.partner_city_id === 'number' ? row.partner_city_id : null,
      city_name: row.partner_city_name || 'España',
      instruments: Array.isArray(row.partner_instruments)
        ? row.partner_instruments
        : [],
      genres: Array.isArray(row.partner_genres) ? row.partner_genres : [],
      media_urls: Array.isArray(row.partner_media_urls)
        ? row.partner_media_urls
        : [],
      favorite_photo_url: null,
      proud_photo_url: null,
      proud_photo_caption: null,
      favorite_cultural_work: null,
      external_contacts: null,
      disciplines_profile: normalizeDisciplineSelections(
        row.partner_disciplines_profile,
        'profile'
      ),
      seeking_disciplines: [],
      last_active_at:
        typeof row.partner_last_active_at === 'string'
          ? row.partner_last_active_at
          : null,
      distance_km: null,
    },
  };
}

/**
 * Calcula la distancia lineal Haversine en kilómetros entre dos municipios españoles.
 */
export function calculateHaversineDistanceKm(
  cityA?: CitySpain,
  cityB?: CitySpain
): number {
  if (!cityA || !cityB) return 0.0;

  const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
  const dLat = toRadians(cityB.latitude - cityA.latitude);
  const dLon = toRadians(cityB.longitude - cityA.longitude);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(cityA.latitude)) *
      Math.cos(toRadians(cityB.latitude)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.asin(Math.sqrt(a));
  return Math.round(EARTH_RADIUS_KM * c * 10) / 10;
}

/**
 * Obtiene la URL de la primera imagen disponible en una colección multimedia.
 */
export function getPrimaryImageUrl(
  mediaUrls?: readonly MediaItem[] | null
): string | undefined {
  if (!Array.isArray(mediaUrls)) return undefined;
  return mediaUrls.find((item) => item.type === 'image')?.url;
}

/**
 * Determina el tipo de archivo multimedia según su MIME type.
 */
export function resolveMediaTypeFromMime(mimeType: string): MediaType {
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'image';
}

/**
 * Formatea la etiqueta legible de un municipio y su provincia.
 */
export function formatCityLabel(
  city: Pick<CitySpain, 'name' | 'province'>
): string {
  return `${city.name} (${city.province})`;
}

/**
 * Extrae la ruta relativa dentro de un bucket de Supabase Storage verificando que pertenezca al usuario.
 */
export function extractStorageRelativePath(
  publicUrl: string,
  userId: string,
  bucketName = 'profile-media'
): string | null {
  const marker = `/${bucketName}/`;
  const markerIndex = publicUrl.indexOf(marker);
  if (markerIndex === -1) return null;

  const rawSuffix = publicUrl
    .substring(markerIndex + marker.length)
    .split(/[?#]/)[0];
  if (!rawSuffix) return null;

  const relativePath = decodeURIComponent(rawSuffix);
  return relativePath.startsWith(`${userId}/`) ? relativePath : null;
}
