import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import {
  buildMatchRecord,
  getDiscoveryProfileReadiness,
  getErrorMessage,
  getPrimaryImageUrl,
  normalizeDiscoveryFeedRow,
} from '../lib/profileUtils';
import {
  BlockedUserSummary,
  DisciplineSelection,
  DiscoveryFeedItem,
  DiscoveryFeedRpcRow,
  MatchRecord,
  SupabaseMatchRow,
  SwipeDirection,
  UserBlockRow,
  UserProfile,
} from '../types/models';

const DEFAULT_RADIUS_KM = 200;
const DISCOVERY_BATCH_LIMIT = 10;

export interface UseDiscoveryFeedOptions {
  currentUserId: string | null;
  currentProfile: UserProfile | null;
  isProfileSectionActive: boolean;
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
  onMutualMatchCreated?: (matchObj: MatchRecord) => void;
  onUserBlocked?: (blockedId: string, targetMatchId: string) => void;
}

export function useDiscoveryFeed({
  currentUserId,
  currentProfile,
  isProfileSectionActive,
  onShowSnackbar,
  onMutualMatchCreated,
  onUserBlocked,
}: UseDiscoveryFeedOptions) {
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_RADIUS_KM);
  const [committedRadiusKm, setCommittedRadiusKm] =
    useState<number>(DEFAULT_RADIUS_KM);
  const [isAllSpain, setIsAllSpain] = useState<boolean>(false);
  const [browseAllUsers, setBrowseAllUsers] = useState<boolean>(false);
  const [filterDisciplines, setFilterDisciplines] = useState<
    DisciplineSelection[]
  >([]);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [discoveryFeed, setDiscoveryFeed] = useState<DiscoveryFeedItem[]>([]);
  const [loadingFeed, setLoadingFeed] = useState<boolean>(false);

  // Gestión de bloqueos bidireccionales
  const [matchToBlock, setMatchToBlock] = useState<MatchRecord | null>(null);
  const [blockingUser, setBlockingUser] = useState<boolean>(false);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserSummary[]>([]);
  const [loadingBlockedUsers, setLoadingBlockedUsers] =
    useState<boolean>(false);
  const [unblockingUserId, setUnblockingUserId] = useState<string | null>(null);

  const blockedUserIdsRef = useRef<Set<string>>(new Set());
  const swipedIdsRef = useRef<Set<string>>(new Set());
  const feedRequestSeqRef = useRef<number>(0);
  const preloadedImageUrlsRef = useRef<Set<string>>(new Set());

  const onMutualMatchCreatedRef = useRef(onMutualMatchCreated);
  onMutualMatchCreatedRef.current = onMutualMatchCreated;
  const onUserBlockedRef = useRef(onUserBlocked);
  onUserBlockedRef.current = onUserBlocked;

  // Indicadores de preparación del perfil para descubrimiento bidireccional o abierto
  const discoveryReadiness = getDiscoveryProfileReadiness(currentProfile, {
    allowWithoutCity: isAllSpain,
    browseAllUsers,
  });
  const hasDiscoveryDisciplines =
    !discoveryReadiness.missingOwnDisciplines &&
    !discoveryReadiness.missingSeekingDisciplines;
  const hasProfileCity = !discoveryReadiness.missingCity;
  const hasValidDiscoveryProfile = discoveryReadiness.isReady;

  const handleChangeFilterDisciplines = useCallback(
    (next: DisciplineSelection[]) => {
      setFilterDisciplines(next);
    },
    []
  );

  const handleApplyProfileSeekingFilters = useCallback(() => {
    const savedSeeking = currentProfile?.seeking_disciplines ?? [];
    if (savedSeeking.length === 0) return;
    setFilterDisciplines(savedSeeking);
    onShowSnackbar(
      `Aplicadas tus ${savedSeeking.length} preferencias de "Qué busco".`
    );
  }, [currentProfile?.seeking_disciplines, onShowSnackbar]);

  const handleClearDiscoveryFilters = useCallback(() => {
    setFilterDisciplines([]);
  }, []);

  const activeDiscoveryFilterCount = filterDisciplines.length;

  const purgeBlockedUserFromDiscovery = useCallback((blockedId: string) => {
    blockedUserIdsRef.current.add(blockedId);
    setDiscoveryFeed((prev) => prev.filter((item) => item.id !== blockedId));
    setMatchToBlock((curr) => (curr?.partner.id === blockedId ? null : curr));
  }, []);

  const resetDiscoverySessionState = useCallback(() => {
    blockedUserIdsRef.current.clear();
    swipedIdsRef.current.clear();
    feedRequestSeqRef.current += 1;
    preloadedImageUrlsRef.current.clear();
    setDiscoveryFeed([]);
    setLoadingFeed(false);
    setBlockedUsers([]);
    setMatchToBlock(null);
    setBrowseAllUsers(false);
    setFilterDisciplines([]);
    setMobileFiltersOpen(false);
  }, []);

  // Consulta bidireccional de usuarios bloqueados sobre `public.user_blocks`
  const fetchBidirectionalBlockedIds = useCallback(
    async (uid: string): Promise<Set<string>> => {
      try {
        const { data, error } = await supabase
          .from('user_blocks')
          .select('blocker_id, blocked_id')
          .or(`blocker_id.eq.${uid},blocked_id.eq.${uid}`);

        if (error) {
          onShowSnackbar(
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
        onShowSnackbar(
          `Error de red al sincronizar bloqueos: ${getErrorMessage(err)}`,
          'error'
        );
        return new Set<string>(blockedUserIdsRef.current);
      }
    },
    [onShowSnackbar]
  );

  // Cargar lista de usuarios bloqueados por el usuario actual
  const fetchOwnBlockedUsers = useCallback(async () => {
    if (!currentUserId) {
      setBlockedUsers([]);
      return;
    }

    setLoadingBlockedUsers(true);
    try {
      const { data, error } = await supabase.rpc('get_own_blocked_users');
      if (!error && Array.isArray(data)) {
        const normalized: BlockedUserSummary[] = (
          data as Array<Record<string, unknown>>
        )
          .filter((row) => typeof row?.blocked_id === 'string')
          .map((row) => ({
            blocked_id: row.blocked_id as string,
            full_name:
              typeof row.full_name === 'string' ? row.full_name : null,
            created_at:
              typeof row.created_at === 'string' ? row.created_at : null,
          }));
        setBlockedUsers(normalized);
        return;
      }

      // Respaldo compatible si el proyecto aún no ha aplicado la migración 20260506
      const { data: fallbackRows, error: fallbackError } = await supabase
        .from('user_blocks')
        .select('blocked_id, created_at')
        .eq('blocker_id', currentUserId)
        .order('created_at', { ascending: false });

      if (fallbackError) {
        onShowSnackbar(
          `Error al cargar usuarios bloqueados: ${fallbackError.message}`,
          'error'
        );
        return;
      }

      const fallbackNormalized: BlockedUserSummary[] = (
        (fallbackRows as UserBlockRow[] | null) ?? []
      )
        .filter((row) => typeof row.blocked_id === 'string')
        .map((row) => ({
          blocked_id: row.blocked_id,
          full_name: null,
          created_at: row.created_at ?? null,
        }));
      setBlockedUsers(fallbackNormalized);
    } catch (err: unknown) {
      onShowSnackbar(
        `Error de red al cargar usuarios bloqueados: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setLoadingBlockedUsers(false);
    }
  }, [currentUserId, onShowSnackbar]);

  useEffect(() => {
    if (currentUserId && isProfileSectionActive) {
      void fetchOwnBlockedUsers();
    }
  }, [currentUserId, isProfileSectionActive, fetchOwnBlockedUsers]);

  // Llamada real al RPC `get_discovery_feed` con prevención de condiciones de carrera
  const fetchDiscoveryFeed = useCallback(
    async (
      radius: number = committedRadiusKm,
      allSpain: boolean = isAllSpain,
      disciplinesFilter: readonly DisciplineSelection[] = filterDisciplines,
      browseAll: boolean = browseAllUsers
    ) => {
      if (!currentUserId || !hasValidDiscoveryProfile) {
        feedRequestSeqRef.current += 1;
        setDiscoveryFeed([]);
        setLoadingFeed(false);
        return;
      }

      const requestSeq = ++feedRequestSeqRef.current;
      setLoadingFeed(true);
      try {
        const [blockedIds, rpcResponse] = await Promise.all([
          fetchBidirectionalBlockedIds(currentUserId),
          supabase.rpc('get_discovery_feed', {
            p_radius_km: allSpain ? null : radius,
            p_limit: DISCOVERY_BATCH_LIMIT,
            p_instruments: null,
            p_genres: null,
            p_disciplines:
              disciplinesFilter.length > 0 ? disciplinesFilter : null,
            p_level: null,
            p_all_spain: allSpain,
            p_browse_all: browseAll,
          }),
        ]);

        if (requestSeq !== feedRequestSeqRef.current) return;

        const { data, error } = rpcResponse;

        if (error) {
          onShowSnackbar(
            `Error al cargar perfiles cercanos: ${error.message}`,
            'error'
          );
          return;
        }

        const rows = (data as DiscoveryFeedRpcRow[] | null) ?? [];
        const normalizedItems = rows
          .map(normalizeDiscoveryFeedRow)
          .filter(
            (candidate) =>
              !blockedIds.has(candidate.id) &&
              !blockedUserIdsRef.current.has(candidate.id) &&
              !swipedIdsRef.current.has(candidate.id)
          );

        setDiscoveryFeed(normalizedItems);
      } catch (err: unknown) {
        if (requestSeq !== feedRequestSeqRef.current) return;
        onShowSnackbar(
          `Error de red al cargar perfiles cercanos: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        if (requestSeq === feedRequestSeqRef.current) {
          setLoadingFeed(false);
        }
      }
    },
    [
      currentUserId,
      hasValidDiscoveryProfile,
      committedRadiusKm,
      isAllSpain,
      filterDisciplines,
      browseAllUsers,
      fetchBidirectionalBlockedIds,
      onShowSnackbar,
    ]
  );

  useEffect(() => {
    if (currentUserId && hasValidDiscoveryProfile) {
      void fetchDiscoveryFeed(
        committedRadiusKm,
        isAllSpain,
        filterDisciplines,
        browseAllUsers
      );
    }
  }, [
    currentUserId,
    hasValidDiscoveryProfile,
    currentProfile?.city_id,
    currentProfile?.updated_at,
    currentProfile?.disciplines_profile?.length,
    currentProfile?.seeking_disciplines?.length,
    committedRadiusKm,
    isAllSpain,
    filterDisciplines,
    browseAllUsers,
    fetchDiscoveryFeed,
  ]);

  // Precarga en caché de la imagen principal de los siguientes 2 perfiles de la pila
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

  const handleSwipe = useCallback(
    async (candidate: DiscoveryFeedItem, direction: SwipeDirection) => {
      if (!currentUserId) return;

      swipedIdsRef.current.add(candidate.id);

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
          swipedIdsRef.current.delete(candidate.id);
          setDiscoveryFeed((prev) =>
            prev.some((item) => item.id === candidate.id)
              ? prev
              : [candidate, ...prev]
          );
          onShowSnackbar(`Error al registrar swipe: ${error.message}`, 'error');
          return;
        }

        // Comprobación inmediata de Straik mutuo tras un 'like' (respaldo ante latencia o desconexión de Realtime)
        if (direction === 'like') {
          const [orderedUser1, orderedUser2] =
            currentUserId < candidate.id
              ? [currentUserId, candidate.id]
              : [candidate.id, currentUserId];
          try {
            const { data: createdMatch } = await supabase
              .from('matches')
              .select('id, user1_id, user2_id, created_at')
              .eq('user1_id', orderedUser1)
              .eq('user2_id', orderedUser2)
              .maybeSingle();

            if (createdMatch && typeof createdMatch.id === 'string') {
              const partnerAsProfile: UserProfile = {
                id: candidate.id,
                full_name: candidate.full_name,
                bio: candidate.bio,
                level: candidate.level,
                city_id: candidate.city_id,
                instruments: candidate.instruments,
                genres: candidate.genres,
                media_urls: candidate.media_urls,
                disciplines_profile: candidate.disciplines_profile ?? [],
                cities_spain: candidate.city_name
                  ? {
                      name: candidate.city_name,
                      province: candidate.province ?? '',
                    }
                  : null,
              };
              const matchObj = buildMatchRecord(
                createdMatch as SupabaseMatchRow,
                partnerAsProfile
              );
              onMutualMatchCreatedRef.current?.(matchObj);
            }
          } catch {
            // Si falla la comprobación auxiliar, Realtime sincronizará el Straik
          }
        }

        if (remainingCount <= 1) {
          void fetchDiscoveryFeed(
            committedRadiusKm,
            isAllSpain,
            filterDisciplines,
            browseAllUsers
          );
        }
      } catch (err: unknown) {
        swipedIdsRef.current.delete(candidate.id);
        setDiscoveryFeed((prev) =>
          prev.some((item) => item.id === candidate.id)
            ? prev
            : [candidate, ...prev]
        );
        onShowSnackbar(
          `Error de red al guardar swipe: ${getErrorMessage(err)}`,
          'error'
        );
      }
    },
    [
      currentUserId,
      committedRadiusKm,
      isAllSpain,
      filterDisciplines,
      browseAllUsers,
      fetchDiscoveryFeed,
      onShowSnackbar,
    ]
  );

  const handleRequestBlockUser = useCallback((match: MatchRecord) => {
    setMatchToBlock(match);
  }, []);

  const handleConfirmBlockUser = useCallback(async () => {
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
        onShowSnackbar(
          `Error al bloquear usuario: ${userBlockError.message}`,
          'error'
        );
        return;
      }

      // El trigger `on_user_block_created` en PostgreSQL elimina el Straik atómicamente al insertar en `user_blocks`.
      blockedUserIdsRef.current.add(blockedId);
      setMatchToBlock(null);
      setDiscoveryFeed((prev) => prev.filter((item) => item.id !== blockedId));
      onUserBlockedRef.current?.(blockedId, targetMatch.id);

      setBlockedUsers((prev) =>
        prev.some((item) => item.blocked_id === blockedId)
          ? prev
          : [
              {
                blocked_id: blockedId,
                full_name: targetMatch.partner.full_name,
                created_at: new Date().toISOString(),
              },
              ...prev,
            ]
      );

      onShowSnackbar(
        `Has bloqueado a ${targetMatch.partner.full_name}. El Straik y su experiencia han sido eliminados.`
      );
    } catch (err: unknown) {
      onShowSnackbar(
        `Error de red al bloquear usuario: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setBlockingUser(false);
    }
  }, [currentUserId, matchToBlock, onShowSnackbar]);

  const handleUnblockUser = useCallback(
    async (blockedId: string) => {
      if (!currentUserId || unblockingUserId) return;
      setUnblockingUserId(blockedId);
      try {
        const { error } = await supabase
          .from('user_blocks')
          .delete()
          .eq('blocker_id', currentUserId)
          .eq('blocked_id', blockedId);

        if (error) {
          onShowSnackbar(
            `Error al desbloquear usuario: ${error.message}`,
            'error'
          );
          return;
        }

        blockedUserIdsRef.current.delete(blockedId);
        swipedIdsRef.current.delete(blockedId);
        setBlockedUsers((prev) =>
          prev.filter((item) => item.blocked_id !== blockedId)
        );
        onShowSnackbar('Usuario desbloqueado correctamente.');
        if (hasValidDiscoveryProfile) {
          void fetchDiscoveryFeed(
            committedRadiusKm,
            isAllSpain,
            filterDisciplines,
            browseAllUsers
          );
        }
      } catch (err: unknown) {
        onShowSnackbar(
          `Error de red al desbloquear usuario: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setUnblockingUserId(null);
      }
    },
    [
      currentUserId,
      unblockingUserId,
      onShowSnackbar,
      hasValidDiscoveryProfile,
      fetchDiscoveryFeed,
      committedRadiusKm,
      isAllSpain,
      filterDisciplines,
      browseAllUsers,
    ]
  );

  const handlePartnerUnmatched = useCallback(
    (partnerId: string | null) => {
      if (partnerId) {
        swipedIdsRef.current.delete(partnerId);
      }
      if (hasValidDiscoveryProfile) {
        void fetchDiscoveryFeed(
          committedRadiusKm,
          isAllSpain,
          filterDisciplines,
          browseAllUsers
        );
      }
    },
    [
      hasValidDiscoveryProfile,
      fetchDiscoveryFeed,
      committedRadiusKm,
      isAllSpain,
      filterDisciplines,
      browseAllUsers,
    ]
  );

  return {
    radiusKm,
    setRadiusKm,
    committedRadiusKm,
    setCommittedRadiusKm,
    isAllSpain,
    setIsAllSpain,
    browseAllUsers,
    setBrowseAllUsers,
    filterDisciplines,
    mobileFiltersOpen,
    setMobileFiltersOpen,
    discoveryFeed,
    loadingFeed,
    discoveryReadiness,
    hasDiscoveryDisciplines,
    hasProfileCity,
    hasValidDiscoveryProfile,
    activeDiscoveryFilterCount,
    matchToBlock,
    setMatchToBlock,
    blockingUser,
    blockedUsers,
    loadingBlockedUsers,
    unblockingUserId,
    blockedUserIdsRef,
    swipedIdsRef,
    fetchBidirectionalBlockedIds,
    fetchDiscoveryFeed,
    handleChangeFilterDisciplines,
    handleApplyProfileSeekingFilters,
    handleClearDiscoveryFilters,
    handleSwipe,
    handleRequestBlockUser,
    handleConfirmBlockUser,
    handleUnblockUser,
    handlePartnerUnmatched,
    purgeBlockedUserFromDiscovery,
    resetDiscoverySessionState,
  };
}
