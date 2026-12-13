import {
  CULTURAL_WORK_CATEGORIES,
  CategorySelectorMode,
  CitySpain,
  CulturalWorkCategory,
  CulturalWorkInfo,
  DISCIPLINE_LEVELS_PROFILE,
  DISCIPLINE_LEVELS_SEARCH,
  DisciplineLevelSearch,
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
  MusicianProfile,
  ProfileDisciplineState,
  SkillLevel,
  SupabaseMatchRow,
} from '../types/models';
import {
  countSelectionsInBranch,
  getBranchIdFromAnyId,
  resolveDisciplineDisplay,
} from '../data/categoriesCatalog';

const EARTH_RADIUS_KM = 6371.0;
const PROFILE_UNLOCKABLES_STORAGE_PREFIX = 'straik_profile_unlockables_v1:';
const PROFILE_DISCIPLINES_STORAGE_PREFIX = 'straik_profile_disciplines_v1:';

export interface ProfileUnlockablesSnapshot {
  favorite_photo_url: string | null;
  proud_photo_url: string | null;
  proud_photo_caption: string | null;
  favorite_cultural_work: CulturalWorkInfo | null;
  external_contacts?: ExternalContactLinks | null;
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

function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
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

export function readLocalProfileUnlockables(
  userId: string
): ProfileUnlockablesSnapshot | null {
  try {
    const raw = window.localStorage.getItem(
      `${PROFILE_UNLOCKABLES_STORAGE_PREFIX}${userId}`
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ProfileUnlockablesSnapshot>;
    return {
      favorite_photo_url:
        typeof parsed.favorite_photo_url === 'string' &&
        parsed.favorite_photo_url.trim()
          ? parsed.favorite_photo_url.trim()
          : null,
      proud_photo_url:
        typeof parsed.proud_photo_url === 'string' &&
        parsed.proud_photo_url.trim()
          ? parsed.proud_photo_url.trim()
          : null,
      proud_photo_caption:
        typeof parsed.proud_photo_caption === 'string' &&
        parsed.proud_photo_caption.trim()
          ? parsed.proud_photo_caption.trim()
          : null,
      favorite_cultural_work: normalizeCulturalWork(
        parsed.favorite_cultural_work
      ),
      external_contacts: normalizeExternalContacts(parsed.external_contacts),
    };
  } catch {
    return null;
  }
}

export function writeLocalProfileUnlockables(
  userId: string,
  snapshot: ProfileUnlockablesSnapshot
): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      `${PROFILE_UNLOCKABLES_STORAGE_PREFIX}${userId}`,
      JSON.stringify(snapshot)
    );
  } catch {
    // Ignorar límites de almacenamiento local
  }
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
  const icon =
    resolved?.icon ??
    (typeof candidate.icon === 'string' && candidate.icon.trim()
      ? candidate.icon.trim().slice(0, 12)
      : '✨');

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

  let normalizedLevel: string | null;
  if (resolved?.noLevel) {
    normalizedLevel = null;
  } else {
    const allowedLevels: readonly string[] =
      mode === 'seeking'
        ? DISCIPLINE_LEVELS_SEARCH
        : DISCIPLINE_LEVELS_PROFILE;
    const rawLevel =
      typeof candidate.level === 'string' ? candidate.level.trim() : null;

    if (rawLevel && allowedLevels.includes(rawLevel)) {
      normalizedLevel = rawLevel;
    } else if (rawLevel === 'Profesional') {
      normalizedLevel = 'Avanzado';
    } else if (rawLevel === null && !resolved) {
      normalizedLevel = null;
    } else {
      normalizedLevel = mode === 'seeking' ? 'Cualquiera' : 'Intermedio';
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

export function readLocalProfileDisciplines(
  userId: string
): ProfileDisciplineState | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(
      `${PROFILE_DISCIPLINES_STORAGE_PREFIX}${userId}`
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ProfileDisciplineState>;
    return {
      ownDisciplines: normalizeDisciplineSelections(
        parsed.ownDisciplines,
        'profile'
      ),
      seekingDisciplines: normalizeDisciplineSelections(
        parsed.seekingDisciplines,
        'seeking'
      ),
    };
  } catch {
    return null;
  }
}

export function writeLocalProfileDisciplines(
  userId: string,
  state: ProfileDisciplineState
): void {
  try {
    if (typeof window === 'undefined') return;
    const sanitized: ProfileDisciplineState = {
      ownDisciplines: normalizeDisciplineSelections(
        state.ownDisciplines,
        'profile'
      ),
      seekingDisciplines: normalizeDisciplineSelections(
        state.seekingDisciplines,
        'seeking'
      ),
    };
    window.localStorage.setItem(
      `${PROFILE_DISCIPLINES_STORAGE_PREFIX}${userId}`,
      JSON.stringify(sanitized)
    );
  } catch {
    // Ignorar límites de almacenamiento local
  }
}

/**
 * Deriva instrumentos y nivel musicales heredados compatibles con las columnas legacy
 * a partir de las disciplinas propias seleccionadas.
 */
export function deriveLegacyMusicFieldsFromDisciplines(
  ownDisciplines: readonly DisciplineSelection[]
): { instruments: InstrumentType[]; level: SkillLevel | null } {
  const instruments = new Set<InstrumentType>();
  let highestLevelRank = 0;

  const rankOfLevel = (level: string | null): number => {
    if (level === 'Avanzado' || level === 'Profesional') return 3;
    if (level === 'Intermedio') return 2;
    if (level === 'Principiante') return 1;
    return 0;
  };

  for (const selection of ownDisciplines) {
    const baseId = getBranchIdFromAnyId(selection.id) ?? selection.id;
    const isMusic = baseId === 'musica' || baseId.startsWith('musica-');
    if (!isMusic) continue;

    highestLevelRank = Math.max(highestLevelRank, rankOfLevel(selection.level));

    if (baseId === 'musica-guitarra' || baseId === 'musica-acustica-jam') {
      instruments.add('Guitarra');
    } else if (baseId === 'musica-bajo') {
      instruments.add('Bajo');
    } else if (baseId === 'musica-bateria') {
      instruments.add('Batería');
    } else if (
      baseId === 'musica-piano' ||
      baseId === 'musica-sintetizadores'
    ) {
      instruments.add('Piano');
    } else if (
      baseId === 'musica-canto-coro' ||
      baseId === 'musica-canto-solista' ||
      baseId === 'musica-coro' ||
      baseId === 'musica-rap-freestyle'
    ) {
      instruments.add('Cantante');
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
    highestLevelRank === 3
      ? 'Avanzado'
      : highestLevelRank === 2
        ? 'Intermedio'
        : highestLevelRank === 1
          ? 'Principiante'
          : null;

  return {
    instruments: Array.from(instruments),
    level,
  };
}

/**
 * Convierte instrumentos y nivel heredados en selecciones estructuradas del catálogo
 * para mantener compatibilidad con perfiles creados antes de la taxonomía ampliada.
 */
export function buildLegacyDisciplinesFromInstruments(
  instruments: readonly InstrumentType[],
  level: SkillLevel | null
): DisciplineSelection[] {
  if (!Array.isArray(instruments) || instruments.length === 0) return [];

  const normalizedLevel =
    level === 'Profesional'
      ? 'Avanzado'
      : level === 'Principiante' ||
          level === 'Intermedio' ||
          level === 'Avanzado'
        ? level
        : 'Intermedio';

  const mappedIds: string[] = instruments.map((inst) => {
    switch (inst) {
      case 'Guitarra':
        return 'musica-guitarra';
      case 'Bajo':
        return 'musica-bajo';
      case 'Batería':
        return 'musica-bateria';
      case 'Piano':
        return 'musica-piano';
      case 'Cantante':
        return 'musica-canto-solista';
      case 'Mesa de mezclas':
        return 'musica-produccion-musical';
      default:
        return 'any-musica';
    }
  });

  return normalizeDisciplineSelections(
    mappedIds.map((id) => ({
      id,
      level: normalizedLevel,
    })),
    'profile'
  );
}

/**
 * Comprueba si un perfil cumple el requisito mínimo para explorar:
 * ciudad configurada y al menos una disciplina (incluyendo "Solo quedar") o instrumento legacy.
 */
export function isDiscoveryProfileReady(
  profile: MusicianProfile | null | undefined
): boolean {
  if (!profile || profile.city_id === null) return false;
  const hasDisciplines =
    Array.isArray(profile.disciplines_profile) &&
    profile.disciplines_profile.length > 0;
  const hasInstruments =
    Array.isArray(profile.instruments) && profile.instruments.length > 0;
  return hasDisciplines || hasInstruments;
}

function normalizeComparableLevel(level: string | null | undefined): string | null {
  if (!level) return null;
  const trimmed = level.trim();
  if (!trimmed) return null;
  if (trimmed === 'Profesional') return 'Avanzado';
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
 * soportando coincidencia exacta, comodines de rama (`any-<branchId>`) y nivel.
 */
export function matchesDisciplineCriterion(
  candidateDiscipline: DisciplineSelection,
  criterion: DisciplineSelection
): boolean {
  const candId = candidateDiscipline.id;
  const critId = criterion.id;

  let idMatches = candId === critId;

  if (!idMatches) {
    const critBranchId = getBranchIdFromAnyId(critId);
    if (critBranchId) {
      idMatches =
        countSelectionsInBranch(critBranchId, new Set([candId])) > 0;
    }
  }

  if (!idMatches) {
    const candBranchId = getBranchIdFromAnyId(candId);
    if (candBranchId) {
      idMatches =
        countSelectionsInBranch(candBranchId, new Set([critId])) > 0;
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

  return candLevel === critLevel;
}

/**
 * Calcula cuántas preferencias de búsqueda ("Qué busco") coinciden con un candidato.
 */
export function computeDisciplineAffinityScore(
  candidate: Pick<
    DiscoveryFeedItem,
    'disciplines_profile' | 'instruments' | 'level'
  >,
  seekingCriteria: readonly DisciplineSelection[]
): number {
  if (!Array.isArray(seekingCriteria) || seekingCriteria.length === 0) {
    return 0;
  }
  const effectiveDisciplines = getEffectiveCandidateDisciplines(candidate);
  if (effectiveDisciplines.length === 0) return 0;

  let matches = 0;
  for (const criterion of seekingCriteria) {
    if (
      effectiveDisciplines.some((candDisc) =>
        matchesDisciplineCriterion(candDisc, criterion)
      )
    ) {
      matches += 1;
    }
  }
  return matches;
}

/**
 * Prioriza candidatos según afinidad con `seekingCriteria` conservando el orden por cercanía.
 */
export function sortCandidatesBySeekingAffinity(
  items: DiscoveryFeedItem[],
  seekingCriteria: readonly DisciplineSelection[]
): DiscoveryFeedItem[] {
  if (!Array.isArray(seekingCriteria) || seekingCriteria.length === 0) {
    return items;
  }

  return [...items].sort((a, b) => {
    const scoreA = computeDisciplineAffinityScore(a, seekingCriteria);
    const scoreB = computeDisciplineAffinityScore(b, seekingCriteria);
    if (scoreB !== scoreA) return scoreB - scoreA;
    if (a.distance_km !== b.distance_km) return a.distance_km - b.distance_km;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Formatea un resumen corto de las disciplinas de un perfil (o sus instrumentos heredados
 * si aún no usa la taxonomía ampliada) para cabeceras, listas de Straiks y celebraciones.
 */
export function formatProfileDisciplinesSummary(
  source:
    | Pick<MusicianProfile, 'disciplines_profile' | 'instruments' | 'level'>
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
      const base = `${item.icon} ${item.label}`;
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
        MusicianProfile,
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
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message;
  }
  return String(error ?? 'Error desconocido');
}

/**
 * Normaliza un registro de perfil garantizando arrays tipados para instrumentos, géneros, multimedia
 * y recompensas permanentes desbloqueables del Straik.
 */
export function normalizeMusicianProfile(
  raw: MusicianProfile
): MusicianProfile {
  const hasRemoteUnlockableColumns =
    'favorite_photo_url' in raw ||
    'proud_photo_url' in raw ||
    'favorite_cultural_work' in raw;
  const hasRemoteExternalContactsColumn = 'external_contacts' in raw;
  const hasRemoteDisciplinesProfileColumn = 'disciplines_profile' in raw;
  const hasRemoteSeekingDisciplinesColumn = 'seeking_disciplines' in raw;

  const localFallback =
    !hasRemoteUnlockableColumns || !hasRemoteExternalContactsColumn
      ? readLocalProfileUnlockables(raw.id)
      : null;

  const localDisciplinesFallback =
    !hasRemoteDisciplinesProfileColumn || !hasRemoteSeekingDisciplinesColumn
      ? readLocalProfileDisciplines(raw.id)
      : null;

  const favoritePhotoUrl =
    typeof raw.favorite_photo_url === 'string' && raw.favorite_photo_url.trim()
      ? raw.favorite_photo_url.trim()
      : !hasRemoteUnlockableColumns
        ? localFallback?.favorite_photo_url ?? null
        : null;

  const proudPhotoUrl =
    typeof raw.proud_photo_url === 'string' && raw.proud_photo_url.trim()
      ? raw.proud_photo_url.trim()
      : !hasRemoteUnlockableColumns
        ? localFallback?.proud_photo_url ?? null
        : null;

  const proudPhotoCaption =
    typeof raw.proud_photo_caption === 'string' &&
    raw.proud_photo_caption.trim()
      ? raw.proud_photo_caption.trim()
      : !hasRemoteUnlockableColumns
        ? localFallback?.proud_photo_caption ?? null
        : null;

  const favoriteCulturalWork =
    normalizeCulturalWork(raw.favorite_cultural_work) ??
    (!hasRemoteUnlockableColumns
      ? localFallback?.favorite_cultural_work ?? null
      : null);

  const externalContacts = hasRemoteExternalContactsColumn
    ? normalizeExternalContacts(raw.external_contacts)
    : normalizeExternalContacts(localFallback?.external_contacts);

  const disciplinesProfile = hasRemoteDisciplinesProfileColumn
    ? normalizeDisciplineSelections(raw.disciplines_profile, 'profile')
    : normalizeDisciplineSelections(
        localDisciplinesFallback?.ownDisciplines,
        'profile'
      );

  const seekingDisciplines = hasRemoteSeekingDisciplinesColumn
    ? normalizeDisciplineSelections(raw.seeking_disciplines, 'seeking')
    : normalizeDisciplineSelections(
        localDisciplinesFallback?.seekingDisciplines,
        'seeking'
      );

  return {
    ...raw,
    instruments: Array.isArray(raw.instruments) ? raw.instruments : [],
    genres: Array.isArray(raw.genres) ? raw.genres : [],
    media_urls: Array.isArray(raw.media_urls) ? raw.media_urls : [],
    favorite_photo_url: favoritePhotoUrl,
    proud_photo_url: proudPhotoUrl,
    proud_photo_caption: proudPhotoCaption,
    favorite_cultural_work: favoriteCulturalWork,
    external_contacts: externalContacts,
    disciplines_profile: disciplinesProfile,
    seeking_disciplines: seekingDisciplines,
  };
}

/**
 * Normaliza una fila devuelta por el RPC `get_discovery_feed` de Supabase.
 */
export function normalizeDiscoveryFeedRow(
  row: DiscoveryFeedRpcRow
): DiscoveryFeedItem {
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
    seeking_disciplines: normalizeDisciplineSelections(
      row.seeking_disciplines,
      'seeking'
    ),
    distance_km: Number(row.distance_km ?? 0),
  };
}

/**
 * Construye un objeto `MatchPartner` consistente a partir de un `MusicianProfile` o `DiscoveryFeedItem`.
 */
export function buildMatchPartner(
  source: MusicianProfile | DiscoveryFeedItem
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
      : undefined;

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
    ...(distanceKm !== undefined ? { distance_km: distanceKm } : {}),
  };
}

/**
 * Construye un `MatchRecord` hidratado a partir de una fila de `matches` y el perfil del compañero.
 */
export function buildMatchRecord(
  row: SupabaseMatchRow,
  partnerSource: MusicianProfile | DiscoveryFeedItem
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

  const relativePath = decodeURIComponent(
    publicUrl.substring(markerIndex + marker.length)
  );
  return relativePath.startsWith(`${userId}/`) ? relativePath : null;
}

/**
 * Filtra candidatos del discovery feed por intersección de disciplinas jerárquicas, nivel,
 * instrumentos y/o géneros seleccionados (respaldo compatible con RPC legacy y actualizado).
 */
export function filterDiscoveryCandidates(
  items: DiscoveryFeedItem[],
  selectedInstruments: readonly InstrumentType[],
  selectedGenres: readonly GenreType[],
  selectedDisciplines: readonly DisciplineSelection[] = [],
  selectedLevel: DisciplineLevelSearch | null = null
): DiscoveryFeedItem[] {
  const hasLevelFilter = Boolean(
    selectedLevel && selectedLevel !== 'Cualquiera'
  );

  if (
    selectedInstruments.length === 0 &&
    selectedGenres.length === 0 &&
    selectedDisciplines.length === 0 &&
    !hasLevelFilter
  ) {
    return items;
  }

  const normalizedLevelFilter = normalizeComparableLevel(selectedLevel);

  return items.filter((candidate) => {
    const effectiveDisciplines = getEffectiveCandidateDisciplines(candidate);

    const candidateInstruments =
      candidate.instruments.length > 0
        ? candidate.instruments
        : deriveLegacyMusicFieldsFromDisciplines(effectiveDisciplines)
            .instruments;

    const matchesInstruments =
      selectedInstruments.length === 0 ||
      candidateInstruments.some((inst) => selectedInstruments.includes(inst));

    const matchesGenres =
      selectedGenres.length === 0 ||
      candidate.genres.some((genre) => selectedGenres.includes(genre));

    const matchesDisciplines =
      selectedDisciplines.length === 0 ||
      selectedDisciplines.some((criterion) =>
        effectiveDisciplines.some((candDisc) =>
          matchesDisciplineCriterion(candDisc, criterion)
        )
      );

    const matchesLevel =
      !hasLevelFilter ||
      !normalizedLevelFilter ||
      normalizeComparableLevel(candidate.level) === normalizedLevelFilter ||
      effectiveDisciplines.some(
        (disc) => normalizeComparableLevel(disc.level) === normalizedLevelFilter
      );

    return (
      matchesInstruments &&
      matchesGenres &&
      matchesDisciplines &&
      matchesLevel
    );
  });
}

