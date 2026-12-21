export type SkillLevel =
  | 'Principiante'
  | 'Intermedio'
  | 'Avanzado'
  | 'Profesional';

export type MusicInstrumentLevelProfile =
  | 'Principiante'
  | 'Intermedio'
  | 'Avanzado/Profesional';

export type MusicInstrumentLevelSearch =
  | 'Cualquiera'
  | MusicInstrumentLevelProfile;

export type SportLevelProfile = 'Principiante' | 'Intermedio' | 'Avanzado';

export type SportLevelSearch = 'Cualquiera' | SportLevelProfile;

export type DisciplineLevelProfile =
  | 'Principiante'
  | 'Intermedio'
  | 'Avanzado'
  | 'Avanzado/Profesional';

export type DisciplineLevelSearch =
  | 'Cualquiera'
  | 'Principiante'
  | 'Intermedio'
  | 'Avanzado'
  | 'Avanzado/Profesional';

export type DisciplineLevel = DisciplineLevelProfile | DisciplineLevelSearch;

export type CategorySelectorMode = 'profile' | 'seeking';

export interface DisciplineSelection {
  id: string;
  label: string;
  icon: string;
  level: string | null;
  branchPath?: string[];
}

export interface ProfileDisciplineState {
  ownDisciplines: DisciplineSelection[];
  seekingDisciplines: DisciplineSelection[];
}

export type InstrumentType =
  | 'Cantante'
  | 'Guitarra'
  | 'Batería'
  | 'Bajo'
  | 'Piano'
  | 'Mesa de mezclas'
  | 'Otro';

export type GenreType =
  | 'Rock'
  | 'Clásica'
  | 'Reggaetón'
  | 'Rap'
  | 'Trap'
  | 'Indie'
  | 'Spiritual'
  | 'Folk';

export type SwipeDirection = 'like' | 'pass';

export type MediaType = 'image' | 'video' | 'audio';

export interface CitySpain {
  id: number;
  name: string;
  province: string;
  latitude: number;
  longitude: number;
}

export interface MediaItem {
  url: string;
  type: MediaType;
  name?: string;
  title?: string;
}

export type CulturalWorkCategory =
  | 'Canción'
  | 'Álbum'
  | 'Videojuego'
  | 'Película'
  | 'Serie'
  | 'Libro'
  | 'Otro';

export interface CulturalWorkInfo {
  category: CulturalWorkCategory;
  title: string;
  note?: string;
}

export interface ExternalContactLinks {
  instagram?: string;
  whatsapp?: string;
  telegram?: string;
  other_label?: string;
  other_value?: string;
}

export interface UserProfile {
  id: string;
  full_name: string | null;
  bio: string | null;
  level: SkillLevel | null;
  city_id: number | null;
  instruments: InstrumentType[];
  genres: GenreType[];
  media_urls: MediaItem[];
  favorite_photo_url?: string | null;
  proud_photo_url?: string | null;
  proud_photo_caption?: string | null;
  favorite_cultural_work?: CulturalWorkInfo | null;
  external_contacts?: ExternalContactLinks | null;
  disciplines_profile?: DisciplineSelection[];
  seeking_disciplines?: DisciplineSelection[];
  updated_at?: string;
  last_active_at?: string | null;
  cities_spain?: {
    id?: number;
    name: string;
    province: string;
    latitude?: number;
    longitude?: number;
  } | null;
}


export interface OwnPrivateProfileData {
  favorite_photo_url: string | null;
  proud_photo_url: string | null;
  proud_photo_caption: string | null;
  favorite_cultural_work: CulturalWorkInfo | null;
  external_contacts: ExternalContactLinks | null;
  seeking_disciplines: DisciplineSelection[];
}

export interface UnlockedPartnerProfileRewards {
  partner_id: string;
  favorite_photo_url: string | null;
  proud_photo_url: string | null;
  proud_photo_caption: string | null;
  favorite_cultural_work: CulturalWorkInfo | null;
  external_contacts: ExternalContactLinks | null;
}

export interface DiscoveryFeedRpcRow {
  id: string;
  full_name: string | null;
  bio: string | null;
  level: SkillLevel | null;
  city_id: number | null;
  city_name: string | null;
  province?: string | null;
  instruments: InstrumentType[] | null;
  genres: GenreType[] | null;
  media_urls: MediaItem[] | null;
  disciplines_profile?: DisciplineSelection[] | null;
  distance_km: number | string | null;
}

export interface DiscoveryFeedItem {
  id: string;
  full_name: string | null;
  bio: string | null;
  level: SkillLevel | null;
  city_id: number | null;
  city_name: string | null;
  province?: string | null;
  instruments: InstrumentType[];
  genres: GenreType[];
  media_urls: MediaItem[];
  disciplines_profile?: DisciplineSelection[];
  /** Solo presente en vista previa del propio perfil; nunca devuelto por el feed de terceros. */
  seeking_disciplines?: DisciplineSelection[];
  distance_km: number | null;
}

