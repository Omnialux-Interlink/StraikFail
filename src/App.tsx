import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from 'react';
import { Session } from '@supabase/supabase-js';
import {
  Compass,
  Sliders,
  LogOut,
  AlertTriangle,
  Loader2,
  Ban,
  Sparkles,
} from 'lucide-react';
import { supabase } from './lib/supabase';
import {
  PROFILE_PUBLIC_SELECT,
  fetchOwnPrivateProfileData,
  getErrorMessage,
  normalizeUserProfile,
  normalizeDiscoveryFeedRow,
  isDiscoveryProfileReady,
  buildMatchRecord,
  calculateHaversineDistanceKm,
  getPrimaryImageUrl,
} from './lib/profileUtils';
import {
  DisciplineLevelSearch,
  DisciplineSelection,
  InstrumentType,
  GenreType,
  SwipeDirection,
  CitySpain,
  UserProfile,
  DiscoveryFeedRpcRow,
  DiscoveryFeedItem,
  SupabaseMatchRow,
  MatchRecord,
  SnackbarState,
  UserBlockRow,
  PresencePayload,
} from './types/models';
import { useProfileEditor } from './hooks/useProfileEditor';
import { SwipeCard } from './components/SwipeCard';
import { MatchCelebrationModal } from './components/MatchCelebrationModal';
import { BrandLogo } from './components/BrandLogo';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LoginView, CookieDecision } from './components/views/LoginView';
import { ExploreView } from './components/views/ExploreView';
import { MatchesView } from './components/views/MatchesView';
import { ProfileEditorView } from './components/views/ProfileEditorView';

type MainSection = 'explore' | 'matches' | 'profile';

const COOKIE_CONSENT_STORAGE_KEY = 'straikfail_cookie_consent';
const DEFAULT_RADIUS_KM = 200;
const DISCOVERY_BATCH_LIMIT = 10;

