import React, { Suspense, lazy, useState, useEffect, useRef, useCallback } from 'react';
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
  calculateHaversineDistanceKm,
} from './lib/profileUtils';
import {
  CitySpain,
  UserProfile,
  DiscoveryFeedItem,
  MatchRecord,
  SnackbarState,
} from './types/models';
import { useAuthSession } from './hooks/useAuthSession';
import { useProfileEditor } from './hooks/useProfileEditor';
import { useDiscoveryFeed } from './hooks/useDiscoveryFeed';
import { useMatchesAndPresence } from './hooks/useMatchesAndPresence';
import { SwipeCard } from './components/SwipeCard';
import { ModalDialog } from './components/ModalDialog';
import { BrandLogo } from './components/BrandLogo';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LoginView } from './components/views/LoginView';
import { ExploreView } from './components/views/ExploreView';
import { GothicFrame } from './components/GothicFrame';
import {
  GothicButton,
  GothicDivider,
  GothicPanel,
} from './components/GothicPrimitives';

const MatchesView = lazy(() =>
  import('./components/views/MatchesView').then((m) => ({
    default: m.MatchesView,
  }))
);
const ProfileEditorView = lazy(() =>
  import('./components/views/ProfileEditorView').then((m) => ({
    default: m.ProfileEditorView,
  }))
);
const MatchCelebrationModal = lazy(() =>
  import('./components/MatchCelebrationModal').then((m) => ({
    default: m.MatchCelebrationModal,
  }))
);

type MainSection = 'explore' | 'matches' | 'profile';

const SECTION_PATH_MAP: Record<MainSection, string> = {
  explore: '/explore',
  matches: '/matches',
  profile: '/profile',
};

function readSectionFromPathname(pathname: string): MainSection {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase();
  if (normalized === '/matches' || normalized === '/straiks') {
    return 'matches';
  }
  if (normalized === '/profile' || normalized === '/perfil') {
    return 'profile';
  }
  return 'explore';
}

function hasPendingAuthUrlParams(): boolean {
  if (typeof window === 'undefined') return false;
  const search = window.location.search || '';
  const hash = window.location.hash || '';
  return (
    /(?:^|[?&])(code|token_hash|type)=/i.test(search) ||
    /(access_token|refresh_token|type=recovery|error_description)/i.test(hash)
  );
}