export interface SupabaseMatchRow {
  id: string;
  user1_id: string;
  user2_id: string;
  created_at: string;
}

export interface MatchPartner {
  id: string;
  full_name: string;
  bio: string;
  level: SkillLevel | null;
  city_id: number | null;
  city_name: string;
  instruments: InstrumentType[];
  genres: GenreType[];
  media_urls: MediaItem[];
  favorite_photo_url?: string | null;
  proud_photo_url?: string | null;
  proud_photo_caption?: string | null;
  favorite_cultural_work?: CulturalWorkInfo | null;
  external_contacts?: ExternalContactLinks | null;
  disciplines_profile?: DisciplineSelection[];
  seeking_disciplines?: DisciplineSelection[];
  distance_km?: number | null;
  last_active_at?: string | null;
}

export interface PaginatedMatchRpcRow {
  match_id: string;
  user1_id: string;
  user2_id: string;
  created_at: string;
  partner_id: string;
  partner_full_name: string | null;
  partner_bio: string | null;
  partner_level: SkillLevel | null;
  partner_city_id: number | null;
  partner_city_name: string | null;
  partner_province: string | null;
  partner_instruments: InstrumentType[] | null;
  partner_genres: GenreType[] | null;
  partner_media_urls: MediaItem[] | null;
  partner_disciplines_profile: DisciplineSelection[] | null;
  partner_updated_at?: string | null;
  partner_last_active_at?: string | null;
}

export interface MatchRecord extends SupabaseMatchRow {
  partner: MatchPartner;
}

export interface ProfileUpsertPayload {
  id: string;
  full_name: string;
  bio: string;
  level: SkillLevel | null;
  city_id: number | null;
  instruments: InstrumentType[];
  genres: GenreType[];
  media_urls: MediaItem[];
  favorite_photo_url?: string | null;
  proud_photo_url?: string | null;
  proud_photo_caption?: string | null;
  favorite_cultural_work?: CulturalWorkInfo | null;
  external_contacts?: ExternalContactLinks | null;
  disciplines_profile?: DisciplineSelection[];
  seeking_disciplines?: DisciplineSelection[];
  updated_at: string;
}

export interface SnackbarState {
  message: string;
  type: 'info' | 'error';
}

export interface UserBlockRow {
  id?: string;
  blocker_id: string;
  blocked_id: string;
  created_at?: string;
}

export interface BlockedUserSummary {
  blocked_id: string;
  full_name: string | null;
  created_at?: string | null;
}


export interface PresencePayload {
  user_id?: string;
  online_at?: string;
}

export const SKILL_LEVELS: readonly SkillLevel[] = [
  'Principiante',
  'Intermedio',
  'Avanzado',
  'Profesional',
];

export const MUSIC_INSTRUMENT_LEVELS_PROFILE: readonly MusicInstrumentLevelProfile[] =
  ['Principiante', 'Intermedio', 'Avanzado/Profesional'];

export const MUSIC_INSTRUMENT_LEVELS_SEARCH: readonly MusicInstrumentLevelSearch[] =
  ['Cualquiera', 'Principiante', 'Intermedio', 'Avanzado/Profesional'];

export const SPORT_LEVELS_PROFILE: readonly SportLevelProfile[] = [
  'Principiante',
  'Intermedio',
  'Avanzado',
];

export const SPORT_LEVELS_SEARCH: readonly SportLevelSearch[] = [
  'Cualquiera',
  'Principiante',
  'Intermedio',
  'Avanzado',
];

export const DISCIPLINE_LEVELS_PROFILE: readonly DisciplineLevelProfile[] = [
  'Principiante',
  'Intermedio',
  'Avanzado',
  'Avanzado/Profesional',
];

export const DISCIPLINE_LEVELS_SEARCH: readonly DisciplineLevelSearch[] = [
  'Cualquiera',
  'Principiante',
  'Intermedio',
  'Avanzado',
  'Avanzado/Profesional',
];

export const INSTRUMENT_TYPES: readonly InstrumentType[] = [
  'Cantante',
  'Guitarra',
  'Batería',
  'Bajo',
  'Piano',
  'Mesa de mezclas',
  'Otro',
];

export const GENRE_TYPES: readonly GenreType[] = [
  'Rock',
  'Clásica',
  'Reggaetón',
  'Rap',
  'Trap',
  'Indie',
  'Spiritual',
  'Folk',
];

export const CULTURAL_WORK_CATEGORIES: readonly CulturalWorkCategory[] = [
  'Canción',
  'Álbum',
  'Videojuego',
  'Película',
  'Serie',
  'Libro',
  'Otro',
];