export default function App() {
  // Estado de Autenticación Real en Supabase (Auth Guard Estricto)
  const [session, setSession] = useState<Session | null>(null);
  const [authInitializing, setAuthInitializing] = useState<boolean>(true);
  const [activeSection, setActiveSection] = useState<MainSection>('explore');
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);

  // Política de Cookies (persistida en localStorage)
  const [showCookieBanner, setShowCookieBanner] = useState<boolean>(false);

  // Datos reales desde Supabase
  const [currentProfile, setCurrentProfile] = useState<UserProfile | null>(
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

  const celebratedMatchIdsRef = useRef<Set<string>>(new Set());
  const blockedUserIdsRef = useRef<Set<string>>(new Set());
  const preloadedImageUrlsRef = useRef<Set<string>>(new Set());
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

  // 3. Cargar catálogo `cities_spain` y perfil del usuario autenticado (público + campos privados vía RPC)
  const fetchCitiesAndProfile = useCallback(
    async (userId: string): Promise<boolean> => {
      setLoadingProfile(true);
      try {
        const [citiesRes, profileRes, ownPrivateData] = await Promise.all([
          supabase
            .from('cities_spain')
            .select('id, name, province, latitude, longitude')
            .order('name', { ascending: true }),
          supabase
            .from('profiles')
            .select(PROFILE_PUBLIC_SELECT)
            .eq('id', userId)
            .maybeSingle(),
          fetchOwnPrivateProfileData().catch(() => null),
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
          const normalizedProfile = normalizeUserProfile({
            ...(profileRes.data as unknown as UserProfile),
            favorite_photo_url: ownPrivateData?.favorite_photo_url ?? null,
            proud_photo_url: ownPrivateData?.proud_photo_url ?? null,
            proud_photo_caption: ownPrivateData?.proud_photo_caption ?? null,
            favorite_cultural_work:
              ownPrivateData?.favorite_cultural_work ?? null,
            external_contacts: ownPrivateData?.external_contacts ?? null,
            seeking_disciplines: ownPrivateData?.seeking_disciplines ?? [],
          });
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

  const profileEditor = useProfileEditor({
    currentUserId,
    currentProfile,
    citiesCatalog,
    onUpdateCitiesCatalog: setCitiesCatalog,
    onRefreshProfile: fetchCitiesAndProfile,
    onShowSnackbar: showSnackbar,
  });

  const { resetEditorSessionState } = profileEditor;

  const resetLocalSessionState = useCallback(() => {
    celebratedMatchIdsRef.current.clear();
    blockedUserIdsRef.current.clear();
    preloadedImageUrlsRef.current.clear();
    resetEditorSessionState();
    setCurrentProfile(null);
    setDiscoveryFeed([]);
    setMatches([]);
    setOnlineUserIds(new Set());
    setSelectedMatchId(null);
    setMobileExperienceOpen(false);
    setIsPreviewModalOpen(false);
    setMatchToBlock(null);
    setCelebratedMatch(null);
    setInspectedPartnerProfile(null);
    setFilterDisciplines([]);
    setFilterLevel(null);
    setFilterInstruments([]);
    setFilterGenres([]);
    setActiveSection('explore');
  }, [resetEditorSessionState]);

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
        resetLocalSessionState();
      }
    });

    return () => {
      isActive = false;
      subscription.unsubscribe();
    };
  }, [showSnackbar, resetLocalSessionState]);

  useEffect(() => {
    if (currentUserId) {
      fetchCitiesAndProfile(currentUserId);
    }
  }, [currentUserId, fetchCitiesAndProfile]);

  // Indicadores de preparación del perfil para descubrimiento (modo radio por municipio o modo nacional "Toda España")
  const hasDiscoveryDisciplines = isDiscoveryProfileReady(currentProfile, {
    allowWithoutCity: true,
  });
  const hasProfileCity = Boolean(currentProfile?.city_id);
  const hasValidDiscoveryProfile = isDiscoveryProfileReady(currentProfile, {
    allowWithoutCity: isAllSpain,
  });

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

  // Consulta bidireccional de usuarios bloqueados sobre la tabla unificada `public.user_blocks`
  const fetchBidirectionalBlockedIds = useCallback(
    async (uid: string): Promise<Set<string>> => {
      try {
        const { data, error } = await supabase
          .from('user_blocks')
          .select('blocker_id, blocked_id')
          .or(`blocker_id.eq.${uid},blocked_id.eq.${uid}`);

        if (error) {
          showSnackbar(
            `Error al sincronizar lista de bloqueos: ${error.message}`,
            'error'
          );
          return new Set<string>(blockedUserIdsRef.current);
        }

        const freshBlockedSet = new Set<string>();
        if (Array.isArray(data)) {
          (data as UserBlockRow[]).forEach((row) => {
            const otherId =
              row.blocker_id === uid ? row.blocked_id : row.blocker_id;
            if (otherId) freshBlockedSet.add(otherId);
          });
        }

        blockedUserIdsRef.current = freshBlockedSet;
        return freshBlockedSet;
      } catch (err: unknown) {
        showSnackbar(
          `Error de red al sincronizar bloqueos: ${getErrorMessage(err)}`,
          'error'
        );
        return new Set<string>(blockedUserIdsRef.current);
      }
    },
    [showSnackbar]
  );

  // 4. Llamada real al RPC `get_discovery_feed` en Supabase con búsqueda nacional explícita (`p_all_spain`)
  const fetchDiscoveryFeed = useCallback(
    async (
      radius: number,
      allSpain: boolean = isAllSpain,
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

      setLoadingFeed(true);
      try {
        const [blockedIds, rpcResponse] = await Promise.all([
          fetchBidirectionalBlockedIds(currentUserId),
          supabase.rpc('get_discovery_feed', {
            p_radius_km: allSpain ? null : radius,
            p_limit: DISCOVERY_BATCH_LIMIT,
            p_instruments:
              instrumentsFilter.length > 0 ? instrumentsFilter : null,
            p_genres: genresFilter.length > 0 ? genresFilter : null,
            p_disciplines:
              disciplinesFilter.length > 0 ? disciplinesFilter : null,
            p_level: cleanLevelFilter,
            p_all_spain: allSpain,
          }),
        ]);

        const { data, error } = rpcResponse;

        if (error) {
          showSnackbar(
            `Error al cargar perfiles cercanos: ${error.message}`,
            'error'
          );
          return;
        }

        const rows = (data as DiscoveryFeedRpcRow[] | null) ?? [];
        const normalizedItems = rows
          .map(normalizeDiscoveryFeedRow)
          .filter((candidate) => !blockedIds.has(candidate.id));

        setDiscoveryFeed(normalizedItems);
      } catch (err: unknown) {
        showSnackbar(
          `Error de red al cargar perfiles cercanos: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setLoadingFeed(false);
      }
    },
    [
      currentUserId,
      hasValidDiscoveryProfile,
      isAllSpain,
      filterInstruments,
      filterGenres,
      filterDisciplines,
      filterLevel,
      fetchBidirectionalBlockedIds,
      showSnackbar,
    ]
  );

  useEffect(() => {
    if (currentUserId && hasValidDiscoveryProfile) {
      fetchDiscoveryFeed(
        committedRadiusKm,
        isAllSpain,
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
    committedRadiusKm,
    isAllSpain,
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
        showSnackbar(`Error al cargar Straiks: ${error.message}`, 'error');
        return;
      }

      const allRows = (matchRows as SupabaseMatchRow[] | null) ?? [];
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
        .select(PROFILE_PUBLIC_SELECT)
        .in('id', partnerIds);

      if (profilesError) {
        showSnackbar(
          `Error al cargar perfiles de Straiks: ${profilesError.message}`,
          'error'
        );
        return;
      }

      const profileById = new Map<string, UserProfile>();
      ((profilesData as unknown as UserProfile[] | null) ?? []).forEach((p) => {
        if (!blockedIds.has(p.id)) {
          profileById.set(p.id, normalizeUserProfile(p));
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
        `Error de red al obtener Straiks: ${getErrorMessage(err)}`,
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
      const presenceState = presenceChannel.presenceState<PresencePayload>();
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
              .select(PROFILE_PUBLIC_SELECT)
              .eq('id', partnerId)
              .maybeSingle();

            if (!isActive) return;

            if (partnerProfile) {
              const normalizedPartner = normalizeUserProfile(
                partnerProfile as unknown as UserProfile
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
  const handleEmailSignIn = useCallback(
    async (email: string, password: string) => {
      if (!email.trim() || !password) {
        showSnackbar('Introduce tu correo electrónico y contraseña.', 'error');
        return;
      }

      setAuthSubmitting(true);
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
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
    },
    [showSnackbar]
  );

  const handleEmailSignUp = useCallback(
    async (rawName: string, rawEmail: string, password: string) => {
      const name = rawName.trim();
      const email = rawEmail.trim();
      if (!name || !email || password.length < 6) {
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
          password,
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
    },
    [showSnackbar]
  );

  const handleOAuthLogin = useCallback(
    async (provider: 'google') => {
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
    },
    [showSnackbar]
  );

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

  // ============================================================================
  // MANEJADORES DE EXPLORAR, STRAIKS Y CUENTA
  // ============================================================================
  const handleOpenPartnerProfile = useCallback(
    (partner: MatchRecord['partner']) => {
      const myCity = currentProfile?.city_id
        ? citiesCatalog.find((c) => c.id === currentProfile.city_id)
        : undefined;
      const theirCity = partner.city_id
        ? citiesCatalog.find((c) => c.id === partner.city_id)
        : undefined;

      const distanceKm =
        myCity && theirCity
          ? calculateHaversineDistanceKm(myCity, theirCity)
          : null;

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
        seeking_disciplines: [],
        distance_km: distanceKm,
      });
    },
    [currentProfile?.city_id, citiesCatalog]
  );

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
            committedRadiusKm,
            isAllSpain,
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
      committedRadiusKm,
      isAllSpain,
      filterInstruments,
      filterGenres,
      filterDisciplines,
      filterLevel,
      fetchDiscoveryFeed,
      showSnackbar,
    ]
  );

  const handleUnmatch = useCallback(
    async (matchId: string) => {
      try {
        const { error } = await supabase
          .from('matches')
          .delete()
          .eq('id', matchId);

        if (error) {
          showSnackbar(`Error al deshacer Straik: ${error.message}`, 'error');
          return;
        }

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
          `Error de red al deshacer Straik: ${getErrorMessage(err)}`,
          'error'
        );
      }
    },
    [matches, fetchMatches, showSnackbar]
  );

  const handleRequestBlockUser = useCallback((match: MatchRecord) => {
    setMatchToBlock(match);
  }, []);

  const handleConfirmBlockUser = async () => {
    if (!currentUserId || !matchToBlock) return;

    const targetMatch = matchToBlock;
    const blockedId = targetMatch.partner.id;
    setBlockingUser(true);

    try {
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
        showSnackbar(
          `Error al bloquear usuario: ${userBlockError.message}`,
          'error'
        );
        return;
      }

      const { error: deleteError } = await supabase
        .from('matches')
        .delete()
        .eq('id', targetMatch.id);

      blockedUserIdsRef.current.add(blockedId);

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

  const handleDeleteOwnAccount = async () => {
    setDeletingAccount(true);
    try {
      // Limpieza best-effort en Storage mediante la API oficial antes de eliminar el usuario
      // (en instancias modernas de Supabase, DELETE directo sobre storage.objects está protegido).
      if (currentUserId) {
        try {
          const { data: listedFiles } = await supabase.storage
            .from('profile-media')
            .list(currentUserId, { limit: 1000 });
          const objectPaths = (listedFiles ?? [])
            .filter((entry) => entry.name && !entry.name.endsWith('/'))
            .map((entry) => `${currentUserId}/${entry.name}`);
          if (objectPaths.length > 0) {
            await supabase.storage.from('profile-media').remove(objectPaths);
          }
        } catch {
          // No bloquear el derecho de eliminación de cuenta si falla la limpieza auxiliar
        }
      }

      const { error } = await supabase.rpc('delete_own_account');
      if (error) {
        showSnackbar(`Error al eliminar cuenta: ${error.message}`, 'error');
        return;
      }

      resetLocalSessionState();
      setIsDeleteAccountModalOpen(false);
      setSession(null);

      try {
        await supabase.auth.signOut();
      } catch {
        // Sesión ya cerrada o token revocado al eliminar la cuenta
      }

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

  // Cerrar modales de vista previa o confirmación con la tecla Escape
  useEffect(() => {
    if (
      !isPreviewModalOpen &&
      !inspectedPartnerProfile &&
      !matchToBlock &&
      !isDeleteAccountModalOpen
    ) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isPreviewModalOpen) {
        setIsPreviewModalOpen(false);
      } else if (inspectedPartnerProfile) {
        setInspectedPartnerProfile(null);
      } else if (matchToBlock && !blockingUser) {
        setMatchToBlock(null);
      } else if (isDeleteAccountModalOpen && !deletingAccount) {
        setIsDeleteAccountModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isPreviewModalOpen,
    inspectedPartnerProfile,
    matchToBlock,
    blockingUser,
    isDeleteAccountModalOpen,
    deletingAccount,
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
      <LoginView
        authSubmitting={authSubmitting}
        showCookieBanner={showCookieBanner}
        snackbar={snackbar}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onOAuthLogin={handleOAuthLogin}
        onCookieDecision={handleCookieDecision}
      />
    );
  }

  // ============================================================================
  // ESTRUCTURA PRINCIPAL POST-LOGIN (SOLO ACCESIBLE CON SESIÓN REAL EN SUPABASE)
  // ============================================================================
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
          <ExploreView
            hasDiscoveryDisciplines={hasDiscoveryDisciplines}
            hasProfileCity={hasProfileCity}
            isAllSpain={isAllSpain}
            radiusKm={radiusKm}
            committedRadiusKm={committedRadiusKm}
            filterDisciplines={filterDisciplines}
            filterLevel={filterLevel}
            filterInstruments={filterInstruments}
            filterGenres={filterGenres}
            activeDiscoveryFilterCount={activeDiscoveryFilterCount}
            profileSeekingCount={
              currentProfile?.seeking_disciplines?.length ?? 0
            }
            mobileFiltersOpen={mobileFiltersOpen}
            loadingFeed={loadingFeed}
            discoveryFeed={discoveryFeed}
            onOpenProfileEditor={() => setActiveSection('profile')}
            onRadiusChange={(nextVal) => {
              setRadiusKm(nextVal);
              if (isAllSpain) {
                setIsAllSpain(false);
              }
            }}
            onCommitRadius={() => {
              setIsAllSpain(false);
              setCommittedRadiusKm(radiusKm);
            }}
            onToggleAllSpain={() => setIsAllSpain((prev) => !prev)}
            onEnableAllSpain={() => setIsAllSpain(true)}
            onSetMobileFiltersOpen={setMobileFiltersOpen}
            onChangeFilterDisciplines={handleChangeFilterDisciplines}
            onChangeFilterLevel={handleChangeFilterLevel}
            onToggleFilterInstrument={handleToggleFilterInstrument}
            onToggleFilterGenre={handleToggleFilterGenre}
            onClearDiscoveryFilters={handleClearDiscoveryFilters}
            onApplyProfileSeekingFilters={handleApplyProfileSeekingFilters}
            onRefreshFeed={() =>
              fetchDiscoveryFeed(
                committedRadiusKm,
                isAllSpain,
                filterInstruments,
                filterGenres,
                filterDisciplines,
                filterLevel
              )
            }
            onSwipe={handleSwipe}
          />
        ) : activeSection === 'matches' ? (
          <MatchesView
            matches={matches}
            loadingMatches={loadingMatches}
            activeMatch={activeMatch}
            currentUserId={currentUserId}
            currentProfile={currentProfile}
            onlineUserIds={onlineUserIds}
            mobileExperienceOpen={mobileExperienceOpen}
            onSelectMatch={(matchId) => {
              setSelectedMatchId(matchId);
              setMobileExperienceOpen(true);
            }}
            onBackMobile={() => setMobileExperienceOpen(false)}
            onRefreshMatches={fetchMatches}
            onOpenExplore={() => setActiveSection('explore')}
            onOpenPartnerProfile={handleOpenPartnerProfile}
            onOpenProfileEditor={() => setActiveSection('profile')}
            onUnmatch={handleUnmatch}
            onRequestBlockUser={handleRequestBlockUser}
            onShowSnackbar={showSnackbar}
          />
        ) : (
          <ProfileEditorView
            editor={profileEditor}
            currentProfile={currentProfile}
            onOpenPreview={() => setIsPreviewModalOpen(true)}
            onSignOut={handleSignOut}
            onOpenDeleteAccountModal={() => setIsDeleteAccountModalOpen(true)}
          />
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
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsPreviewModalOpen(false)}
        >
          <div
            className="w-full max-w-[440px] h-[620px] flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex-1 min-h-0">
              <SwipeCard profile={profileEditor.previewProfileItem} isPreview />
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
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInspectedPartnerProfile(null)}
        >
          <div
            className="w-full max-w-[440px] h-[620px] flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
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
              Esta acción eliminará permanentemente tu cuenta, perfil, archivos multimedia, swipes, Straiks y experiencias compartidas. No se puede deshacer.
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
