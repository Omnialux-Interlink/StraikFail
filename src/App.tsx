import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from 'react';
import { Session, RealtimeChannel } from '@supabase/supabase-js';
import {
  Compass,
  Sliders,
  Heart,
  X,
  Eye,
  Upload,
  Trash2,
  LogOut,
  AlertTriangle,
  Search,
  CheckCircle2,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Ban,
  Image as ImageIcon,
  Trophy,
  Sparkles,
  Film,
  Link2,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from './lib/supabase';
import {
  getErrorMessage,
  normalizeMusicianProfile,
  normalizeDiscoveryFeedRow,
  normalizeExternalContacts,
  normalizeDisciplineSelections,
  buildLegacyDisciplinesFromInstruments,
  deriveLegacyMusicFieldsFromDisciplines,
  formatProfileDisciplinesSummary,
  isDiscoveryProfileReady,
  sortCandidatesBySeekingAffinity,
  buildMatchRecord,
  calculateHaversineDistanceKm,
  getPrimaryImageUrl,
  resolveMediaTypeFromMime,
  formatCityLabel,
  extractStorageRelativePath,
  filterDiscoveryCandidates,
  writeLocalProfileUnlockables,
  writeLocalProfileDisciplines,
} from './lib/profileUtils';
import {
  clearLocalStraikExperience,
  isMissingColumnError,
} from './lib/straikExperienceUtils';
import {
  SKILL_LEVELS,
  INSTRUMENT_TYPES,
  GENRE_TYPES,
  CULTURAL_WORK_CATEGORIES,
  SkillLevel,
  DisciplineLevelSearch,
  DisciplineSelection,
  InstrumentType,
  GenreType,
  CulturalWorkCategory,
  CulturalWorkInfo,
  ExternalContactLinks,
  SwipeDirection,
  CitySpain,
  MediaItem,
  MusicianProfile,
  DiscoveryFeedRpcRow,
  DiscoveryFeedItem,
  SupabaseMatchRow,
  MatchRecord,
  ProfileUpsertPayload,
  SnackbarState,
  UserBlockRow,
  BlockReportRow,
  PresencePayload,
} from './types/models';
import { SwipeCard } from './components/SwipeCard';
import { MatchCelebrationModal } from './components/MatchCelebrationModal';
import { BrandLogo } from './components/BrandLogo';
import { ExploreFilterSidebar } from './components/ExploreFilterSidebar';
import { CategorySelector } from './components/CategorySelector';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { StraikExperienceContainer } from './components/StraikExperienceContainer';

type MainSection = 'explore' | 'matches' | 'profile';
type AuthTab = 'signin' | 'signup';
type CookieDecision = 'accepted' | 'rejected';

const COOKIE_CONSENT_STORAGE_KEY = 'straikfailmusik_cookie_consent';
const ALL_SPAIN_RADIUS_KM = 5000;
const DEFAULT_RADIUS_KM = 200;
const DISCOVERY_BATCH_LIMIT = 10;
const MAX_MEDIA_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
const MEDIA_BUCKET_NAME = 'profile-media';

interface PostgrestLikeError {
  code?: string;
  message?: string;
}

const isMissingRelationError = (error: PostgrestLikeError | null): boolean => {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
};

const isRpcSignatureMismatchError = (
  error: PostgrestLikeError | null
): boolean => {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
};

export default function App() {
  // Estado de Autenticación Real en Supabase (Auth Guard Estricto)
  const [session, setSession] = useState<Session | null>(null);
  const [authInitializing, setAuthInitializing] = useState<boolean>(true);
  const [activeSection, setActiveSection] = useState<MainSection>('explore');

  // Estado del formulario /login
  const [authTab, setAuthTab] = useState<AuthTab>('signin');
  const [loginEmail, setLoginEmail] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [signupName, setSignupName] = useState<string>('');
  const [signupEmail, setSignupEmail] = useState<string>('');
  const [signupPassword, setSignupPassword] = useState<string>('');
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);

  // Política de Cookies (persistida en localStorage)
  const [showCookieBanner, setShowCookieBanner] = useState<boolean>(false);

  // Datos reales desde Supabase
  const [currentProfile, setCurrentProfile] = useState<MusicianProfile | null>(
    null
  );
  const [loadingProfile, setLoadingProfile] = useState<boolean>(false);
  const [citiesCatalog, setCitiesCatalog] = useState<CitySpain[]>([]);

  // Estado de /explore y filtros dinámicos (Disciplinas, Nivel, Instrumentos y Géneros)
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_RADIUS_KM);
  const [committedRadiusKm, setCommittedRadiusKm] =
    useState<number>(DEFAULT_RADIUS_KM);
  const [isAllSpain, setIsAllSpain] = useState<boolean>(false);
  const [filterDisciplines, setFilterDisciplines] = useState<
    DisciplineSelection[]
  >([]);
  const [filterLevel, setFilterLevel] = useState<DisciplineLevelSearch | null>(
    null
  );
  const [filterInstruments, setFilterInstruments] = useState<InstrumentType[]>(
    []
  );
  const [filterGenres, setFilterGenres] = useState<GenreType[]>([]);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [discoveryFeed, setDiscoveryFeed] = useState<DiscoveryFeedItem[]>([]);
  const [loadingFeed, setLoadingFeed] = useState<boolean>(false);

  // Estado de Straiks, Presencia Online y Experiencia de 5 Etapas
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [loadingMatches, setLoadingMatches] = useState<boolean>(false);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [mobileExperienceOpen, setMobileExperienceOpen] =
    useState<boolean>(false);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(
    () => new Set()
  );

  // Estado del formulario /profile
  const [draftName, setDraftName] = useState<string>('');
  const [draftBio, setDraftBio] = useState<string>('');
  const [draftLevel, setDraftLevel] = useState<SkillLevel | null>(null);
  const [draftCityId, setDraftCityId] = useState<number | null>(null);
  const [citySearchQuery, setCitySearchQuery] = useState<string>('');
  const [showCityDropdown, setShowCityDropdown] = useState<boolean>(false);
  const [draftOwnDisciplines, setDraftOwnDisciplines] = useState<
    DisciplineSelection[]
  >([]);
  const [draftSeekingDisciplines, setDraftSeekingDisciplines] = useState<
    DisciplineSelection[]
  >([]);
  const [draftInstruments, setDraftInstruments] = useState<InstrumentType[]>(
    []
  );
  const [draftGenres, setDraftGenres] = useState<GenreType[]>([]);
  const [draftMedia, setDraftMedia] = useState<MediaItem[]>([]);
  // Información permanente del perfil desbloqueable tras etapas 1, 2 y 3 de cada Straik
  const [draftFavoritePhotoUrl, setDraftFavoritePhotoUrl] =
    useState<string>('');
  const [draftProudPhotoUrl, setDraftProudPhotoUrl] = useState<string>('');
  const [draftProudPhotoCaption, setDraftProudPhotoCaption] =
    useState<string>('');
  const [draftCulturalCategory, setDraftCulturalCategory] =
    useState<CulturalWorkCategory>('Canción');
  const [draftCulturalTitle, setDraftCulturalTitle] = useState<string>('');
  const [draftCulturalNote, setDraftCulturalNote] = useState<string>('');
  // Contactos externos desbloqueados al completar la Etapa 5
  const [draftContactInstagram, setDraftContactInstagram] =
    useState<string>('');
  const [draftContactWhatsapp, setDraftContactWhatsapp] = useState<string>('');
  const [draftContactTelegram, setDraftContactTelegram] = useState<string>('');
  const [draftContactOtherLabel, setDraftContactOtherLabel] =
    useState<string>('');
  const [draftContactOtherValue, setDraftContactOtherValue] =
    useState<string>('');
  const [uploadingUnlockableSlot, setUploadingUnlockableSlot] = useState<
    'favorite' | 'proud' | null
  >(null);
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [uploadingMedia, setUploadingMedia] = useState<boolean>(false);

  // Modales y SnackBars
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState<boolean>(false);
  const [inspectedPartnerProfile, setInspectedPartnerProfile] =
    useState<DiscoveryFeedItem | null>(null);
  const [celebratedMatch, setCelebratedMatch] = useState<MatchRecord | null>(
    null
  );
  const [isDeleteAccountModalOpen, setIsDeleteAccountModalOpen] =
    useState<boolean>(false);
  const [deletingAccount, setDeletingAccount] = useState<boolean>(false);
  const [matchToBlock, setMatchToBlock] = useState<MatchRecord | null>(null);
  const [blockingUser, setBlockingUser] = useState<boolean>(false);
  const [snackbar, setSnackbar] = useState<SnackbarState | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const favoritePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const proudPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const cityDropdownContainerRef = useRef<HTMLDivElement | null>(null);
  const celebratedMatchIdsRef = useRef<Set<string>>(new Set());
  const blockedUserIdsRef = useRef<Set<string>>(new Set());
  const preloadedImageUrlsRef = useRef<Set<string>>(new Set());
  const isProfileDirtyRef = useRef<boolean>(false);
  const syncedProfileIdRef = useRef<string | null>(null);
  const experienceChannelRef = useRef<RealtimeChannel | null>(null);
  const snackbarTimerRef = useRef<number | null>(null);

  const currentUserId = session?.user?.id ?? null;

  const showSnackbar = useCallback(
    (message: string, type: 'info' | 'error' = 'info') => {
      if (snackbarTimerRef.current !== null) {
        window.clearTimeout(snackbarTimerRef.current);
      }
      setSnackbar({ message, type });
      snackbarTimerRef.current = window.setTimeout(() => {
        setSnackbar((prev) => (prev?.message === message ? null : prev));
        snackbarTimerRef.current = null;
      }, 4500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (snackbarTimerRef.current !== null) {
        window.clearTimeout(snackbarTimerRef.current);
      }
    };
  }, []);

  // Cerrar el desplegable de ciudades al hacer clic fuera o pulsar Escape
  useEffect(() => {
    if (!showCityDropdown) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      if (
        cityDropdownContainerRef.current &&
        !cityDropdownContainerRef.current.contains(event.target as Node)
      ) {
        setShowCityDropdown(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowCityDropdown(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDownOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showCityDropdown]);

  // 1. Verificar decisión previa de Política de Cookies
  useEffect(() => {
    try {
      const decision = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
      if (!decision) {
        setShowCookieBanner(true);
      }
    } catch {
      setShowCookieBanner(true);
    }
  }, []);

  const handleCookieDecision = useCallback((decision: CookieDecision) => {
    try {
      window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, decision);
    } catch {
      // Ignorar restricciones de navegador en modo incógnito
    }
    setShowCookieBanner(false);
  }, []);

  // 2. Verificar sesión real en Supabase (getSession + onAuthStateChange)
  useEffect(() => {
    let isActive = true;

    const initSession = async () => {
      try {
        const {
          data: { session: activeSession },
          error,
        } = await supabase.auth.getSession();
        if (!isActive) return;
        if (error) {
          showSnackbar(error.message, 'error');
        }
        setSession(activeSession);
      } catch (err: unknown) {
        if (isActive) {
          showSnackbar(
            `Error al verificar la sesión: ${getErrorMessage(err)}`,
            'error'
          );
        }
      } finally {
        if (isActive) {
          setAuthInitializing(false);
        }
      }
    };

    initSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!isActive) return;
      setSession(newSession);
      if (!newSession) {
        celebratedMatchIdsRef.current.clear();
        blockedUserIdsRef.current.clear();
        preloadedImageUrlsRef.current.clear();
        isProfileDirtyRef.current = false;
        syncedProfileIdRef.current = null;
        setCurrentProfile(null);
        setDiscoveryFeed([]);
        setMatches([]);
        setOnlineUserIds(new Set());
        setSelectedMatchId(null);
        setMobileExperienceOpen(false);
        setShowCityDropdown(false);
        setMatchToBlock(null);
        setCelebratedMatch(null);
        setInspectedPartnerProfile(null);
        setFilterDisciplines([]);
        setFilterLevel(null);
        setFilterInstruments([]);
        setFilterGenres([]);
        setActiveSection('explore');
      }
    });

    return () => {
      isActive = false;
      subscription.unsubscribe();
    };
  }, [showSnackbar]);

  // 3. Cargar catálogo `cities_spain` y perfil del usuario autenticado desde Supabase
  const fetchCitiesAndProfile = useCallback(
    async (userId: string): Promise<boolean> => {
      setLoadingProfile(true);
      try {
        const [citiesRes, profileRes] = await Promise.all([
          supabase
            .from('cities_spain')
            .select('id, name, province, latitude, longitude')
            .order('name', { ascending: true }),
          supabase
            .from('profiles')
            .select('*, cities_spain(name, province)')
            .eq('id', userId)
            .maybeSingle(),
        ]);

        const loadedCities = (citiesRes.data as CitySpain[] | null) ?? [];
        if (citiesRes.error) {
          showSnackbar(
            `Error al cargar catálogo cities_spain: ${citiesRes.error.message}`,
            'error'
          );
        } else {
          setCitiesCatalog(loadedCities);
        }

        if (profileRes.error) {
          showSnackbar(
            `Error al cargar tu perfil: ${profileRes.error.message}`,
            'error'
          );
          return false;
        }

        if (profileRes.data) {
          const normalizedProfile = normalizeMusicianProfile(
            profileRes.data as MusicianProfile
          );
          setCurrentProfile(normalizedProfile);
          return true;
        }

        return false;
      } catch (err: unknown) {
        showSnackbar(
          `Error de red al conectar con Supabase: ${getErrorMessage(err)}`,
          'error'
        );
        return false;
      } finally {
        setLoadingProfile(false);
      }
    },
    [showSnackbar]
  );

  useEffect(() => {
    if (currentUserId) {
      fetchCitiesAndProfile(currentUserId);
    }
  }, [currentUserId, fetchCitiesAndProfile]);

  // Sincronizar el formulario de perfil con `currentProfile` fuera de una edición activa o guardado
  useEffect(() => {
    if (!currentProfile) {
      syncedProfileIdRef.current = null;
      isProfileDirtyRef.current = false;
      setDraftName('');
      setDraftBio('');
      setDraftLevel(null);
      setDraftCityId(null);
      setDraftOwnDisciplines([]);
      setDraftSeekingDisciplines([]);
      setDraftInstruments([]);
      setDraftGenres([]);
      setDraftMedia([]);
      setDraftFavoritePhotoUrl('');
      setDraftProudPhotoUrl('');
      setDraftProudPhotoCaption('');
      setDraftCulturalCategory('Canción');
      setDraftCulturalTitle('');
      setDraftCulturalNote('');
      setDraftContactInstagram('');
      setDraftContactWhatsapp('');
      setDraftContactTelegram('');
      setDraftContactOtherLabel('');
      setDraftContactOtherValue('');
      setCitySearchQuery('');
      return;
    }

    const isDifferentUser = syncedProfileIdRef.current !== currentProfile.id;
    if (
      !isDifferentUser &&
      (isProfileDirtyRef.current ||
        savingProfile ||
        uploadingMedia ||
        uploadingUnlockableSlot !== null)
    ) {
      return;
    }

    syncedProfileIdRef.current = currentProfile.id;
    isProfileDirtyRef.current = false;
    setDraftName(currentProfile.full_name || '');
    setDraftBio(currentProfile.bio || '');
    setDraftLevel(currentProfile.level || null);
    setDraftCityId(currentProfile.city_id ?? null);
    const hydratedOwnDisciplines =
      currentProfile.disciplines_profile &&
      currentProfile.disciplines_profile.length > 0
        ? currentProfile.disciplines_profile
        : buildLegacyDisciplinesFromInstruments(
            currentProfile.instruments,
            currentProfile.level
          );
    setDraftOwnDisciplines(hydratedOwnDisciplines);
    setDraftSeekingDisciplines(currentProfile.seeking_disciplines ?? []);
    setDraftInstruments(currentProfile.instruments);
    setDraftGenres(currentProfile.genres);
    setDraftMedia(currentProfile.media_urls);
    setDraftFavoritePhotoUrl(currentProfile.favorite_photo_url || '');
    setDraftProudPhotoUrl(currentProfile.proud_photo_url || '');
    setDraftProudPhotoCaption(currentProfile.proud_photo_caption || '');
    setDraftCulturalCategory(
      currentProfile.favorite_cultural_work?.category || 'Canción'
    );
    setDraftCulturalTitle(currentProfile.favorite_cultural_work?.title || '');
    setDraftCulturalNote(currentProfile.favorite_cultural_work?.note || '');
    setDraftContactInstagram(currentProfile.external_contacts?.instagram || '');
    setDraftContactWhatsapp(currentProfile.external_contacts?.whatsapp || '');
    setDraftContactTelegram(currentProfile.external_contacts?.telegram || '');
    setDraftContactOtherLabel(
      currentProfile.external_contacts?.other_label || ''
    );
    setDraftContactOtherValue(
      currentProfile.external_contacts?.other_value || ''
    );

    if (currentProfile.cities_spain) {
      setCitySearchQuery(formatCityLabel(currentProfile.cities_spain));
    } else if (currentProfile.city_id) {
      const matchedCity = citiesCatalog.find(
        (c) => c.id === currentProfile.city_id
      );
      setCitySearchQuery(matchedCity ? formatCityLabel(matchedCity) : '');
    } else {
      setCitySearchQuery('');
    }
  }, [
    currentProfile,
    citiesCatalog,
    savingProfile,
    uploadingMedia,
    uploadingUnlockableSlot,
  ]);

  // Indicador booleano estable de perfil apto para descubrimiento (ciudad + disciplina ampliada/Solo quedar o instrumento)
  const hasValidDiscoveryProfile = isDiscoveryProfileReady(currentProfile);

  // Sincronización coherente entre CategorySelector en perfil y los campos musicales legados
  const handleChangeDraftOwnDisciplines = useCallback(
    (nextOwn: DisciplineSelection[]) => {
      isProfileDirtyRef.current = true;
      setDraftOwnDisciplines(nextOwn);
      const derivedMusic = deriveLegacyMusicFieldsFromDisciplines(nextOwn);
      setDraftInstruments(derivedMusic.instruments);
      if (derivedMusic.level) {
        setDraftLevel((prev) =>
          prev === 'Profesional' && derivedMusic.level === 'Avanzado'
            ? prev
            : derivedMusic.level
        );
      }
    },
    []
  );

  const handleChangeDraftSeekingDisciplines = useCallback(
    (nextSeeking: DisciplineSelection[]) => {
      isProfileDirtyRef.current = true;
      setDraftSeekingDisciplines(nextSeeking);
    },
    []
  );

  // Manejadores de filtros en la vista Explorar
  const handleChangeFilterDisciplines = useCallback(
    (next: DisciplineSelection[]) => {
      setFilterDisciplines(next);
    },
    []
  );

  const handleChangeFilterLevel = useCallback(
    (level: DisciplineLevelSearch | null) => {
      setFilterLevel(level);
    },
    []
  );

  const handleApplyProfileSeekingFilters = useCallback(() => {
    const savedSeeking = currentProfile?.seeking_disciplines ?? [];
    if (savedSeeking.length === 0) return;
    setFilterDisciplines(savedSeeking);
    showSnackbar(
      `Aplicadas tus ${savedSeeking.length} preferencias de "Qué busco".`
    );
  }, [currentProfile?.seeking_disciplines, showSnackbar]);

  const handleToggleFilterInstrument = useCallback(
    (instrument: InstrumentType) => {
      setFilterInstruments((prev) =>
        prev.includes(instrument)
          ? prev.filter((item) => item !== instrument)
          : [...prev, instrument]
      );
    },
    []
  );

  const handleToggleFilterGenre = useCallback((genre: GenreType) => {
    setFilterGenres((prev) =>
      prev.includes(genre)
        ? prev.filter((item) => item !== genre)
        : [...prev, genre]
    );
  }, []);

  const handleClearDiscoveryFilters = useCallback(() => {
    setFilterDisciplines([]);
    setFilterLevel(null);
    setFilterInstruments([]);
    setFilterGenres([]);
  }, []);

  const activeDiscoveryFilterCount =
    filterDisciplines.length +
    (filterLevel && filterLevel !== 'Cualquiera' ? 1 : 0) +
    filterInstruments.length +
    filterGenres.length;

  // Consulta bidireccional de usuarios bloqueados (user_blocks principal + blocks_reports respaldo)
  const fetchBidirectionalBlockedIds = useCallback(
    async (uid: string): Promise<Set<string>> => {
      const [userBlocksResult, legacyBlocksResult] = await Promise.allSettled([
        supabase
          .from('user_blocks')
          .select('blocker_id, blocked_id')
          .or(`blocker_id.eq.${uid},blocked_id.eq.${uid}`),
        supabase
          .from('blocks_reports')
          .select('reporter_id, reported_id')
          .or(`reporter_id.eq.${uid},reported_id.eq.${uid}`),
      ]);

      const freshBlockedSet = new Set<string>();
      let primarySucceeded = false;
      let legacySucceeded = false;
      let unexpectedErrorMessage: string | null = null;

      if (userBlocksResult.status === 'fulfilled') {
        const { data, error } = userBlocksResult.value;
        if (!error && Array.isArray(data)) {
          primarySucceeded = true;
          (data as UserBlockRow[]).forEach((row) => {
            const otherId =
              row.blocker_id === uid ? row.blocked_id : row.blocker_id;
            if (otherId) freshBlockedSet.add(otherId);
          });
        } else if (error && !isMissingRelationError(error)) {
          unexpectedErrorMessage = error.message;
        }
      } else {
        unexpectedErrorMessage = getErrorMessage(userBlocksResult.reason);
      }

      if (legacyBlocksResult.status === 'fulfilled') {
        const { data, error } = legacyBlocksResult.value;
        if (!error && Array.isArray(data)) {
          legacySucceeded = true;
          (data as BlockReportRow[]).forEach((row) => {
            const otherId =
              row.reporter_id === uid ? row.reported_id : row.reporter_id;
            if (otherId) freshBlockedSet.add(otherId);
          });
        } else if (
          error &&
          !isMissingRelationError(error) &&
          !unexpectedErrorMessage
        ) {
          unexpectedErrorMessage = error.message;
        }
      } else if (!unexpectedErrorMessage) {
        unexpectedErrorMessage = getErrorMessage(legacyBlocksResult.reason);
      }

      if (unexpectedErrorMessage) {
        showSnackbar(
          `Error al sincronizar lista de bloqueos: ${unexpectedErrorMessage}`,
          'error'
        );
      }

      if (primarySucceeded || legacySucceeded) {
        // Si falló una de las dos tablas por error inesperado, conservamos el caché local como salvaguarda
        if (unexpectedErrorMessage) {
          blockedUserIdsRef.current.forEach((id) => freshBlockedSet.add(id));
        }
        blockedUserIdsRef.current = freshBlockedSet;
        return freshBlockedSet;
      }

      return new Set<string>(blockedUserIdsRef.current);
    },
    [showSnackbar]
  );

  // 4. Llamada real al RPC `get_discovery_feed` en Supabase con respaldo progresivo (6 -> 4 -> 2 args)
  const fetchDiscoveryFeed = useCallback(
    async (
      radius: number,
      instrumentsFilter: readonly InstrumentType[] = filterInstruments,
      genresFilter: readonly GenreType[] = filterGenres,
      disciplinesFilter: readonly DisciplineSelection[] = filterDisciplines,
      levelFilter: DisciplineLevelSearch | null = filterLevel
    ) => {
      if (!currentUserId || !hasValidDiscoveryProfile) {
        setDiscoveryFeed([]);
        return;
      }

      const cleanLevelFilter =
        levelFilter && levelFilter !== 'Cualquiera' ? levelFilter : null;
      const hasExpandedClientFilters =
        disciplinesFilter.length > 0 || cleanLevelFilter !== null;
      const fallbackBatchLimit = hasExpandedClientFilters
        ? Math.max(DISCOVERY_BATCH_LIMIT * 4, 40)
        : DISCOVERY_BATCH_LIMIT;

      setLoadingFeed(true);
      try {
        const [blockedIds, primaryRpcResponse] = await Promise.all([
          fetchBidirectionalBlockedIds(currentUserId),
          supabase.rpc('get_discovery_feed', {
            p_radius_km: radius,
            p_limit: DISCOVERY_BATCH_LIMIT,
            p_instruments:
              instrumentsFilter.length > 0 ? instrumentsFilter : null,
            p_genres: genresFilter.length > 0 ? genresFilter : null,
            p_disciplines:
              disciplinesFilter.length > 0 ? disciplinesFilter : null,
            p_level: cleanLevelFilter,
          }),
        ]);

        let { data, error } = primaryRpcResponse;
        let usedLegacyRpcFallback = false;

        // Compatibilidad retroactiva: si la instancia de Supabase aún tiene la firma de 4 o 2 argumentos
        if (error && isRpcSignatureMismatchError(error)) {
          usedLegacyRpcFallback = true;
          const fourArgResponse = await supabase.rpc('get_discovery_feed', {
            p_radius_km: radius,
            p_limit: fallbackBatchLimit,
            p_instruments:
              instrumentsFilter.length > 0 ? instrumentsFilter : null,
            p_genres: genresFilter.length > 0 ? genresFilter : null,
          });
          data = fourArgResponse.data;
          error = fourArgResponse.error;

          if (error && isRpcSignatureMismatchError(error)) {
            const twoArgResponse = await supabase.rpc('get_discovery_feed', {
              p_radius_km: radius,
              p_limit: fallbackBatchLimit,
            });
            data = twoArgResponse.data;
            error = twoArgResponse.error;
          }
        }

        if (error) {
          showSnackbar(
            `Error al obtener discovery feed: ${error.message}`,
            'error'
          );
          return;
        }

        const rows = (data as DiscoveryFeedRpcRow[] | null) ?? [];
        const normalizedItems = rows
          .map(normalizeDiscoveryFeedRow)
          .filter((candidate) => !blockedIds.has(candidate.id));

        if (usedLegacyRpcFallback) {
          const filtered = filterDiscoveryCandidates(
            normalizedItems,
            instrumentsFilter,
            genresFilter,
            disciplinesFilter,
            cleanLevelFilter
          );
          const prioritized = sortCandidatesBySeekingAffinity(
            filtered,
            currentProfile?.seeking_disciplines ?? []
          );
          setDiscoveryFeed(prioritized.slice(0, DISCOVERY_BATCH_LIMIT));
        } else {
          setDiscoveryFeed(normalizedItems);
        }
      } catch (err: unknown) {
        showSnackbar(
          `Error de red al consultar get_discovery_feed: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setLoadingFeed(false);
      }
    },
    [
      currentUserId,
      hasValidDiscoveryProfile,
      currentProfile?.seeking_disciplines,
      filterInstruments,
      filterGenres,
      filterDisciplines,
      filterLevel,
      fetchBidirectionalBlockedIds,
      showSnackbar,
    ]
  );

  const effectiveRadiusKm = isAllSpain
    ? ALL_SPAIN_RADIUS_KM
    : committedRadiusKm;

  useEffect(() => {
    if (currentUserId && hasValidDiscoveryProfile) {
      fetchDiscoveryFeed(
        effectiveRadiusKm,
        filterInstruments,
        filterGenres,
        filterDisciplines,
        filterLevel
      );
    }
  }, [
    currentUserId,
    hasValidDiscoveryProfile,
    currentProfile?.city_id,
    currentProfile?.instruments.length,
    currentProfile?.disciplines_profile?.length,
    currentProfile?.seeking_disciplines?.length,
    effectiveRadiusKm,
    filterInstruments,
    filterGenres,
    filterDisciplines,
    filterLevel,
    fetchDiscoveryFeed,
  ]);

  // Precarga en caché de la imagen principal de los siguientes 2 perfiles de la pila evitando instancias redundantes
  useEffect(() => {
    const nextTwo = discoveryFeed.slice(1, 3);
    nextTwo.forEach((candidate) => {
      const primaryImageUrl = getPrimaryImageUrl(candidate.media_urls);
      if (
        !primaryImageUrl ||
        preloadedImageUrlsRef.current.has(primaryImageUrl)
      ) {
        return;
      }
      preloadedImageUrlsRef.current.add(primaryImageUrl);
      const img = new Image();
      img.decoding = 'async';
      img.onerror = () => {
        preloadedImageUrlsRef.current.delete(primaryImageUrl);
      };
      img.src = primaryImageUrl;
    });
  }, [discoveryFeed]);

  // 5. Cargar lista de Straiks reales desde la tabla `matches` excluyendo bloqueos bidireccionales
  const fetchMatches = useCallback(async () => {
    if (!currentUserId) return;

    setLoadingMatches(true);
    try {
      const [blockedIds, matchesResponse] = await Promise.all([
        fetchBidirectionalBlockedIds(currentUserId),
        supabase
          .from('matches')
          .select('id, user1_id, user2_id, created_at')
          .or(`user1_id.eq.${currentUserId},user2_id.eq.${currentUserId}`)
          .order('created_at', { ascending: false }),
      ]);

      const { data: matchRows, error } = matchesResponse;

      if (error) {
        showSnackbar(`Error al cargar straiks: ${error.message}`, 'error');
        return;
      }

      const allRows = (matchRows as SupabaseMatchRow[] | null) ?? [];
      // Filtrado bidireccional de usuarios bloqueados
      const rows = allRows.filter((r) => {
        const partnerId =
          r.user1_id === currentUserId ? r.user2_id : r.user1_id;
        return !blockedIds.has(partnerId);
      });

      if (rows.length === 0) {
        setMatches([]);
        setSelectedMatchId(null);
        return;
      }

      const partnerIds = rows.map((r) =>
        r.user1_id === currentUserId ? r.user2_id : r.user1_id
      );

      const { data: profilesData, error: profilesError } = await supabase
        .from('profiles')
        .select('*, cities_spain(name, province)')
        .in('id', partnerIds);

      if (profilesError) {
        showSnackbar(
          `Error al cargar perfiles de straiks: ${profilesError.message}`,
          'error'
        );
        return;
      }

      const profileById = new Map<string, MusicianProfile>();
      ((profilesData as MusicianProfile[] | null) ?? []).forEach((p) => {
        if (!blockedIds.has(p.id)) {
          profileById.set(p.id, normalizeMusicianProfile(p));
        }
      });

      const seenMatchIds = new Set<string>();
      const hydrated: MatchRecord[] = [];
      rows.forEach((row) => {
        if (seenMatchIds.has(row.id)) return;
        const partnerId =
          row.user1_id === currentUserId ? row.user2_id : row.user1_id;
        if (blockedIds.has(partnerId)) return;
        const partnerProfile = profileById.get(partnerId);
        if (!partnerProfile) return;
        seenMatchIds.add(row.id);
        hydrated.push(buildMatchRecord(row, partnerProfile));
      });

      hydrated.forEach((m) => {
        celebratedMatchIdsRef.current.add(m.id);
      });

      setMatches(hydrated);
      setSelectedMatchId((prev) =>
        prev && hydrated.some((m) => m.id === prev)
          ? prev
          : hydrated[0]?.id || null
      );
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al obtener straiks: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setLoadingMatches(false);
    }
  }, [currentUserId, fetchBidirectionalBlockedIds, showSnackbar]);

  useEffect(() => {
    if (currentUserId) {
      fetchMatches();
    }
  }, [currentUserId, fetchMatches]);

  // Presencia en tiempo real (Supabase Realtime Presence) para mostrar usuarios activos (punto verde)
  useEffect(() => {
    if (!currentUserId) {
      setOnlineUserIds(new Set());
      return;
    }

    let isActive = true;
    const presenceChannel = supabase.channel('online-users', {
      config: {
        presence: {
          key: currentUserId,
        },
      },
    });

    const syncOnlineUsers = () => {
      if (!isActive) return;
      const presenceState =
        presenceChannel.presenceState<PresencePayload>();
      const activeIds = new Set<string>();

      Object.entries(presenceState).forEach(([presenceKey, entries]) => {
        if (presenceKey) {
          activeIds.add(presenceKey);
        }
        if (Array.isArray(entries)) {
          entries.forEach((entry) => {
            if (entry?.user_id) {
              activeIds.add(entry.user_id);
            }
          });
        }
      });

      setOnlineUserIds(activeIds);
    };

    presenceChannel
      .on('presence', { event: 'sync' }, syncOnlineUsers)
      .on('presence', { event: 'join' }, syncOnlineUsers)
      .on('presence', { event: 'leave' }, syncOnlineUsers)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && isActive) {
          await presenceChannel.track({
            user_id: currentUserId,
            online_at: new Date().toISOString(),
          });
        }
      });

    return () => {
      isActive = false;
      void presenceChannel.untrack();
      supabase.removeChannel(presenceChannel);
    };
  }, [currentUserId]);

  // Suscripción Realtime a cambios en la tabla `matches` (única fuente para celebrar nuevos straiks sin duplicados)
  useEffect(() => {
    if (!currentUserId) return;
    let isActive = true;

    const channel = supabase
      .channel(`realtime-matches-${currentUserId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'matches',
        },
        async (payload) => {
          if (!isActive) return;

          if (payload.eventType === 'DELETE') {
            const deletedId = (payload.old as { id?: string } | null)?.id;
            if (!deletedId) return;

            setMatches((prev) => prev.filter((m) => m.id !== deletedId));
            setSelectedMatchId((curr) => (curr === deletedId ? null : curr));
            setCelebratedMatch((curr) =>
              curr?.id === deletedId ? null : curr
            );
            return;
          }

          if (payload.eventType !== 'INSERT') return;

          const newRow = payload.new as SupabaseMatchRow;
          if (
            newRow.user1_id !== currentUserId &&
            newRow.user2_id !== currentUserId
          ) {
            return;
          }

          // Marcar sincrónicamente antes de cualquier await para garantizar celebración única por match.id
          if (celebratedMatchIdsRef.current.has(newRow.id)) return;
          celebratedMatchIdsRef.current.add(newRow.id);

          const partnerId =
            newRow.user1_id === currentUserId
              ? newRow.user2_id
              : newRow.user1_id;

          if (blockedUserIdsRef.current.has(partnerId)) return;

          const blockedIds = await fetchBidirectionalBlockedIds(currentUserId);
          if (!isActive || blockedIds.has(partnerId)) return;

          try {
            const { data: partnerProfile } = await supabase
              .from('profiles')
              .select('*, cities_spain(name, province)')
              .eq('id', partnerId)
              .maybeSingle();

            if (!isActive) return;

            if (partnerProfile) {
              const normalizedPartner = normalizeMusicianProfile(
                partnerProfile as MusicianProfile
              );
              const matchObj = buildMatchRecord(newRow, normalizedPartner);
              setMatches((prev) =>
                prev.some((m) => m.id === matchObj.id)
                  ? prev
                  : [matchObj, ...prev]
              );
              setCelebratedMatch((curr) =>
                curr?.id === matchObj.id ? curr : matchObj
              );
            } else {
              fetchMatches();
            }
          } catch {
            if (isActive) {
              fetchMatches();
            }
          }
        }
      )
      .subscribe();

    return () => {
      isActive = false;
      supabase.removeChannel(channel);
    };
  }, [currentUserId, fetchBidirectionalBlockedIds, fetchMatches]);

  // ============================================================================
  // MANEJADORES DE AUTENTICACIÓN REAL (/login)
  // ============================================================================
  const handleEmailSignIn = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      showSnackbar(
        'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en las variables de entorno.',
        'error'
      );
      return;
    }
    if (!loginEmail.trim() || !loginPassword) {
      showSnackbar('Introduce tu correo electrónico y contraseña.', 'error');
      return;
    }

    setAuthSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      if (error) {
        showSnackbar(error.message, 'error');
      }
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al iniciar sesión: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      showSnackbar(
        'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en las variables de entorno.',
        'error'
      );
      return;
    }
    const name = signupName.trim();
    const email = signupEmail.trim();
    if (!name || !email || signupPassword.length < 6) {
      showSnackbar(
        'Completa Nombre, Correo electrónico y una contraseña de al menos 6 caracteres.',
        'error'
      );
      return;
    }

    setAuthSubmitting(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password: signupPassword,
        options: {
          data: { full_name: name },
        },
      });
      if (error) {
        showSnackbar(error.message, 'error');
      } else if (data.user && !data.session) {
        showSnackbar(
          'Cuenta creada. Revisa tu correo electrónico para confirmar tu cuenta.'
        );
      } else {
        showSnackbar('Cuenta creada correctamente.');
      }
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al crear la cuenta: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleOAuthLogin = async (provider: 'google') => {
    if (!isSupabaseConfigured) {
      showSnackbar(
        'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en las variables de entorno.',
        'error'
      );
      return;
    }
    setAuthSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) {
        showSnackbar(error.message, 'error');
      }
    } catch (err: unknown) {
      showSnackbar(
        `Error al iniciar OAuth con ${provider}: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSignOut = useCallback(async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        showSnackbar(`Error al cerrar sesión: ${error.message}`, 'error');
      }
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al cerrar sesión: ${getErrorMessage(err)}`,
        'error'
      );
    }
  }, [showSnackbar]);

  const handleOpenPartnerProfile = useCallback(
    (partner: MatchRecord['partner']) => {
      const myCity = currentProfile?.city_id
        ? citiesCatalog.find((c) => c.id === currentProfile.city_id)
        : undefined;
      const theirCity = partner.city_id
        ? citiesCatalog.find((c) => c.id === partner.city_id)
        : undefined;

      const distanceKm = calculateHaversineDistanceKm(myCity, theirCity);

      setInspectedPartnerProfile({
        id: partner.id,
        full_name: partner.full_name,
        bio: partner.bio,
        level: partner.level,
        city_id: partner.city_id,
        city_name: partner.city_name,
        province: theirCity?.province ?? null,
        instruments: partner.instruments,
        genres: partner.genres,
        media_urls: partner.media_urls,
        disciplines_profile: partner.disciplines_profile ?? [],
        seeking_disciplines: partner.seeking_disciplines ?? [],
        distance_km: distanceKm,
      });
    },
    [currentProfile?.city_id, citiesCatalog]
  );

  // ============================================================================
  // MANEJADORES DE EXPLORAR, STRAIKS Y PERFIL
  // ============================================================================
  const handleSwipe = useCallback(
    async (candidate: DiscoveryFeedItem, direction: SwipeDirection) => {
      if (!currentUserId) return;

      let remainingCount = 0;
      setDiscoveryFeed((prev) => {
        const next = prev.filter((item) => item.id !== candidate.id);
        remainingCount = next.length;
        return next;
      });

      try {
        // El trigger SQL `handle_new_swipe` (INSERT/UPDATE) inserta en `matches` si hay like mutuo
        // y la suscripción Realtime `realtime-matches-${currentUserId}` actualiza la lista y celebra el straik una única vez.
        const { error } = await supabase.from('swipes').upsert(
          {
            swiper_id: currentUserId,
            swiped_id: candidate.id,
            direction,
          },
          { onConflict: 'swiper_id,swiped_id' }
        );

        if (error) {
          setDiscoveryFeed((prev) =>
            prev.some((item) => item.id === candidate.id)
              ? prev
              : [candidate, ...prev]
          );
          showSnackbar(`Error al registrar swipe: ${error.message}`, 'error');
          return;
        }

        if (remainingCount <= 1) {
          fetchDiscoveryFeed(
            effectiveRadiusKm,
            filterInstruments,
            filterGenres,
            filterDisciplines,
            filterLevel
          );
        }
      } catch (err: unknown) {
        setDiscoveryFeed((prev) =>
          prev.some((item) => item.id === candidate.id)
            ? prev
            : [candidate, ...prev]
        );
        showSnackbar(
          `Error de red al guardar swipe: ${getErrorMessage(err)}`,
          'error'
        );
      }
    },
    [
      currentUserId,
      effectiveRadiusKm,
      filterInstruments,
      filterGenres,
      filterDisciplines,
      filterLevel,
      fetchDiscoveryFeed,
      showSnackbar,
    ]
  );

  const handleUnmatch = async (matchId: string) => {
    try {
      const { error } = await supabase
        .from('matches')
        .delete()
        .eq('id', matchId);

      if (error) {
        showSnackbar(`Error al deshacer straik: ${error.message}`, 'error');
        return;
      }

      // Cerrar limpiamente el canal Realtime activo de la experiencia del Straik eliminado
      if (experienceChannelRef.current) {
        const activeChannel = experienceChannelRef.current;
        experienceChannelRef.current = null;
        await activeChannel.untrack().catch(() => undefined);
        await supabase.removeChannel(activeChannel);
      }

      clearLocalStraikExperience(matchId, currentUserId);
      const nextSelectedMatchId =
        matches.find((m) => m.id !== matchId)?.id ?? null;

      setMobileExperienceOpen(false);
      setMatches((prev) => prev.filter((m) => m.id !== matchId));
      setSelectedMatchId((curr) =>
        curr === matchId ? nextSelectedMatchId : curr
      );
      setCelebratedMatch((prev) => (prev?.id === matchId ? null : prev));

      await fetchMatches();
      showSnackbar('Straik eliminado correctamente.');
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al deshacer straik: ${getErrorMessage(err)}`,
        'error'
      );
    }
  };

  const handleRequestBlockUser = useCallback((match: MatchRecord) => {
    setMatchToBlock(match);
  }, []);

  const handleConfirmBlockUser = async () => {
    if (!currentUserId || !matchToBlock) return;

    const targetMatch = matchToBlock;
    const blockedId = targetMatch.partner.id;
    setBlockingUser(true);

    try {
      // 1. Registrar el bloqueo en la tabla principal `user_blocks` (respaldo `blocks_reports` solo si falta la tabla principal)
      const { error: userBlockError } = await supabase
        .from('user_blocks')
        .upsert(
          {
            blocker_id: currentUserId,
            blocked_id: blockedId,
          },
          { onConflict: 'blocker_id,blocked_id', ignoreDuplicates: true }
        );

      if (userBlockError) {
        if (isMissingRelationError(userBlockError)) {
          const { error: legacyBlockError } = await supabase
            .from('blocks_reports')
            .upsert(
              {
                reporter_id: currentUserId,
                reported_id: blockedId,
                reason: 'Bloqueado desde el Straik',
              },
              { onConflict: 'reporter_id,reported_id', ignoreDuplicates: true }
            );

          if (legacyBlockError) {
            showSnackbar(
              `Error al bloquear usuario: ${legacyBlockError.message}`,
              'error'
            );
            return;
          }
        } else {
          showSnackbar(
            `Error al bloquear usuario: ${userBlockError.message}`,
            'error'
          );
          return;
        }
      }

      // 2. Eliminar explícitamente el straik si aún existe (idempotente junto al trigger SQL `on_user_block_created`)
      const { error: deleteError } = await supabase
        .from('matches')
        .delete()
        .eq('id', targetMatch.id);

      // 3. Cerrar e interrumpir el canal Realtime activo de la experiencia una vez confirmado el bloqueo
      if (experienceChannelRef.current) {
        const activeChannel = experienceChannelRef.current;
        experienceChannelRef.current = null;
        await activeChannel.untrack().catch(() => undefined);
        await supabase.removeChannel(activeChannel);
      }

      // 4. Excluir bidireccionalmente del estado local y limpiar respaldo local
      blockedUserIdsRef.current.add(blockedId);
      clearLocalStraikExperience(targetMatch.id, currentUserId);

      const nextSelectedMatchId =
        matches.find(
          (m) => m.id !== targetMatch.id && m.partner.id !== blockedId
        )?.id ?? null;

      setMatchToBlock(null);
      setMobileExperienceOpen(false);
      setActiveSection('matches');
      setMatches((prev) =>
        prev.filter(
          (m) => m.id !== targetMatch.id && m.partner.id !== blockedId
        )
      );
      setSelectedMatchId((curr) =>
        curr === targetMatch.id ? nextSelectedMatchId : curr
      );
      setDiscoveryFeed((prev) => prev.filter((item) => item.id !== blockedId));
      setInspectedPartnerProfile((prev) =>
        prev?.id === blockedId ? null : prev
      );
      setCelebratedMatch((prev) =>
        prev?.id === targetMatch.id || prev?.partner.id === blockedId
          ? null
          : prev
      );

      if (deleteError) {
        showSnackbar(
          `Usuario bloqueado, pero no se pudo eliminar el Straik: ${deleteError.message}`,
          'error'
        );
        return;
      }

      showSnackbar(
        `Has bloqueado a ${targetMatch.partner.full_name}. El Straik y su experiencia han sido eliminados.`
      );
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al bloquear usuario: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setBlockingUser(false);
    }
  };

  // Subida binaria real al bucket público `profile-media/{user_id}/{filename}` (límite 15 MB)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0 || !currentUserId) return;

    setUploadingMedia(true);
    try {
      const newlyUploaded: MediaItem[] = [];

      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        if (file.size > MAX_MEDIA_FILE_BYTES) {
          showSnackbar(
            `El archivo "${file.name}" supera el límite máximo permitido de 15 MB.`,
            'error'
          );
          continue;
        }

        const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `${currentUserId}/${Date.now()}_${sanitizedName}`;

        const { error: uploadError } = await supabase.storage
          .from(MEDIA_BUCKET_NAME)
          .upload(storagePath, file, {
            contentType: file.type || 'application/octet-stream',
            upsert: true,
          });

        if (uploadError) {
          showSnackbar(
            `Error al subir "${file.name}": ${uploadError.message}`,
            'error'
          );
          continue;
        }

        const {
          data: { publicUrl },
        } = supabase.storage.from(MEDIA_BUCKET_NAME).getPublicUrl(storagePath);

        newlyUploaded.push({
          url: publicUrl,
          type: resolveMediaTypeFromMime(file.type),
          name: file.name,
        });
      }

      if (newlyUploaded.length > 0) {
        isProfileDirtyRef.current = true;
        setDraftMedia((prev) => [...prev, ...newlyUploaded]);
        showSnackbar('Archivo(s) subido(s) a Supabase Storage correctamente.');
      }
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al subir multimedia: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setUploadingMedia(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveMediaItem = async (item: MediaItem) => {
    if (!currentUserId) return;

    try {
      const relativePath = extractStorageRelativePath(
        item.url,
        currentUserId,
        MEDIA_BUCKET_NAME
      );
      if (relativePath) {
        const { error } = await supabase.storage
          .from(MEDIA_BUCKET_NAME)
          .remove([relativePath]);
        if (error) {
          showSnackbar(
            `Error al eliminar archivo de Storage: ${error.message}`,
            'error'
          );
          return;
        }
      }
      isProfileDirtyRef.current = true;
      setDraftMedia((prev) => prev.filter((m) => m.url !== item.url));
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al eliminar archivo: ${getErrorMessage(err)}`,
        'error'
      );
    }
  };

  // Subida directa de fotografía desbloqueable permanente ("Foto favorita" o "Foto de logro/orgullo") al bucket `profile-media`
  const handleUploadUnlockablePhoto = async (
    slot: 'favorite' | 'proud',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !currentUserId) return;

    if (!file.type.startsWith('image/')) {
      showSnackbar(
        'Selecciona un archivo de imagen válido (JPG, PNG, WebP o GIF).',
        'error'
      );
      e.target.value = '';
      return;
    }

    if (file.size > MAX_MEDIA_FILE_BYTES) {
      showSnackbar(
        `La imagen "${file.name}" supera el límite máximo permitido de 15 MB.`,
        'error'
      );
      e.target.value = '';
      return;
    }

    setUploadingUnlockableSlot(slot);
    try {
      const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${currentUserId}/unlockable_${slot}_${Date.now()}_${sanitizedName}`;

      const { error: uploadError } = await supabase.storage
        .from(MEDIA_BUCKET_NAME)
        .upload(storagePath, file, {
          contentType: file.type || 'image/jpeg',
          upsert: true,
        });

      if (uploadError) {
        showSnackbar(
          `Error al subir la fotografía: ${uploadError.message}`,
          'error'
        );
        return;
      }

      const {
        data: { publicUrl },
      } = supabase.storage.from(MEDIA_BUCKET_NAME).getPublicUrl(storagePath);

      isProfileDirtyRef.current = true;
      if (slot === 'favorite') {
        setDraftFavoritePhotoUrl(publicUrl);
        showSnackbar(
          'Foto favorita subida. Pulsa "Guardar perfil" para confirmarla.'
        );
      } else {
        setDraftProudPhotoUrl(publicUrl);
        showSnackbar(
          'Foto de logro personal subida. Pulsa "Guardar perfil" para confirmarla.'
        );
      }
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al subir la fotografía: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setUploadingUnlockableSlot(null);
      e.target.value = '';
    }
  };

  const handleSaveProfile = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!currentUserId) return;

    if (!draftName.trim()) {
      showSnackbar('El nombre no puede estar vacío.', 'error');
      return;
    }

    setSavingProfile(true);
    try {
      const normalizedOwnDisciplines = normalizeDisciplineSelections(
        draftOwnDisciplines,
        'profile'
      );
      const normalizedSeekingDisciplines = normalizeDisciplineSelections(
        draftSeekingDisciplines,
        'seeking'
      );
      const derivedLegacyMusic = deriveLegacyMusicFieldsFromDisciplines(
        normalizedOwnDisciplines
      );
      const coherentInstruments: InstrumentType[] =
        draftInstruments.length > 0
          ? draftInstruments
          : derivedLegacyMusic.instruments;
      const coherentLevel: SkillLevel | null =
        draftLevel ?? derivedLegacyMusic.level;

      const normalizedFavoritePhoto = draftFavoritePhotoUrl.trim() || null;
      const normalizedProudPhoto = draftProudPhotoUrl.trim() || null;
      const normalizedProudCaption = draftProudPhotoCaption.trim() || null;
      const normalizedCulturalWork: CulturalWorkInfo | null =
        draftCulturalTitle.trim()
          ? {
              category: draftCulturalCategory,
              title: draftCulturalTitle.trim(),
              ...(draftCulturalNote.trim()
                ? { note: draftCulturalNote.trim() }
                : {}),
            }
          : null;
      const normalizedExternalContacts: ExternalContactLinks | null =
        normalizeExternalContacts({
          instagram: draftContactInstagram,
          whatsapp: draftContactWhatsapp,
          telegram: draftContactTelegram,
          other_label: draftContactOtherLabel,
          other_value: draftContactOtherValue,
        });

      writeLocalProfileDisciplines(currentUserId, {
        ownDisciplines: normalizedOwnDisciplines,
        seekingDisciplines: normalizedSeekingDisciplines,
      });

      writeLocalProfileUnlockables(currentUserId, {
        favorite_photo_url: normalizedFavoritePhoto,
        proud_photo_url: normalizedProudPhoto,
        proud_photo_caption: normalizedProudCaption,
        favorite_cultural_work: normalizedCulturalWork,
        external_contacts: normalizedExternalContacts,
      });

      const basePayload: ProfileUpsertPayload = {
        id: currentUserId,
        full_name: draftName.trim(),
        bio: draftBio.trim(),
        level: coherentLevel,
        city_id: draftCityId,
        instruments: coherentInstruments,
        genres: draftGenres,
        media_urls: draftMedia,
        updated_at: new Date().toISOString(),
      };

      const unlockablesWithoutContactsPayload: ProfileUpsertPayload = {
        ...basePayload,
        favorite_photo_url: normalizedFavoritePhoto,
        proud_photo_url: normalizedProudPhoto,
        proud_photo_caption: normalizedProudCaption,
        favorite_cultural_work: normalizedCulturalWork,
      };

      const payloadWithoutDisciplines: ProfileUpsertPayload = {
        ...unlockablesWithoutContactsPayload,
        external_contacts: normalizedExternalContacts,
      };

      const fullPayload: ProfileUpsertPayload = {
        ...payloadWithoutDisciplines,
        disciplines_profile: normalizedOwnDisciplines,
        seeking_disciplines: normalizedSeekingDisciplines,
      };

      let usedLegacyProfileFallback = false;
      let { error } = await supabase.from('profiles').upsert(fullPayload);

      if (error && isMissingColumnError(error)) {
        usedLegacyProfileFallback = true;
        const retryWithoutDisciplines = await supabase
          .from('profiles')
          .upsert(payloadWithoutDisciplines);
        error = retryWithoutDisciplines.error;

        if (error && isMissingColumnError(error)) {
          const retryWithoutContacts = await supabase
            .from('profiles')
            .upsert(unlockablesWithoutContactsPayload);
          error = retryWithoutContacts.error;

          if (error && isMissingColumnError(error)) {
            const retryBase = await supabase
              .from('profiles')
              .upsert(basePayload);
            error = retryBase.error;
          }
        }
      }

      if (error) {
        showSnackbar(`Error al guardar el perfil: ${error.message}`, 'error');
        return;
      }

      const refreshed = await fetchCitiesAndProfile(currentUserId);
      if (refreshed) {
        isProfileDirtyRef.current = false;
      }
      showSnackbar(
        usedLegacyProfileFallback
          ? 'Perfil guardado con respaldo local. Ejecuta el SQL actualizado en Supabase para sincronizar todas las columnas en la nube.'
          : 'Perfil, disciplinas y recompensas guardados en Supabase correctamente.'
      );
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al guardar el perfil: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteOwnAccount = async () => {
    setDeletingAccount(true);
    try {
      const { error } = await supabase.rpc('delete_own_account');
      if (error) {
        showSnackbar(`Error al eliminar cuenta: ${error.message}`, 'error');
        return;
      }

      await supabase.auth.signOut();
      setIsDeleteAccountModalOpen(false);
      showSnackbar('Tu cuenta ha sido eliminada definitivamente.');
    } catch (err: unknown) {
      showSnackbar(
        `Error de red al eliminar cuenta: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  // Filtrado del Autocomplete predictivo de Ciudad sobre `cities_spain`
  const filteredCities = useMemo<CitySpain[]>(() => {
    const q = citySearchQuery.trim().toLowerCase();
    if (!q) return citiesCatalog;
    return citiesCatalog.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.province.toLowerCase().includes(q) ||
        formatCityLabel(c).toLowerCase().includes(q)
    );
  }, [citiesCatalog, citySearchQuery]);

  // Datos actuales para el modal "Ver vista previa del perfil"
  const previewProfileItem = useMemo<DiscoveryFeedItem>(() => {
    const cityObj = citiesCatalog.find((c) => c.id === draftCityId);
    return {
      id: currentUserId || 'preview',
      full_name: draftName.trim() || 'Sin nombre',
      bio: draftBio.trim(),
      level: draftLevel,
      city_id: draftCityId,
      city_name: cityObj ? cityObj.name : 'Sin ciudad',
      province: cityObj ? cityObj.province : null,
      instruments: draftInstruments,
      genres: draftGenres,
      media_urls: draftMedia,
      disciplines_profile: draftOwnDisciplines,
      seeking_disciplines: draftSeekingDisciplines,
      distance_km: 0.0,
    };
  }, [
    currentUserId,
    draftName,
    draftBio,
    draftLevel,
    draftCityId,
    citiesCatalog,
    draftInstruments,
    draftGenres,
    draftMedia,
    draftOwnDisciplines,
    draftSeekingDisciplines,
  ]);

  // Straik activo seleccionado en la experiencia compartida de 5 etapas
  const activeMatch = useMemo<MatchRecord | undefined>(
    () => matches.find((m) => m.id === selectedMatchId) || matches[0],
    [matches, selectedMatchId]
  );

  // ============================================================================
  // PANTALLA DE CARGA INICIAL DE SESIÓN
  // ============================================================================
  if (authInitializing) {
    return (
      <div className="min-h-screen bg-[#0F0F13] text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-[#00E5FF] animate-spin" />
      </div>
    );
  }

  // ============================================================================
  // AUTH GUARD ESTRICTO: SI NO HAY SESIÓN EN SUPABASE, MOSTRAR EXCLUSIVAMENTE LOGIN
  // ============================================================================
  if (!session) {
    return (
      <div className="min-h-screen bg-[#0F0F13] text-white flex flex-col justify-center items-center p-6 relative">
        <div className="w-full max-w-md bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="flex justify-center">
              <BrandLogo />
            </div>
            <p className="text-sm text-[#8B8B99]">
              Conecta por afinidad en música, deporte, arte, actividades o planes cerca de tu municipio.
            </p>
          </div>

          {/* Selector de pestañas: Iniciar sesión | Crear cuenta */}
          <div className="grid grid-cols-2 p-1 bg-[#0F0F13] rounded-full border border-[#2A2A35]">
            <button
              type="button"
              onClick={() => setAuthTab('signin')}
              className={`min-h-[40px] rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                authTab === 'signin'
                  ? 'bg-[#00E5FF] text-[#0F0F13]'
                  : 'text-[#8B8B99] hover:text-white'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => setAuthTab('signup')}
              className={`min-h-[40px] rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                authTab === 'signup'
                  ? 'bg-[#00E5FF] text-[#0F0F13]'
                  : 'text-[#8B8B99] hover:text-white'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          {authTab === 'signin' ? (
            /* 1) Iniciar sesión (Email y Contraseña) */
            <form onSubmit={handleEmailSignIn} className="space-y-5">
              <div>
                <label className="block text-xs text-[#8B8B99] mb-1">
                  Correo electrónico
                </label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 text-sm text-white transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs text-[#8B8B99] mb-1">
                  Contraseña
                </label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 text-sm text-white transition-colors"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full min-h-[46px] rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_20px_rgba(0,229,255,0.3)] disabled:opacity-50"
              >
                {authSubmitting ? 'Iniciando sesión...' : 'Iniciar sesión'}
              </button>
            </form>
          ) : (
            /* 2) Dar de alta / Crear cuenta (ÚNICAMENTE Nombre, Correo electrónico y Contraseña) */
            <form onSubmit={handleEmailSignUp} className="space-y-4">
              <div>
                <label className="block text-xs text-[#8B8B99] mb-1">
                  Nombre
                </label>
                <input
                  type="text"
                  required
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  placeholder="Tu nombre o alias"
                  className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2 text-sm text-white transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs text-[#8B8B99] mb-1">
                  Correo electrónico
                </label>
                <input
                  type="email"
                  required
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2 text-sm text-white transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs text-[#8B8B99] mb-1">
                  Contraseña
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2 text-sm text-white transition-colors"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full min-h-[46px] rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_20px_rgba(0,229,255,0.3)] disabled:opacity-50"
              >
                {authSubmitting ? 'Creando cuenta...' : 'Crear cuenta'}
              </button>
            </form>
          )}

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-[#2A2A35]" />
            <span className="text-xs text-[#8B8B99]">O continúa con</span>
            <div className="h-px flex-1 bg-[#2A2A35]" />
          </div>

          {/* 3) Continuar con Google */}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={authSubmitting}
              onClick={() => handleOAuthLogin('google')}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-[#00E5FF] text-white text-xs font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <svg
                className="w-4 h-4 shrink-0"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  fill="#4285F4"
                  d="M23.49 12.275c0-.79-.07-1.54-.19-2.275H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.815z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              <span>Continuar con Google</span>
            </button>
          </div>
        </div>

        {/* Banner flotante inferior de Política de Cookies (No bloqueante) */}
        {showCookieBanner && (
          <div className="fixed bottom-4 inset-x-4 z-40 pointer-events-none flex justify-center">
            <div className="pointer-events-auto max-w-2xl w-full bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-4 shadow-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                <strong className="text-white">Política de Cookies:</strong> Utilizamos almacenamiento local únicamente para mantener tu sesión activa y recordar tus preferencias de privacidad.
              </p>
              <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => handleCookieDecision('rejected')}
                  className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#0F0F13] border border-[#FF007F] text-[#FF007F] text-xs font-bold hover:bg-[#FF007F] hover:text-white transition-colors cursor-pointer"
                >
                  Rechazar
                </button>
                <button
                  type="button"
                  onClick={() => handleCookieDecision('accepted')}
                  className="min-h-[38px] px-5 py-1.5 rounded-full bg-[#00E5FF] text-[#0F0F13] text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
                >
                  Aceptar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SnackBar en pantalla de Login */}
        {snackbar && (
          <div className="fixed top-6 right-4 z-50 max-w-md bg-[#1A1A24] border border-[#2A2A35] rounded-xl px-4 py-3 shadow-2xl flex items-center gap-3">
            <div
              className={`w-2 h-6 rounded-full shrink-0 ${
                snackbar.type === 'error' ? 'bg-[#FF007F]' : 'bg-[#00E5FF]'
              }`}
            />
            <p className="text-xs font-medium text-white">{snackbar.message}</p>
          </div>
        )}

        <OfflineIndicator />
      </div>
    );
  }

  // ============================================================================
  // ESTRUCTURA PRINCIPAL POST-LOGIN (SOLO ACCESIBLE CON SESIÓN REAL EN SUPABASE)
  // ============================================================================
  const isProfileIncomplete = !hasValidDiscoveryProfile;
  const isMobileExperienceActive =
    activeSection === 'matches' && mobileExperienceOpen;

  return (
    <div
      className={`${
        isMobileExperienceActive
          ? 'h-[100dvh] max-h-[100dvh] overflow-hidden md:min-h-screen md:h-auto md:max-h-none md:overflow-visible'
          : 'min-h-screen'
      } bg-[#0F0F13] text-white flex flex-col`}
    >
      {/* CABECERA PRINCIPAL (Oculta temporalmente en móvil < 768px cuando hay una experiencia activa) */}
      <header
        className={`${
          isMobileExperienceActive ? 'hidden md:flex' : 'flex'
        } sticky top-0 z-30 h-14 px-6 bg-[#0F0F13]/95 backdrop-blur-md border-b border-[#2A2A35] items-center justify-between gap-8 shrink-0`}
      >
        <button
          type="button"
          onClick={() => setActiveSection('explore')}
          className="whitespace-nowrap shrink-0 cursor-pointer flex items-center"
        >
          <BrandLogo />
        </button>

        <nav className="hidden md:flex items-center gap-8 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveSection('explore')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeSection === 'explore'
                ? 'text-[#00E5FF] border-[#00E5FF]'
                : 'text-[#8B8B99] border-transparent hover:text-white'
            }`}
          >
            Explorar
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveSection('matches');
              setMobileExperienceOpen(false);
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeSection === 'matches'
                ? 'text-[#00E5FF] border-[#00E5FF]'
                : 'text-[#8B8B99] border-transparent hover:text-white'
            }`}
          >
            Straiks
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('profile')}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
              activeSection === 'profile'
                ? 'text-[#00E5FF] border-[#00E5FF]'
                : 'text-[#8B8B99] border-transparent hover:text-white'
            }`}
          >
            Editar Perfil
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#1A1A24] border border-[#2A2A35] hover:border-[#00E5FF] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-[#00E5FF]" />
            <span>Cerrar Sesión</span>
          </button>
        </div>
      </header>

      {/* CONTENIDO DE LAS 3 SECCIONES */}
      <main
        className={`flex-1 flex flex-col ${
          isMobileExperienceActive
            ? 'h-[100dvh] max-h-[100dvh] overflow-hidden pb-0 md:h-auto md:max-h-none md:overflow-visible'
            : 'pb-16 md:pb-0'
        }`}
      >
        {loadingProfile && !currentProfile ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="w-8 h-8 text-[#00E5FF] animate-spin" />
          </div>
        ) : activeSection === 'explore' ? (
          /* ==================================================================
             SECCIÓN 1: EXPLORAR (/explore)
             ================================================================== */
          <div className="flex-1 flex flex-col">
            {isProfileIncomplete ? (
              /* Condición de Estado Vacío: city_id == null o sin disciplinas/instrumentos */
              <div className="flex-1 flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-8 text-center space-y-5">
                  <div className="w-14 h-14 rounded-full bg-[#0F0F13] border border-[#00E5FF] flex items-center justify-center mx-auto">
                    <Sparkles className="w-6 h-6 text-[#00E5FF]" />
                  </div>
                  <p className="text-base font-medium text-white leading-relaxed">
                    Para descubrir perfiles cerca de ti, primero debes configurar tu ciudad y al menos una disciplina (o &ldquo;Solo quedar&rdquo;) en tu perfil.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('profile')}
                    className="min-h-[46px] px-7 py-3 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_20px_rgba(0,229,255,0.35)]"
                  >
                    Configurar mi perfil
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col lg:flex-row items-center lg:items-start justify-center p-4 md:p-6 max-w-6xl mx-auto w-full gap-6">
                {/* Barra lateral de filtros por Disciplinas, Nivel, Instrumentos y Géneros (Desktop fija + Drawer en móvil) */}
                <ExploreFilterSidebar
                  selectedDisciplines={filterDisciplines}
                  selectedLevel={filterLevel}
                  selectedInstruments={filterInstruments}
                  selectedGenres={filterGenres}
                  onChangeDisciplines={handleChangeFilterDisciplines}
                  onChangeLevel={handleChangeFilterLevel}
                  onToggleInstrument={handleToggleFilterInstrument}
                  onToggleGenre={handleToggleFilterGenre}
                  onClearFilters={handleClearDiscoveryFilters}
                  onApplyProfileSeeking={handleApplyProfileSeekingFilters}
                  profileSeekingCount={
                    currentProfile?.seeking_disciplines?.length ?? 0
                  }
                  mobileOpen={mobileFiltersOpen}
                  onCloseMobile={() => setMobileFiltersOpen(false)}
                />

                {/* Columna principal de descubrimiento */}
                <div className="flex-1 flex flex-col items-center justify-between w-full max-w-2xl gap-4 self-stretch">
                  {/* Barra deslizante superior de radio máximo (10 km a 500 km) + Botón Pill "Toda España" + Botón Filtros Móvil */}
                  <div className="w-full bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4">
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
                        className={`flex items-center gap-2.5 flex-1 min-w-[160px] transition-opacity ${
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
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            setRadiusKm(nextVal);
                            if (isAllSpain) {
                              setIsAllSpain(false);
                            }
                          }}
                          onMouseUp={() => {
                            setIsAllSpain(false);
                            setCommittedRadiusKm(radiusKm);
                          }}
                          onTouchEnd={() => {
                            setIsAllSpain(false);
                            setCommittedRadiusKm(radiusKm);
                          }}
                          onKeyUp={() => {
                            setIsAllSpain(false);
                            setCommittedRadiusKm(radiusKm);
                          }}
                          className="studio-slider w-full"
                          aria-label="Radio máximo en kilómetros"
                        />
                        <span className="font-mono text-[11px] text-[#8B8B99]">
                          500
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {/* Botón Pill "Toda España" */}
                        <button
                          type="button"
                          onClick={() => setIsAllSpain((prev) => !prev)}
                          className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs font-bold border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                            isAllSpain
                              ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF] shadow-[0_0_16px_rgba(0,229,255,0.45)]'
                              : 'bg-[#0F0F13] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                          }`}
                        >
                          Toda España
                        </button>

                        {/* Botón para abrir el panel lateral de filtros en pantallas móviles/tablets (< lg) */}
                        <button
                          type="button"
                          onClick={() => setMobileFiltersOpen(true)}
                          className={`lg:hidden min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
                            activeDiscoveryFilterCount > 0
                              ? 'bg-[#00E5FF]/15 text-[#00E5FF] border-[#00E5FF] shadow-[0_0_14px_rgba(0,229,255,0.28)]'
                              : 'bg-[#0F0F13] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                          }`}
                          aria-label="Abrir filtros de disciplinas, nivel y música"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-[#00E5FF]" />
                          <span>Filtros</span>
                          {activeDiscoveryFilterCount > 0 && (
                            <span className="font-mono text-[11px] font-bold px-1.5 py-0.2 rounded-full bg-[#00E5FF] text-[#0F0F13]">
                              {activeDiscoveryFilterCount}
                            </span>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {loadingFeed ? (
                    <div className="flex-1 flex items-center justify-center min-h-[420px]">
                      <Loader2 className="w-8 h-8 text-[#00E5FF] animate-spin" />
                    </div>
                  ) : discoveryFeed.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center w-full min-h-[420px]">
                      <div className="max-w-md w-full bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-8 text-center space-y-4">
                        <p className="text-base font-semibold text-white">
                          {activeDiscoveryFilterCount > 0
                            ? 'No se encontraron perfiles con los filtros seleccionados'
                            : isAllSpain
                              ? 'No hay más perfiles disponibles en toda España por ahora'
                              : `No hay más perfiles disponibles en un radio de ${committedRadiusKm} km`}
                        </p>
                        <p className="text-xs text-[#8B8B99]">
                          {activeDiscoveryFilterCount > 0
                            ? 'Prueba a desmarcar algún filtro en el panel lateral o amplía el radio de búsqueda.'
                            : isAllSpain
                              ? 'Vuelve a consultar más tarde para descubrir nuevos perfiles.'
                              : 'Amplía el radio en kilómetros, activa "Toda España" o vuelve a consultar más tarde.'}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                          {activeDiscoveryFilterCount > 0 && (
                            <button
                              type="button"
                              onClick={handleClearDiscoveryFilters}
                              className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#0F0F13] border border-[#FF007F] text-[#FF007F] font-bold text-xs cursor-pointer hover:bg-[#FF007F] hover:text-white transition-colors"
                            >
                              Limpiar filtros ({activeDiscoveryFilterCount})
                            </button>
                          )}
                          {!isAllSpain && (
                            <button
                              type="button"
                              onClick={() => setIsAllSpain(true)}
                              className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#0F0F13] border border-[#00E5FF] text-[#00E5FF] font-bold text-xs cursor-pointer"
                            >
                              Activar Toda España
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              fetchDiscoveryFeed(
                                effectiveRadiusKm,
                                filterInstruments,
                                filterGenres,
                                filterDisciplines,
                                filterLevel
                              )
                            }
                            className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-xs flex items-center gap-2 cursor-pointer"
                          >
                            <RefreshCw className="w-4 h-4" />
                            <span>Actualizar búsqueda</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Pila de tarjetas deslizables con animación de entrada suave (fade-in + desplazamiento hacia arriba) */}
                      <div className="relative w-full max-w-[440px] h-[540px] md:h-[580px] flex items-center justify-center">
                        {discoveryFeed[1] && (
                          <div
                            key={`preview-${discoveryFeed[1].id}`}
                            className="absolute inset-0 scale-[0.95] translate-y-3 opacity-45 pointer-events-none transition-all duration-300 ease-out"
                          >
                            <SwipeCard profile={discoveryFeed[1]} isPreview />
                          </div>
                        )}
                        <div
                          key={discoveryFeed[0].id}
                          className="relative w-full h-full z-10 animate-card-enter"
                        >
                          <SwipeCard
                            profile={discoveryFeed[0]}
                            onSwipe={(dir) =>
                              handleSwipe(discoveryFeed[0], dir)
                            }
                          />
                        </div>
                      </div>

                      {/* Botones de acción Pill (Pass con resplandor #FF007F y Like con resplandor #00E5FF) */}
                      <div className="flex items-center justify-center gap-6 pb-2">
                        <button
                          type="button"
                          onClick={() => handleSwipe(discoveryFeed[0], 'pass')}
                          className="min-h-[48px] px-8 py-3 rounded-full bg-[#1A1A24] border border-[#FF007F] text-white font-bold text-sm flex items-center gap-2.5 shadow-[0_0_20px_rgba(255,0,127,0.32)] hover:bg-[#FF007F] transition-colors cursor-pointer"
                        >
                          <X className="w-5 h-5 text-[#FF007F]" />
                          <span>Pass</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSwipe(discoveryFeed[0], 'like')}
                          className="min-h-[48px] px-8 py-3 rounded-full bg-[#00E5FF] border border-[#00E5FF] text-[#0F0F13] font-bold text-sm flex items-center gap-2.5 shadow-[0_0_22px_rgba(0,229,255,0.42)] hover:opacity-95 transition-opacity cursor-pointer"
                        >
                          <Heart className="w-5 h-5 fill-current" />
                          <span>Like</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : activeSection === 'matches' ? (
          /* ==================================================================
             SECCIÓN 2: STRAIKS (EXPERIENCIA COMPARTIDA DE 5 ETAPAS)
             ================================================================== */
          <div
            className={`w-full max-w-6xl mx-auto my-0 md:my-6 bg-[#1A1A24] md:border border-[#2A2A35] md:rounded-[16px] overflow-hidden flex ${
              mobileExperienceOpen
                ? 'h-[100dvh] max-h-[100dvh] flex-col md:flex-row'
                : 'h-[calc(100dvh-7rem)]'
            } md:h-[calc(100dvh-6.5rem)] md:max-h-[820px]`}
          >
            {/* Lista de usuarios con straik (Pantalla completa en móvil cuando no hay experiencia abierta) */}
            <div
              className={`w-full md:w-80 lg:w-96 md:border-r border-[#2A2A35] bg-[#0F0F13]/60 flex-col h-full overflow-hidden ${
                mobileExperienceOpen ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#2A2A35] flex items-center justify-between shrink-0">
                <h2 className="text-base font-bold text-white">
                  Straiks ({matches.length})
                </h2>
                <button
                  type="button"
                  onClick={fetchMatches}
                  className="min-w-[36px] min-h-[36px] rounded-full bg-[#1A1A24] border border-[#2A2A35] text-[#8B8B99] hover:text-white flex items-center justify-center cursor-pointer"
                  aria-label="Refrescar straiks"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              {loadingMatches ? (
                <div className="flex-1 flex items-center justify-center p-8">
                  <Loader2 className="w-6 h-6 text-[#00E5FF] animate-spin" />
                </div>
              ) : matches.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <p className="text-sm text-[#8B8B99] mb-4">
                    Todavía no tienes straiks activos.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('explore')}
                    className="min-h-[44px] px-5 py-2 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-xs cursor-pointer"
                  >
                    Explorar perfiles
                  </button>
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#2A2A35]">
                  {matches.map((m) => {
                    const isSelected = m.id === activeMatch?.id;
                    const partnerAvatar = getPrimaryImageUrl(
                      m.partner.media_urls
                    );
                    const isPartnerOnline = onlineUserIds.has(m.partner.id);
                    const partnerSummary = formatProfileDisciplinesSummary(
                      m.partner,
                      2
                    );
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedMatchId(m.id);
                          setMobileExperienceOpen(true);
                        }}
                        className={`w-full text-left px-4 sm:px-5 py-3.5 transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                          isSelected ? 'bg-[#1A1A24]' : 'hover:bg-[#1A1A24]/50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="relative shrink-0">
                            <div className="w-11 h-11 rounded-full bg-[#1A1A24] border border-[#2A2A35] overflow-hidden flex items-center justify-center">
                              {partnerAvatar ? (
                                <img
                                  src={partnerAvatar}
                                  alt={m.partner.full_name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-sm font-bold text-[#00E5FF]">
                                  {(m.partner.full_name?.[0] || 'S').toUpperCase()}
                                </span>
                              )}
                            </div>
                            {isPartnerOnline && (
                              <span
                                className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 ring-2 ring-[#0F0F13] shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                                title="Activo ahora"
                                aria-label="Usuario activo ahora"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-white truncate">
                              {m.partner.full_name}
                            </p>
                            <p className="text-xs text-[#8B8B99] truncate mt-0.5">
                              {m.partner.city_name}
                              {partnerSummary ? ` · ${partnerSummary}` : ''}
                            </p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Contenedor de experiencia compartida de 5 etapas vinculada al match_id */}
            <div
              className={`flex flex-col h-[100dvh] overflow-hidden w-full bg-[#1A1A24] md:flex-1 md:h-full ${
                !mobileExperienceOpen ? 'max-md:hidden' : ''
              }`}
            >
              {!activeMatch || !currentUserId ? (
                <div className="flex-1 flex items-center justify-center text-sm text-[#8B8B99] p-6 text-center">
                  Selecciona un straik para iniciar o continuar la experiencia de 5 etapas.
                </div>
              ) : (
                <StraikExperienceContainer
                  key={activeMatch.id}
                  match={activeMatch}
                  currentUserId={currentUserId}
                  currentProfile={currentProfile}
                  isPartnerOnline={onlineUserIds.has(activeMatch.partner.id)}
                  onBackMobile={() => setMobileExperienceOpen(false)}
                  onOpenPartnerProfile={handleOpenPartnerProfile}
                  onOpenProfileEditor={() => setActiveSection('profile')}
                  onUnmatch={handleUnmatch}
                  onRequestBlockUser={handleRequestBlockUser}
                  onShowSnackbar={showSnackbar}
                  channelRef={experienceChannelRef}
                />
              )}
            </div>
          </div>
        ) : (
          /* ==================================================================
             SECCIÓN 3: EDITAR PERFIL (/profile)
             ================================================================== */
          <div className="flex-1 max-w-3xl w-full mx-auto p-6 space-y-8">
            {/* Botón superior destacado: Ver vista previa del perfil */}
            <div className="bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-lg font-bold text-white">Editar Perfil</h1>
                <p className="text-xs text-[#8B8B99]">
                  Configura tu ciudad, disciplinas, preferencias de búsqueda y archivos multimedia.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewModalOpen(true)}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#0F0F13] border border-[#00E5FF] text-[#00E5FF] font-bold text-xs flex items-center justify-center gap-2 hover:bg-[#00E5FF] hover:text-[#0F0F13] transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-[0_0_16px_rgba(0,229,255,0.2)]"
              >
                <Eye className="w-4 h-4" />
                <span>Ver vista previa del perfil</span>
              </button>
            </div>

            <form
              onSubmit={handleSaveProfile}
              className="bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-6 md:p-8 space-y-8"
            >
              {/* Gestor de archivos multimedia (Bucket profile-media, máx 15 MB) */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-white">
                      Archivos Multimedia (Fotos, Vídeos y Audios)
                    </h2>
                    <p className="text-xs text-[#8B8B99]">
                      Máximo 15 MB por archivo · Almacenados en Supabase Storage (profile-media)
                    </p>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,audio/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[40px] px-4 py-2 rounded-full bg-[#0F0F13] border border-[#00E5FF] text-[#00E5FF] font-semibold text-xs flex items-center gap-2 hover:bg-[#00E5FF] hover:text-[#0F0F13] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    <span>
                      {uploadingMedia ? 'Subiendo...' : 'Subir archivos'}
                    </span>
                  </button>
                </div>

                {draftMedia.length === 0 ? (
                  <div className="p-6 rounded-xl bg-[#0F0F13] border border-[#2A2A35] text-center text-xs text-[#8B8B99]">
                    No has subido archivos multimedia todavía.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {draftMedia.map((item, idx) => (
                      <div
                        key={`${item.url}-${idx}`}
                        className="p-3 rounded-xl bg-[#0F0F13] border border-[#2A2A35] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">
                            {item.name || item.title || `Archivo ${idx + 1}`}
                          </p>
                          <p className="font-mono text-[11px] text-[#00E5FF]">
                            {item.type.toUpperCase()}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveMediaItem(item)}
                          className="min-w-[38px] min-h-[38px] rounded-full bg-[#1A1A24] text-[#FF007F] hover:bg-[#FF007F] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                          aria-label="Eliminar archivo multimedia"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Nombre y Biografía (UnderlineInputBorder en #00E5FF) */}
              <div className="grid grid-cols-1 gap-6">
                <div>
                  <label className="block text-xs font-medium text-[#8B8B99] mb-1">
                    Nombre
                  </label>
                  <input
                    type="text"
                    required
                    value={draftName}
                    onChange={(e) => {
                      isProfileDirtyRef.current = true;
                      setDraftName(e.target.value);
                    }}
                    placeholder="Tu nombre o alias"
                    className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 text-sm text-white transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8B8B99] mb-1">
                    Biografía
                  </label>
                  <textarea
                    rows={3}
                    value={draftBio}
                    onChange={(e) => {
                      isProfileDirtyRef.current = true;
                      setDraftBio(e.target.value);
                    }}
                    placeholder="Cuéntanos tus intereses, disciplinas, proyectos o qué tipo de planes buscas..."
                    className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 text-sm text-white transition-colors resize-y"
                  />
                </div>
              </div>

              {/* Nivel general de experiencia (opcional / compatibilidad clásica) */}
              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-[#8B8B99]">
                  Nivel general de experiencia (opcional)
                </label>
                <div className="flex flex-wrap gap-2">
                  {SKILL_LEVELS.map((lvl) => {
                    const active = draftLevel === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          isProfileDirtyRef.current = true;
                          setDraftLevel((prev) => (prev === lvl ? null : lvl));
                        }}
                        className={`min-h-[40px] px-4 py-2 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF]'
                            : 'bg-[#1A1A24] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                        }`}
                      >
                        {lvl}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Buscador predictivo manual de Ciudad (Autocomplete sobre cities_spain sin GPS) */}
              <div ref={cityDropdownContainerRef} className="space-y-2 relative">
                <label className="block text-xs font-medium text-[#8B8B99]">
                  Ciudad (Municipio)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={citySearchQuery}
                    onFocus={() => setShowCityDropdown(true)}
                    onChange={(e) => {
                      isProfileDirtyRef.current = true;
                      setCitySearchQuery(e.target.value);
                      setShowCityDropdown(true);
                    }}
                    placeholder="Escribe para buscar tu municipio (ej. Zaragoza, Teruel, Madrid...)"
                    className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 pr-9 text-sm text-white transition-colors"
                  />
                  <Search className="w-4 h-4 text-[#00E5FF] absolute right-2 top-3 pointer-events-none" />
                </div>

                {showCityDropdown && (
                  <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-xl max-h-52 overflow-y-auto divide-y divide-[#2A2A35] shadow-2xl">
                    {filteredCities.length === 0 ? (
                      <div className="px-4 py-3 text-xs text-[#8B8B99]">
                        No se encontraron municipios que coincidan.
                      </div>
                    ) : (
                      filteredCities.map((c) => {
                        const isSelected = c.id === draftCityId;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              isProfileDirtyRef.current = true;
                              setDraftCityId(c.id);
                              setCitySearchQuery(formatCityLabel(c));
                              setShowCityDropdown(false);
                            }}
                            className={`w-full text-left px-4 py-2.5 text-xs flex items-center justify-between cursor-pointer ${
                              isSelected
                                ? 'bg-[#00E5FF] text-[#0F0F13] font-bold'
                                : 'text-white hover:bg-[#1A1A24]'
                            }`}
                          >
                            <span>{formatCityLabel(c)}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Selector jerárquico ampliado de disciplinas ("Mi perfil" y "Qué busco") */}
              <div className="space-y-2.5">
                <CategorySelector
                  ownDisciplines={draftOwnDisciplines}
                  seekingDisciplines={draftSeekingDisciplines}
                  onChangeOwnDisciplines={handleChangeDraftOwnDisciplines}
                  onChangeSeekingDisciplines={handleChangeDraftSeekingDisciplines}
                  heading="Disciplinas y qué buscas"
                  description='Elige las disciplinas que practicas en "Mi perfil" (música, deporte, arte, juegos, aire libre, técnica o "Solo quedar") y define tus preferencias en "Qué busco".'
                />
              </div>

              {/* Selector múltiple de Instrumentos (sincronizado automáticamente con la rama Música) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-[#8B8B99]">
                    Instrumentos musicales (compatibilidad clásica)
                  </label>
                  <span className="font-mono text-[11px] text-[#00E5FF]">
                    Sincronizado con Música
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {INSTRUMENT_TYPES.map((inst) => {
                    const selected = draftInstruments.includes(inst);
                    return (
                      <button
                        key={inst}
                        type="button"
                        onClick={() => {
                          isProfileDirtyRef.current = true;
                          setDraftInstruments((prev) =>
                            prev.includes(inst)
                              ? prev.filter((i) => i !== inst)
                              : [...prev, inst]
                          );
                        }}
                        className={`min-h-[40px] px-4 py-2 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF]'
                            : 'bg-[#1A1A24] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                        }`}
                      >
                        {inst}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selector múltiple de Géneros musicales */}
              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-[#8B8B99]">
                  Géneros musicales
                </label>
                <div className="flex flex-wrap gap-2">
                  {GENRE_TYPES.map((genre) => {
                    const selected = draftGenres.includes(genre);
                    return (
                      <button
                        key={genre}
                        type="button"
                        onClick={() => {
                          isProfileDirtyRef.current = true;
                          setDraftGenres((prev) =>
                            prev.includes(genre)
                              ? prev.filter((g) => g !== genre)
                              : [...prev, genre]
                          );
                        }}
                        className={`min-h-[40px] px-4 py-2 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF]'
                            : 'bg-[#1A1A24] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                        }`}
                      >
                        {genre}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sección permanente: Recompensas desbloqueables en tus Straiks (Etapas 1, 2 y 3) */}
              <div className="rounded-2xl bg-[#0F0F13] border border-[#2A2A35] p-5 space-y-6">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#00E5FF] shrink-0" />
                    <h2 className="text-sm font-bold text-white">
                      Recompensas permanentes para tus Straiks
                    </h2>
                  </div>
                  <p className="text-xs text-[#8B8B99] leading-relaxed">
                    Se guardan una sola vez en tu perfil y se desbloquean progresivamente tras las Etapas 1, 2 y 3 con cada nuevo Straik (no aparecen en tu tarjeta pública de Explorar).
                  </p>
                </div>

                {/* 1) Foto favorita (desbloqueada tras Etapa 1) */}
                <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-[#00E5FF] shrink-0" />
                      <div>
                        <p className="text-xs font-bold text-white">
                          1. Foto favorita
                        </p>
                        <p className="text-[11px] text-[#8B8B99]">
                          Se desbloquea tras completar el minijuego de la Etapa 1
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        ref={favoritePhotoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) =>
                          handleUploadUnlockablePhoto('favorite', e)
                        }
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingUnlockableSlot !== null}
                        onClick={() => favoritePhotoInputRef.current?.click()}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#0F0F13] border border-[#00E5FF] text-[#00E5FF] hover:bg-[#00E5FF] hover:text-[#0F0F13] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingUnlockableSlot === 'favorite'
                            ? 'Subiendo...'
                            : 'Subir foto'}
                        </span>
                      </button>
                      {draftFavoritePhotoUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            isProfileDirtyRef.current = true;
                            setDraftFavoritePhotoUrl('');
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] text-[#FF007F] hover:border-[#FF007F] text-xs font-semibold cursor-pointer"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                  </div>

                  {draftFavoritePhotoUrl && (
                    <div className="w-full h-44 rounded-xl overflow-hidden border border-[#2A2A35] bg-[#0F0F13]">
                      <img
                        src={draftFavoritePhotoUrl}
                        alt="Vista previa de tu foto favorita"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}

                  {draftMedia.some((m) => m.type === 'image') && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-[#8B8B99]">
                        O elige una foto ya subida en tu galería:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {draftMedia
                          .filter((m) => m.type === 'image')
                          .map((img, idx) => {
                            const selected = draftFavoritePhotoUrl === img.url;
                            return (
                              <button
                                key={`fav-pick-${img.url}-${idx}`}
                                type="button"
                                onClick={() => {
                                  isProfileDirtyRef.current = true;
                                  setDraftFavoritePhotoUrl(img.url);
                                }}
                                className={`w-12 h-12 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                                  selected
                                    ? 'border-[#00E5FF] scale-105'
                                    : 'border-[#2A2A35] opacity-75 hover:opacity-100'
                                }`}
                                title={img.name || `Imagen ${idx + 1}`}
                              >
                                <img
                                  src={img.url}
                                  alt={img.name || `Imagen ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  <input
                    type="url"
                    value={draftFavoritePhotoUrl}
                    onChange={(e) => {
                      isProfileDirtyRef.current = true;
                      setDraftFavoritePhotoUrl(e.target.value);
                    }}
                    placeholder="O pega aquí la URL directa de tu foto favorita"
                    className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                  />
                </div>

                {/* 2) Foto de orgullo / logro personal (desbloqueada tras Etapa 2) */}
                <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-[#FF007F] shrink-0" />
                      <div>
                        <p className="text-xs font-bold text-white">
                          2. Foto de orgullo o logro personal
                        </p>
                        <p className="text-[11px] text-[#8B8B99]">
                          Actuación, viaje, deporte o experiencia relevante · Se desbloquea tras la Etapa 2
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        ref={proudPhotoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) =>
                          handleUploadUnlockablePhoto('proud', e)
                        }
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingUnlockableSlot !== null}
                        onClick={() => proudPhotoInputRef.current?.click()}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#0F0F13] border border-[#FF007F] text-[#FF007F] hover:bg-[#FF007F] hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingUnlockableSlot === 'proud'
                            ? 'Subiendo...'
                            : 'Subir foto'}
                        </span>
                      </button>
                      {draftProudPhotoUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            isProfileDirtyRef.current = true;
                            setDraftProudPhotoUrl('');
                            setDraftProudPhotoCaption('');
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] text-[#FF007F] hover:border-[#FF007F] text-xs font-semibold cursor-pointer"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                  </div>

                  {draftProudPhotoUrl && (
                    <div className="w-full h-44 rounded-xl overflow-hidden border border-[#2A2A35] bg-[#0F0F13]">
                      <img
                        src={draftProudPhotoUrl}
                        alt="Vista previa de tu foto de orgullo o logro personal"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}

                  {draftMedia.some((m) => m.type === 'image') && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-[#8B8B99]">
                        O elige una foto ya subida en tu galería:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {draftMedia
                          .filter((m) => m.type === 'image')
                          .map((img, idx) => {
                            const selected = draftProudPhotoUrl === img.url;
                            return (
                              <button
                                key={`proud-pick-${img.url}-${idx}`}
                                type="button"
                                onClick={() => {
                                  isProfileDirtyRef.current = true;
                                  setDraftProudPhotoUrl(img.url);
                                }}
                                className={`w-12 h-12 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                                  selected
                                    ? 'border-[#FF007F] scale-105'
                                    : 'border-[#2A2A35] opacity-75 hover:opacity-100'
                                }`}
                                title={img.name || `Imagen ${idx + 1}`}
                              >
                                <img
                                  src={img.url}
                                  alt={img.name || `Imagen ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  <input
                    type="url"
                    value={draftProudPhotoUrl}
                    onChange={(e) => {
                      isProfileDirtyRef.current = true;
                      setDraftProudPhotoUrl(e.target.value);
                    }}
                    placeholder="O pega aquí la URL directa de tu foto de logro o experiencia"
                    className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                  />

                  <input
                    type="text"
                    maxLength={120}
                    value={draftProudPhotoCaption}
                    onChange={(e) => {
                      isProfileDirtyRef.current = true;
                      setDraftProudPhotoCaption(e.target.value);
                    }}
                    placeholder="Contexto breve opcional (ej. Mi primer bolo en sala, cima del Aneto...)"
                    className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                  />
                </div>

                {/* 3) Obra cultural favorita (desbloqueada tras Etapa 3) */}
                <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Film className="w-4 h-4 text-[#00E5FF] shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-white">
                        3. Obra cultural favorita
                      </p>
                      <p className="text-[11px] text-[#8B8B99]">
                        Canción, videojuego, película, serie o libro · Se desbloquea tras la Etapa 3
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {CULTURAL_WORK_CATEGORIES.map((category) => {
                      const active = draftCulturalCategory === category;
                      return (
                        <button
                          key={category}
                          type="button"
                          onClick={() => {
                            isProfileDirtyRef.current = true;
                            setDraftCulturalCategory(category);
                          }}
                          className={`min-h-[32px] px-3 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF]'
                              : 'bg-[#0F0F13] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                          }`}
                        >
                          {category}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    maxLength={120}
                    value={draftCulturalTitle}
                    onChange={(e) => {
                      isProfileDirtyRef.current = true;
                      setDraftCulturalTitle(e.target.value);
                    }}
                    placeholder="Título y autor/artista (ej. In Rainbows - Radiohead, Hollow Knight, Whiplash...)"
                    className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2 text-sm text-white transition-colors"
                  />

                  <input
                    type="text"
                    maxLength={160}
                    value={draftCulturalNote}
                    onChange={(e) => {
                      isProfileDirtyRef.current = true;
                      setDraftCulturalNote(e.target.value);
                    }}
                    placeholder="Breve motivo opcional (ej. Me marcó muchísimo y siempre vuelvo a ella)"
                    className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                  />
                </div>

                {/* 4) Contacto externo (desbloqueado al completar la Etapa 5) */}
                <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-[#FF007F] shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-white">
                        4. Contacto externo (cierre del recorrido)
                      </p>
                      <p className="text-[11px] text-[#8B8B99]">
                        Solo se revela al completar la Etapa 5 para continuar fuera de la app
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#8B8B99] mb-1">
                        Instagram (@usuario o enlace)
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={draftContactInstagram}
                        onChange={(e) => {
                          isProfileDirtyRef.current = true;
                          setDraftContactInstagram(e.target.value);
                        }}
                        placeholder="@tu_usuario"
                        className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#8B8B99] mb-1">
                        WhatsApp (teléfono con prefijo o enlace)
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={draftContactWhatsapp}
                        onChange={(e) => {
                          isProfileDirtyRef.current = true;
                          setDraftContactWhatsapp(e.target.value);
                        }}
                        placeholder="+34 600 123 456"
                        className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#8B8B99] mb-1">
                        Telegram (@usuario o t.me/...)
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={draftContactTelegram}
                        onChange={(e) => {
                          isProfileDirtyRef.current = true;
                          setDraftContactTelegram(e.target.value);
                        }}
                        placeholder="@tu_telegram"
                        className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#8B8B99] mb-1">
                        Otro medio (nombre y enlace/correo)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          maxLength={48}
                          value={draftContactOtherLabel}
                          onChange={(e) => {
                            isProfileDirtyRef.current = true;
                            setDraftContactOtherLabel(e.target.value);
                          }}
                          placeholder="Email / TikTok"
                          className="w-1/3 bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                        />
                        <input
                          type="text"
                          maxLength={180}
                          value={draftContactOtherValue}
                          onChange={(e) => {
                            isProfileDirtyRef.current = true;
                            setDraftContactOtherValue(e.target.value);
                          }}
                          placeholder="tu@email.com o https://..."
                          className="flex-1 bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Botón principal: Guardar perfil */}
              <button
                type="submit"
                disabled={savingProfile}
                className="w-full min-h-[48px] rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_20px_rgba(0,229,255,0.35)] disabled:opacity-50"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>{savingProfile ? 'Guardando...' : 'Guardar perfil'}</span>
              </button>
            </form>

            {/* Pie de página: Cerrar Sesión y Eliminar mi cuenta definitivamente (#FF007F) */}
            <div className="bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-white text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Cerrar Sesión</span>
              </button>

              <button
                type="button"
                onClick={() => setIsDeleteAccountModalOpen(true)}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#FF007F] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(255,0,127,0.35)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Eliminar mi cuenta definitivamente</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* NAVEGACIÓN INFERIOR EN MÓVIL (Oculta dentro de una experiencia activa en pantalla completa) */}
      <nav
        className={`${
          isMobileExperienceActive ? 'hidden' : 'md:hidden'
        } fixed bottom-0 inset-x-0 z-30 h-14 bg-[#1A1A24]/95 backdrop-blur-md border-t border-[#2A2A35] grid grid-cols-3 items-center`}
      >
        <button
          type="button"
          onClick={() => setActiveSection('explore')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activeSection === 'explore' ? 'text-[#00E5FF]' : 'text-[#8B8B99]'
          }`}
        >
          <Compass className="w-5 h-5" />
          <span className="text-[10px] font-semibold">Explorar</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveSection('matches');
            setMobileExperienceOpen(false);
          }}
          className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activeSection === 'matches' ? 'text-[#00E5FF]' : 'text-[#8B8B99]'
          }`}
        >
          <Sparkles className="w-5 h-5" />
          <span className="text-[10px] font-semibold">Straiks</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('profile')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activeSection === 'profile' ? 'text-[#00E5FF]' : 'text-[#8B8B99]'
          }`}
        >
          <Sliders className="w-5 h-5" />
          <span className="text-[10px] font-semibold">Perfil</span>
        </button>
      </nav>

      {/* MODAL DE VISTA PREVIA DEL PERFIL PROPIO */}
      {isPreviewModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-[440px] h-[620px] flex flex-col gap-3">
            <div className="flex-1 min-h-0">
              <SwipeCard profile={previewProfileItem} isPreview />
            </div>
            <button
              type="button"
              onClick={() => setIsPreviewModalOpen(false)}
              className="min-h-[44px] w-full rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm cursor-pointer"
            >
              Cerrar vista previa
            </button>
          </div>
        </div>
      )}

      {/* MODAL PARA VER EL PERFIL DEL USUARIO DESDE UN STRAIK (SOLO LECTURA) */}
      {inspectedPartnerProfile && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-[440px] h-[620px] flex flex-col gap-3">
            <div className="flex-1 min-h-0">
              <SwipeCard profile={inspectedPartnerProfile} isPreview />
            </div>
            <button
              type="button"
              onClick={() => setInspectedPartnerProfile(null)}
              className="min-h-[44px] w-full rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm cursor-pointer"
            >
              Cerrar perfil
            </button>
          </div>
        </div>
      )}

      {/* MODAL DE CELEBRACIÓN ÉPICA DE NUEVO STRAIK (VISUAL + WEB AUDIO API CHORD) */}
      <MatchCelebrationModal
        match={celebratedMatch}
        currentProfile={currentProfile}
        onStartExperience={(matchedRecord) => {
          setCelebratedMatch(null);
          setSelectedMatchId(matchedRecord.id);
          setMobileExperienceOpen(true);
          setActiveSection('matches');
        }}
        onKeepExploring={() => setCelebratedMatch(null)}
      />

      {/* MODAL DE CONFIRMACIÓN PARA BLOQUEAR USUARIO DESDE EL STRAIK */}
      {matchToBlock && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#1A1A24] border border-red-500/60 rounded-[16px] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400">
              <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center shrink-0">
                <Ban className="w-5 h-5 text-red-400" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  ¿Bloquear a {matchToBlock.partner.full_name}?
                </h3>
                <p className="text-[11px] text-red-400 font-medium">
                  Acción de restricción permanente
                </p>
              </div>
            </div>
            <p className="text-xs text-[#8B8B99] leading-relaxed">
              Al confirmar el bloqueo, se cerrará e interrumpirá inmediatamente esta experiencia compartida, se eliminará el Straik y ninguno de los dos volverá a aparecer en la sección Explorar ni en la lista de Straiks.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={blockingUser}
                onClick={() => setMatchToBlock(null)}
                className="min-h-[42px] px-5 py-2 rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-[#8B8B99] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={blockingUser}
                onClick={handleConfirmBlockUser}
                className="min-h-[42px] px-5 py-2 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer shadow-[0_0_16px_rgba(220,38,38,0.4)] disabled:opacity-50"
              >
                <Ban className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {blockingUser ? 'Bloqueando...' : 'Confirmar bloqueo'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMACIÓN PARA ELIMINAR CUENTA DEFINITIVAMENTE */}
      {isDeleteAccountModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#1A1A24] border border-[#FF007F] rounded-[16px] p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#FF007F]">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold text-white">
                ¿Eliminar mi cuenta definitivamente?
              </h3>
            </div>
            <p className="text-xs text-[#8B8B99] leading-relaxed">
              Esta acción eliminará permanentemente tu cuenta, perfil, archivos multimedia, swipes, straiks y experiencias compartidas. No se puede deshacer.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setIsDeleteAccountModalOpen(false)}
                className="min-h-[42px] px-5 py-2 rounded-full bg-[#0F0F13] border border-[#2A2A35] text-white text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={handleDeleteOwnAccount}
                className="min-h-[42px] px-5 py-2 rounded-full bg-[#FF007F] text-white text-xs font-bold cursor-pointer shadow-[0_0_16px_rgba(255,0,127,0.4)] disabled:opacity-50"
              >
                {deletingAccount ? 'Eliminando...' : 'Sí, eliminar cuenta'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SNACKBAR FLOTANTE */}
      {snackbar && (
        <div className="fixed top-16 right-4 z-50 max-w-md bg-[#1A1A24] border border-[#2A2A35] rounded-xl px-4 py-3 shadow-2xl flex items-center gap-3">
          <div
            className={`w-2 h-6 rounded-full shrink-0 ${
              snackbar.type === 'error' ? 'bg-[#FF007F]' : 'bg-[#00E5FF]'
            }`}
          />
          <p className="text-xs font-medium text-white">{snackbar.message}</p>
        </div>
      )}

      {/* INDICADOR DE MODO OFFLINE (PWA) */}
      <OfflineIndicator />
    </div>
  );
}