export default function App() {
  const [activeSection, setActiveSection] = useState<MainSection>(() =>
    typeof window !== 'undefined'
      ? readSectionFromPathname(window.location.pathname)
      : 'explore'
  );
  const [snackbar, setSnackbar] = useState<SnackbarState | null>(null);
  const snackbarTimerRef = useRef<number | null>(null);

  // Datos de perfil y catálogo municipal desde Supabase
  const [currentProfile, setCurrentProfile] = useState<UserProfile | null>(
    null
  );
  const [loadingProfile, setLoadingProfile] = useState<boolean>(false);
  const [citiesCatalog, setCitiesCatalog] = useState<CitySpain[]>([]);

  // Modales locales de inspección / vista previa
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState<boolean>(false);
  const [inspectedPartnerProfile, setInspectedPartnerProfile] =
    useState<DiscoveryFeedItem | null>(null);
  const partnerProfileReqSeqRef = useRef<number>(0);

  // Refs de coordinación entre hooks desacoplados
  const resetDownstreamSessionRef = useRef<() => void>(() => {});
  const onMutualMatchCreatedRef = useRef<(matchObj: MatchRecord) => void>(
    () => {}
  );
  const onUserBlockedRef = useRef<
    (blockedId: string, targetMatchId: string) => void
  >(() => {});
  const onRealtimeUserBlockedRef = useRef<(otherId: string) => void>(() => {});
  const onUnmatchSuccessRef = useRef<(partnerId: string | null) => void>(
    () => {}
  );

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

  // 1. Sesión Supabase, autenticación, recuperación, cookies y borrado de cuenta
  const auth = useAuthSession({
    onShowSnackbar: showSnackbar,
    onSessionCleared: useCallback(() => {
      resetDownstreamSessionRef.current();
    }, []),
  });

  // 2. Cargar perfil del usuario autenticado (público + campos privados vía RPC) y su municipio actual bajo demanda
  const fetchCitiesAndProfile = useCallback(
    async (userId: string): Promise<boolean> => {
      setLoadingProfile(true);
      try {
        const [profileRes, ownPrivateData] = await Promise.all([
          supabase
            .from('profiles')
            .select(PROFILE_PUBLIC_SELECT)
            .eq('id', userId)
            .maybeSingle(),
          fetchOwnPrivateProfileData().catch(() => null),
        ]);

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

          if (normalizedProfile.city_id !== null) {
            const { data: userCityData, error: userCityError } = await supabase
              .from('cities_spain')
              .select('id, name, province, latitude, longitude')
              .eq('id', normalizedProfile.city_id)
              .maybeSingle();

            if (userCityError) {
              showSnackbar(
                `Error al cargar tu municipio en cities_spain: ${userCityError.message}`,
                'error'
              );
            } else if (userCityData) {
              const loadedCity = userCityData as CitySpain;
              setCitiesCatalog((prev) =>
                prev.some((c) => c.id === loadedCity.id)
                  ? prev.map((c) => (c.id === loadedCity.id ? loadedCity : c))
                  : [...prev, loadedCity]
              );
            }
          }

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
    if (auth.currentUserId) {
      void fetchCitiesAndProfile(auth.currentUserId);
    }
  }, [auth.currentUserId, fetchCitiesAndProfile]);

  // 3. Editor de perfil
  const profileEditor = useProfileEditor({
    currentUserId: auth.currentUserId,
    currentProfile,
    defaultDisplayName: auth.defaultDisplayName,
    citiesCatalog,
    onUpdateCitiesCatalog: setCitiesCatalog,
    onRefreshProfile: fetchCitiesAndProfile,
    onShowSnackbar: showSnackbar,
  });

  // 4. Feed de descubrimiento, swipes y bloqueos bidireccionales
  const discovery = useDiscoveryFeed({
    currentUserId: auth.currentUserId,
    currentProfile,
    isProfileSectionActive: activeSection === 'profile',
    onShowSnackbar: showSnackbar,
    onMutualMatchCreated: useCallback((matchObj: MatchRecord) => {
      onMutualMatchCreatedRef.current(matchObj);
    }, []),
    onUserBlocked: useCallback((blockedId: string, targetMatchId: string) => {
      onUserBlockedRef.current(blockedId, targetMatchId);
    }, []),
  });

  // 5. Straiks, presencia online y suscripciones Realtime (matches + user_blocks)
  const matchesState = useMatchesAndPresence({
    currentUserId: auth.currentUserId,
    blockedUserIdsRef: discovery.blockedUserIdsRef,
    swipedIdsRef: discovery.swipedIdsRef,
    fetchBidirectionalBlockedIds: discovery.fetchBidirectionalBlockedIds,
    onShowSnackbar: showSnackbar,
    onRealtimeUserBlocked: useCallback((otherId: string) => {
      onRealtimeUserBlockedRef.current(otherId);
    }, []),
    onUnmatchSuccess: useCallback((partnerId: string | null) => {
      onUnmatchSuccessRef.current(partnerId);
    }, []),
  });

  // Conectar callbacks de coordinación entre hooks
  onMutualMatchCreatedRef.current = matchesState.registerMutualMatchIfNew;
  onUserBlockedRef.current = (blockedId: string, targetMatchId: string) => {
    matchesState.purgeBlockedUserFromMatches(blockedId, targetMatchId);
    setInspectedPartnerProfile((prev) =>
      prev?.id === blockedId ? null : prev
    );
    setActiveSection('matches');
  };
  onRealtimeUserBlockedRef.current = (otherId: string) => {
    discovery.purgeBlockedUserFromDiscovery(otherId);
    setInspectedPartnerProfile((prev) =>
      prev?.id === otherId ? null : prev
    );
  };
  onUnmatchSuccessRef.current = (partnerId: string | null) => {
    discovery.handlePartnerUnmatched(partnerId);
    if (partnerId) {
      setInspectedPartnerProfile((prev) =>
        prev?.id === partnerId ? null : prev
      );
    }
  };
  resetDownstreamSessionRef.current = () => {
    partnerProfileReqSeqRef.current += 1;
    profileEditor.resetEditorSessionState();
    discovery.resetDiscoverySessionState();
    matchesState.resetMatchesSessionState();
    setCurrentProfile(null);
    setIsPreviewModalOpen(false);
    setInspectedPartnerProfile(null);
    setActiveSection('explore');
  };

  const { setMobileExperienceOpen } = matchesState;

  // Sincronización de rutas SPA (/explore, /matches, /profile) con el historial del navegador
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const nextSection = readSectionFromPathname(window.location.pathname);
      setActiveSection(nextSection);
      if (nextSection !== 'matches') {
        setMobileExperienceOpen(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [setMobileExperienceOpen]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      auth.authInitializing ||
      !auth.session
    ) {
      return;
    }
    if (hasPendingAuthUrlParams()) return;
    const targetPath = SECTION_PATH_MAP[activeSection];
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ section: activeSection }, '', targetPath);
    }
  }, [activeSection, auth.authInitializing, auth.session]);

  // Apertura del perfil de un compañero desde un Straik con cálculo preciso de distancia
  const handleOpenPartnerProfile = useCallback(
    async (partner: MatchRecord['partner']) => {
      const requestSeq = ++partnerProfileReqSeqRef.current;

      let myCity = currentProfile?.city_id
        ? citiesCatalog.find((c) => c.id === currentProfile.city_id)
        : undefined;
      let theirCity = partner.city_id
        ? citiesCatalog.find((c) => c.id === partner.city_id)
        : undefined;

      const missingIds: number[] = [];
      if (currentProfile?.city_id && !myCity) {
        missingIds.push(currentProfile.city_id);
      }
      if (
        partner.city_id &&
        !theirCity &&
        !missingIds.includes(partner.city_id)
      ) {
        missingIds.push(partner.city_id);
      }

      if (missingIds.length > 0) {
        try {
          const { data: fetchedCities } = await supabase
            .from('cities_spain')
            .select('id, name, province, latitude, longitude')
            .in('id', missingIds);

          const resolvedCities = (fetchedCities as CitySpain[] | null) ?? [];
          if (resolvedCities.length > 0) {
            if (currentProfile?.city_id && !myCity) {
              myCity = resolvedCities.find(
                (c) => c.id === currentProfile.city_id
              );
            }
            if (partner.city_id && !theirCity) {
              theirCity = resolvedCities.find((c) => c.id === partner.city_id);
            }
            setCitiesCatalog((prev) => {
              const existingIds = new Set(prev.map((c) => c.id));
              const additions = resolvedCities.filter(
                (c) => !existingIds.has(c.id)
              );
              return additions.length > 0 ? [...prev, ...additions] : prev;
            });
          }
        } catch {
          // Si falla la consulta puntual de coordenadas, mostramos el perfil con distancia nula
        }
      }

      if (requestSeq !== partnerProfileReqSeqRef.current) return;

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
        city_name: partner.city_name ?? theirCity?.name ?? null,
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

  // ============================================================================
  // PANTALLA DE CARGA INICIAL DE SESIÓN
  // ============================================================================
  if (auth.authInitializing) {
    return (
      <div className="min-h-screen bg-[#0F0F13] text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-[#00E5FF] animate-spin" />
      </div>
    );
  }

  // ============================================================================
  // AUTH GUARD ESTRICTO: SI NO HAY SESIÓN EN SUPABASE, MOSTRAR EXCLUSIVAMENTE LOGIN
  // ============================================================================
  if (!auth.session) {
    return (
      <LoginView
        authSubmitting={auth.authSubmitting}
        showCookieBanner={auth.showCookieBanner}
        snackbar={snackbar}
        onEmailSignIn={auth.handleEmailSignIn}
        onEmailSignUp={auth.handleEmailSignUp}
        onRequestPasswordReset={auth.handlePasswordResetRequest}
        onOAuthLogin={auth.handleOAuthLogin}
        onCookieDecision={auth.handleCookieDecision}
      />
    );
  }

  // ============================================================================
  // ESTRUCTURA PRINCIPAL POST-LOGIN (SOLO ACCESIBLE CON SESIÓN REAL EN SUPABASE)
  // ============================================================================
  const isMobileExperienceActive =
    activeSection === 'matches' && matchesState.mobileExperienceOpen;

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
        } sticky top-0 z-30 h-14 px-4 sm:px-6 bg-[#0F0F13]/95 backdrop-blur-md border-b border-[#2A2A35] items-center justify-between gap-4 lg:gap-8 shrink-0`}
      >
        <button
          type="button"
          onClick={() => setActiveSection('explore')}
          className="whitespace-nowrap shrink-0 cursor-pointer flex items-center"
        >
          <BrandLogo />
        </button>

        <nav className="hidden md:flex items-center gap-5 lg:gap-8 text-sm font-medium">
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
              matchesState.setMobileExperienceOpen(false);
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
          <GothicButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={auth.handleSignOut}
            className="shrink-0"
          >
            <LogOut className="w-3.5 h-3.5 text-[#00E5FF]" />
            <span>Cerrar Sesión</span>
          </GothicButton>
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
            hasDiscoveryDisciplines={discovery.hasDiscoveryDisciplines}
            missingOwnDisciplines={
              discovery.discoveryReadiness.missingOwnDisciplines
            }
            missingSeekingDisciplines={
              discovery.discoveryReadiness.missingSeekingDisciplines
            }
            hasProfileCity={discovery.hasProfileCity}
            isAllSpain={discovery.isAllSpain}
            browseAllUsers={discovery.browseAllUsers}
            radiusKm={discovery.radiusKm}
            committedRadiusKm={discovery.committedRadiusKm}
            filterDisciplines={discovery.filterDisciplines}
            activeDiscoveryFilterCount={discovery.activeDiscoveryFilterCount}
            profileSeekingCount={
              currentProfile?.seeking_disciplines?.length ?? 0
            }
            mobileFiltersOpen={discovery.mobileFiltersOpen}
            loadingFeed={discovery.loadingFeed}
            discoveryFeed={discovery.discoveryFeed}
            onOpenProfileEditor={() => setActiveSection('profile')}
            onRadiusChange={(nextVal) => {
              discovery.setRadiusKm(nextVal);
              if (discovery.isAllSpain) {
                discovery.setIsAllSpain(false);
              }
            }}
            onCommitRadius={() => {
              discovery.setIsAllSpain(false);
              discovery.setCommittedRadiusKm(discovery.radiusKm);
            }}
            onToggleAllSpain={() => discovery.setIsAllSpain((prev) => !prev)}
            onEnableAllSpain={() => discovery.setIsAllSpain(true)}
            onChangeBrowseAllUsers={discovery.setBrowseAllUsers}
            onSetMobileFiltersOpen={discovery.setMobileFiltersOpen}
            onChangeFilterDisciplines={discovery.handleChangeFilterDisciplines}
            onClearDiscoveryFilters={discovery.handleClearDiscoveryFilters}
            onApplyProfileSeekingFilters={
              discovery.handleApplyProfileSeekingFilters
            }
            onRefreshFeed={() =>
              void discovery.fetchDiscoveryFeed(
                discovery.committedRadiusKm,
                discovery.isAllSpain,
                discovery.filterDisciplines,
                discovery.browseAllUsers
              )
            }
            onSwipe={discovery.handleSwipe}
          />
        ) : activeSection === 'matches' ? (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center">
                <Loader2 className="w-8 h-8 text-[#00E5FF] animate-spin" />
              </div>
            }
          >
            <MatchesView
              matches={matchesState.matches}
              loadingMatches={matchesState.loadingMatches}
              activeMatch={matchesState.activeMatch}
              currentUserId={auth.currentUserId}
              currentProfile={currentProfile}
              onlineUserIds={matchesState.onlineUserIds}
              mobileExperienceOpen={matchesState.mobileExperienceOpen}
              onSelectMatch={(matchId) => {
                matchesState.setSelectedMatchId(matchId);
                matchesState.setMobileExperienceOpen(true);
              }}
              onBackMobile={() => matchesState.setMobileExperienceOpen(false)}
              onRefreshMatches={matchesState.fetchMatches}
              onOpenExplore={() => setActiveSection('explore')}
              onOpenPartnerProfile={handleOpenPartnerProfile}
              onOpenProfileEditor={() => setActiveSection('profile')}
              onUnmatch={matchesState.handleUnmatch}
              onRequestBlockUser={discovery.handleRequestBlockUser}
              onShowSnackbar={showSnackbar}
            />
          </Suspense>
        ) : (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center">
                <Loader2 className="w-8 h-8 text-[#00E5FF] animate-spin" />
              </div>
            }
          >
            <ProfileEditorView
              editor={profileEditor}
              currentProfile={currentProfile}
              blockedUsers={discovery.blockedUsers}
              loadingBlockedUsers={discovery.loadingBlockedUsers}
              unblockingUserId={discovery.unblockingUserId}
              onUnblockUser={discovery.handleUnblockUser}
              onOpenPreview={() => setIsPreviewModalOpen(true)}
              onSignOut={auth.handleSignOut}
              onOpenDeleteAccountModal={() =>
                auth.setIsDeleteAccountModalOpen(true)
              }
            />
          </Suspense>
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
            matchesState.setMobileExperienceOpen(false);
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
      <ModalDialog
        isOpen={isPreviewModalOpen}
        onClose={() => setIsPreviewModalOpen(false)}
        titleId="preview-profile-modal-title"
        contentClassName="w-full max-w-[440px] h-[min(620px,calc(100dvh-2rem))] flex flex-col gap-3"
      >
        <h3 id="preview-profile-modal-title" className="sr-only">
          Vista previa de tu perfil
        </h3>
        <div className="flex-1 min-h-0">
          <SwipeCard profile={profileEditor.previewProfileItem} isPreview />
        </div>
        <GothicButton
          type="button"
          variant="primary"
          size="md"
          fullWidth
          onClick={() => setIsPreviewModalOpen(false)}
          className="shrink-0"
        >
          Cerrar vista previa
        </GothicButton>
      </ModalDialog>

      {/* MODAL PARA VER EL PERFIL DEL USUARIO DESDE UN STRAIK (SOLO LECTURA) */}
      <ModalDialog
        isOpen={Boolean(inspectedPartnerProfile)}
        onClose={() => setInspectedPartnerProfile(null)}
        titleId="partner-profile-modal-title"
        contentClassName="w-full max-w-[440px] h-[min(620px,calc(100dvh-2rem))] flex flex-col gap-3"
      >
        {inspectedPartnerProfile && (
          <>
            <h3 id="partner-profile-modal-title" className="sr-only">
              Perfil de {inspectedPartnerProfile.full_name}
            </h3>
            <div className="flex-1 min-h-0">
              <SwipeCard profile={inspectedPartnerProfile} isPreview />
            </div>
            <GothicButton
              type="button"
              variant="primary"
              size="md"
              fullWidth
              onClick={() => setInspectedPartnerProfile(null)}
              className="shrink-0"
            >
              Cerrar perfil
            </GothicButton>
          </>
        )}
      </ModalDialog>

      {/* MODAL DE CELEBRACIÓN ÉPICA DE NUEVO STRAIK (VISUAL + WEB AUDIO API CHORD) */}
      {matchesState.celebratedMatch && (
        <Suspense fallback={null}>
          <MatchCelebrationModal
            match={matchesState.celebratedMatch}
            currentProfile={currentProfile}
            onStartExperience={(matchedRecord) => {
              matchesState.setCelebratedMatch(null);
              matchesState.setSelectedMatchId(matchedRecord.id);
              matchesState.setMobileExperienceOpen(true);
              setActiveSection('matches');
            }}
            onKeepExploring={() => matchesState.setCelebratedMatch(null)}
          />
        </Suspense>
      )}

      {/* MODAL DE CONFIRMACIÓN PARA BLOQUEAR USUARIO DESDE EL STRAIK */}
      <ModalDialog
        isOpen={Boolean(discovery.matchToBlock)}
        onClose={() => discovery.setMatchToBlock(null)}
        titleId="block-user-modal-title"
        closeDisabled={discovery.blockingUser}
        closeOnBackdropClick={false}
        contentClassName="w-full max-w-md"
      >
        {discovery.matchToBlock && (
          <GothicPanel
            stroke="var(--status-danger-border)"
            className="w-full shadow-2xl"
            contentClassName="p-6 space-y-4"
          >
            <div className="flex items-center gap-3 text-red-400">
              <GothicFrame
                variant="adQuadratum"
                fill="rgba(220, 38, 38, 0.14)"
                stroke="var(--status-danger-border)"
                strokeWidth={1.25}
                className="w-10 h-10 shrink-0"
                contentClassName="w-full h-full flex items-center justify-center p-[18%]"
              >
                <Ban className="w-5 h-5 text-red-400" />
              </GothicFrame>
              <div className="min-w-0">
                <h3
                  id="block-user-modal-title"
                  className="font-display text-lg font-bold text-white leading-snug break-words"
                >
                  ¿Bloquear a {discovery.matchToBlock.partner.full_name}?
                </h3>
                <p className="text-[11px] text-red-400 font-medium">
                  Restricción inmediata (reversible desde Perfil)
                </p>
              </div>
            </div>
            <GothicDivider />
            <p className="text-xs text-[#8B8B99] leading-relaxed">
              Al confirmar el bloqueo, se cerrará e interrumpirá inmediatamente esta experiencia compartida, se eliminará el Straik y ninguno de los dos volverá a aparecer en la sección Explorar ni en la lista de Straiks.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <GothicButton
                type="button"
                variant="secondary"
                size="sm"
                disabled={discovery.blockingUser}
                onClick={() => discovery.setMatchToBlock(null)}
              >
                Cancelar
              </GothicButton>
              <GothicButton
                type="button"
                variant="danger"
                size="sm"
                disabled={discovery.blockingUser}
                onClick={discovery.handleConfirmBlockUser}
              >
                <Ban className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {discovery.blockingUser
                    ? 'Bloqueando...'
                    : 'Confirmar bloqueo'}
                </span>
              </GothicButton>
            </div>
          </GothicPanel>
        )}
      </ModalDialog>

      {/* MODAL PARA ESTABLECER NUEVA CONTRASEÑA TRAS ENLACE DE RECUPERACIÓN */}
      <ModalDialog
        isOpen={auth.isPasswordRecoveryOpen}
        onClose={auth.handleClosePasswordRecovery}
        titleId="password-recovery-modal-title"
        closeDisabled={auth.updatingPassword}
        closeOnBackdropClick={false}
        contentClassName="w-full max-w-md"
      >
        <GothicPanel
          as="form"
          stroke="var(--accent-cyan)"
          glow="cyan-soft"
          onSubmit={auth.handleCompletePasswordRecovery}
          className="w-full shadow-2xl"
          contentClassName="p-6 space-y-4"
        >
          <div className="space-y-1">
            <h3
              id="password-recovery-modal-title"
              className="font-display text-lg font-bold text-white"
            >
              Restablecer contraseña
            </h3>
            <p className="text-xs text-[#8B8B99] leading-relaxed">
              Introduce tu nueva contraseña para completar la recuperación de tu cuenta.
            </p>
          </div>
          <GothicDivider />
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-[#8B8B99] mb-1.5">
                Nueva contraseña
              </label>
              <GothicFrame
                variant="escociaPanel"
                fill="var(--bg-primary)"
                stroke="var(--border-subtle)"
                cornerRadius={8}
                className="gothic-field w-full"
                contentClassName="px-5 py-3"
              >
                <input
                  type="password"
                  required
                  minLength={6}
                  value={auth.newPassword}
                  onChange={(e) => auth.setNewPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full bg-transparent border-0 focus:outline-none text-sm text-white placeholder-[#8B8B99]"
                />
              </GothicFrame>
            </div>
            <div>
              <label className="block text-xs text-[#8B8B99] mb-1.5">
                Confirmar contraseña
              </label>
              <GothicFrame
                variant="escociaPanel"
                fill="var(--bg-primary)"
                stroke="var(--border-subtle)"
                cornerRadius={8}
                className="gothic-field w-full"
                contentClassName="px-5 py-3"
              >
                <input
                  type="password"
                  required
                  minLength={6}
                  value={auth.confirmNewPassword}
                  onChange={(e) => auth.setConfirmNewPassword(e.target.value)}
                  placeholder="Repite la nueva contraseña"
                  className="w-full bg-transparent border-0 focus:outline-none text-sm text-white placeholder-[#8B8B99]"
                />
              </GothicFrame>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <GothicButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={auth.updatingPassword}
              onClick={auth.handleClosePasswordRecovery}
            >
              Cancelar
            </GothicButton>
            <GothicButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={auth.updatingPassword}
            >
              {auth.updatingPassword ? 'Guardando...' : 'Actualizar contraseña'}
            </GothicButton>
          </div>
        </GothicPanel>
      </ModalDialog>

      {/* MODAL DE CONFIRMACIÓN PARA ELIMINAR CUENTA DEFINITIVAMENTE */}
      <ModalDialog
        isOpen={auth.isDeleteAccountModalOpen}
        onClose={() => auth.setIsDeleteAccountModalOpen(false)}
        titleId="delete-account-modal-title"
        closeDisabled={auth.deletingAccount}
        closeOnBackdropClick={false}
        contentClassName="w-full max-w-md"
      >
        <GothicPanel
          stroke="var(--status-danger-border)"
          className="w-full shadow-2xl"
          contentClassName="p-6 space-y-4"
        >
          <div className="flex items-center gap-3 text-red-400">
            <GothicFrame
              variant="adQuadratum"
              fill="rgba(220, 38, 38, 0.14)"
              stroke="var(--status-danger-border)"
              strokeWidth={1.25}
              className="w-10 h-10 shrink-0"
              contentClassName="w-full h-full flex items-center justify-center p-[18%]"
            >
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            </GothicFrame>
            <h3
              id="delete-account-modal-title"
              className="font-display text-lg font-bold text-white min-w-0 leading-snug"
            >
              ¿Eliminar mi cuenta definitivamente?
            </h3>
          </div>
          <GothicDivider />
          <p className="text-xs text-[#8B8B99] leading-relaxed">
            Esta acción eliminará permanentemente tu cuenta, perfil, archivos multimedia, swipes, Straiks y experiencias compartidas. No se puede deshacer.
          </p>
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <GothicButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={auth.deletingAccount}
              onClick={() => auth.setIsDeleteAccountModalOpen(false)}
            >
              Cancelar
            </GothicButton>
            <GothicButton
              type="button"
              variant="danger"
              size="sm"
              disabled={auth.deletingAccount}
              onClick={auth.handleDeleteOwnAccount}
            >
              {auth.deletingAccount ? 'Eliminando...' : 'Sí, eliminar cuenta'}
            </GothicButton>
          </div>
        </GothicPanel>
      </ModalDialog>

      {/* SNACKBAR FLOTANTE */}
      {snackbar && (
        <div className="fixed top-16 right-4 z-[60] max-w-[calc(100vw-2rem)] sm:max-w-md">
          <GothicPanel
            stroke={
              snackbar.type === 'error'
                ? 'var(--accent-pink)'
                : 'var(--accent-cyan)'
            }
            glow={snackbar.type === 'error' ? 'pink-soft' : 'cyan-soft'}
            cornerRadius={10}
            contentClassName="px-5 py-4 flex items-center gap-3"
          >
            <GothicFrame
              variant="adQuadratum"
              fill={
                snackbar.type === 'error'
                  ? 'var(--accent-pink)'
                  : 'var(--accent-cyan)'
              }
              stroke={
                snackbar.type === 'error'
                  ? 'var(--accent-pink)'
                  : 'var(--accent-cyan)'
              }
              strokeWidth={1}
              className="w-3 h-3 shrink-0"
            />
            <p className="text-xs font-medium text-white min-w-0 break-words">{snackbar.message}</p>
          </GothicPanel>
        </div>
      )}

      {/* INDICADOR DE MODO OFFLINE (PWA) */}
      <OfflineIndicator />
    </div>
  );
}
