import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import {
  PROFILE_PUBLIC_SELECT,
  buildMatchRecord,
  buildMatchRecordFromPaginatedRow,
  getErrorMessage,
  isUserRecentlyActive,
  normalizeUserProfile,
} from '../lib/profileUtils';
import {
  MatchRecord,
  PaginatedMatchRpcRow,
  SupabaseMatchRow,
  UserBlockRow,
  UserProfile,
} from '../types/models';

export const MATCHES_PAGE_SIZE = 25;
const ACTIVITY_HEARTBEAT_INTERVAL_MS = 2 * 60 * 1000;
const ACTIVITY_HEARTBEAT_MIN_GAP_MS = 60 * 1000;
const PARTNERS_ACTIVITY_REFRESH_MS = 90 * 1000;

interface MatchesCursor {
  createdAt: string;
  id: string;
}

export interface UseMatchesAndPresenceOptions {
  currentUserId: string | null;
  blockedUserIdsRef: React.MutableRefObject<Set<string>>;
  swipedIdsRef?: React.MutableRefObject<Set<string>>;
  fetchBidirectionalBlockedIds: (
    uid: string,
    forceRefresh?: boolean
  ) => Promise<Set<string>>;
  isMatchesSectionActive?: boolean;
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
  onRealtimeUserBlocked?: (otherId: string) => void;
  onUnmatchSuccess?: (partnerId: string | null) => void;
}

function computeOnlineUserIds(
  matchesList: readonly MatchRecord[],
  activityByPartnerId: ReadonlyMap<string, string>,
  nowMs: number = Date.now()
): Set<string> {
  const activeIds = new Set<string>();
  matchesList.forEach((match) => {
    const partnerId = match.partner.id;
    const latestTimestamp =
      activityByPartnerId.get(partnerId) ?? match.partner.last_active_at;
    if (isUserRecentlyActive(latestTimestamp, nowMs)) {
      activeIds.add(partnerId);
    }
  });
  return activeIds;
}

export function useMatchesAndPresence({
  currentUserId,
  blockedUserIdsRef,
  swipedIdsRef,
  fetchBidirectionalBlockedIds,
  isMatchesSectionActive = false,
  onShowSnackbar,
  onRealtimeUserBlocked,
  onUnmatchSuccess,
}: UseMatchesAndPresenceOptions) {
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [loadingMatches, setLoadingMatches] = useState<boolean>(false);
  const [loadingMoreMatches, setLoadingMoreMatches] = useState<boolean>(false);
  const [hasMoreMatches, setHasMoreMatches] = useState<boolean>(false);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [mobileExperienceOpen, setMobileExperienceOpen] =
    useState<boolean>(false);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(
    () => new Set()
  );
  const [celebratedMatch, setCelebratedMatch] = useState<MatchRecord | null>(
    null
  );

  const celebratedMatchIdsRef = useRef<Set<string>>(new Set());
  const matchesRef = useRef<MatchRecord[]>([]);
  const selectedMatchIdRef = useRef<string | null>(null);
  const matchesCursorRef = useRef<MatchesCursor | null>(null);
  const matchesOffsetRef = useRef<number>(0);
  const loadingMoreRef = useRef<boolean>(false);
  const partnerActivityByIdRef = useRef<Map<string, string>>(new Map());
  const lastHeartbeatAtRef = useRef<number>(0);
  const onRealtimeUserBlockedRef = useRef(onRealtimeUserBlocked);
  const onUnmatchSuccessRef = useRef(onUnmatchSuccess);
  const fetchBidirectionalBlockedIdsRef = useRef(fetchBidirectionalBlockedIds);

  matchesRef.current = matches;
  selectedMatchIdRef.current = selectedMatchId;
  onRealtimeUserBlockedRef.current = onRealtimeUserBlocked;
  onUnmatchSuccessRef.current = onUnmatchSuccess;
  fetchBidirectionalBlockedIdsRef.current = fetchBidirectionalBlockedIds;

  const activeMatch = useMemo<MatchRecord | undefined>(
    () => matches.find((m) => m.id === selectedMatchId) || matches[0],
    [matches, selectedMatchId]
  );

  const syncOnlineUserIdsFromMatches = useCallback(
    (matchesList: readonly MatchRecord[]) => {
      matchesList.forEach((m) => {
        if (m.partner.last_active_at) {
          partnerActivityByIdRef.current.set(
            m.partner.id,
            m.partner.last_active_at
          );
        }
      });
      setOnlineUserIds(
        computeOnlineUserIds(matchesList, partnerActivityByIdRef.current)
      );
    },
    []
  );

  const registerMutualMatchIfNew = useCallback((matchObj: MatchRecord) => {
    if (celebratedMatchIdsRef.current.has(matchObj.id)) return;
    celebratedMatchIdsRef.current.add(matchObj.id);
    if (matchObj.partner.last_active_at) {
      partnerActivityByIdRef.current.set(
        matchObj.partner.id,
        matchObj.partner.last_active_at
      );
    }
    setMatches((prev) => {
      const next = prev.some((m) => m.id === matchObj.id)
        ? prev
        : [matchObj, ...prev];
      setOnlineUserIds(
        computeOnlineUserIds(next, partnerActivityByIdRef.current)
      );
      return next;
    });
    setCelebratedMatch((curr) => (curr?.id === matchObj.id ? curr : matchObj));
  }, []);

  const purgeBlockedUserFromMatches = useCallback(
    (otherId: string, explicitMatchId?: string) => {
      const currentMatches = matchesRef.current;
      const removedMatchIds = new Set(
        currentMatches
          .filter(
            (m) =>
              m.partner.id === otherId ||
              (explicitMatchId ? m.id === explicitMatchId : false)
          )
          .map((m) => m.id)
      );
      const nextMatches = currentMatches.filter(
        (m) =>
          m.partner.id !== otherId &&
          (explicitMatchId ? m.id !== explicitMatchId : true)
      );

      partnerActivityByIdRef.current.delete(otherId);
      setMatches((prev) =>
        prev.filter(
          (m) =>
            m.partner.id !== otherId &&
            (explicitMatchId ? m.id !== explicitMatchId : true)
        )
      );
      setOnlineUserIds(
        computeOnlineUserIds(nextMatches, partnerActivityByIdRef.current)
      );

      if (removedMatchIds.size > 0 || explicitMatchId) {
        const currentSelected = selectedMatchIdRef.current;
        const activeWasRemoved =
          (currentSelected !== null &&
            (removedMatchIds.has(currentSelected) ||
              currentSelected === explicitMatchId)) ||
          (currentSelected === null &&
            (currentMatches[0]?.partner.id === otherId ||
              (explicitMatchId
                ? currentMatches[0]?.id === explicitMatchId
                : false)));

        if (activeWasRemoved) {
          setSelectedMatchId(nextMatches[0]?.id ?? null);
          setMobileExperienceOpen(false);
        }
      }

      setCelebratedMatch((curr) =>
        curr &&
        (curr.partner.id === otherId ||
          removedMatchIds.has(curr.id) ||
          (explicitMatchId ? curr.id === explicitMatchId : false))
          ? null
          : curr
      );
    },
    []
  );

  const resetMatchesSessionState = useCallback(() => {
    celebratedMatchIdsRef.current.clear();
    partnerActivityByIdRef.current.clear();
    matchesCursorRef.current = null;
    matchesOffsetRef.current = 0;
    loadingMoreRef.current = false;
    lastHeartbeatAtRef.current = 0;
    setMatches([]);
    setLoadingMatches(false);
    setLoadingMoreMatches(false);
    setHasMoreMatches(false);
    setOnlineUserIds(new Set());
    setSelectedMatchId(null);
    setMobileExperienceOpen(false);
    setCelebratedMatch(null);
  }, []);

  /**
   * Consulta paginada de respaldo sobre `matches` + `profiles` si la RPC
   * `get_own_matches_paginated` aún no existe en la base de datos.
   */
  const fetchMatchesFallbackPage = useCallback(
    async (
      uid: string,
      offset: number
    ): Promise<{ items: MatchRecord[]; hasMore: boolean } | null> => {
      const blockedIds = await fetchBidirectionalBlockedIdsRef.current(uid);

      const orderedQuery = supabase
        .from('matches')
        .select('id, user1_id, user2_id, created_at')
        .or(`user1_id.eq.${uid},user2_id.eq.${uid}`)
        .order('created_at', { ascending: false });

      const matchesResponse =
        typeof (orderedQuery as { range?: unknown }).range === 'function'
          ? await (
              orderedQuery as unknown as {
                range: (
                  from: number,
                  to: number
                ) => Promise<{ data: unknown; error: { message: string } | null }>;
              }
            ).range(offset, offset + MATCHES_PAGE_SIZE)
          : await orderedQuery;

      const { data: matchRows, error } = matchesResponse;
      if (error) {
        onShowSnackbar(`Error al cargar Straiks: ${error.message}`, 'error');
        return null;
      }

      const rawRows = (matchRows as SupabaseMatchRow[] | null) ?? [];
      const hasMore = rawRows.length > MATCHES_PAGE_SIZE;
      const pageRows = hasMore
        ? rawRows.slice(0, MATCHES_PAGE_SIZE)
        : rawRows;

      const rows = pageRows.filter((r) => {
        const partnerId = r.user1_id === uid ? r.user2_id : r.user1_id;
        return !blockedIds.has(partnerId) && !blockedUserIdsRef.current.has(partnerId);
      });

      if (rows.length === 0) {
        return { items: [], hasMore };
      }

      const partnerIds = rows.map((r) =>
        r.user1_id === uid ? r.user2_id : r.user1_id
      );

      const { data: profilesData, error: profilesError } = await supabase
        .from('profiles')
        .select(PROFILE_PUBLIC_SELECT)
        .in('id', partnerIds);

      if (profilesError) {
        onShowSnackbar(
          `Error al cargar perfiles de Straiks: ${profilesError.message}`,
          'error'
        );
        return null;
      }

      const profileById = new Map<string, UserProfile>();
      ((profilesData as unknown as UserProfile[] | null) ?? []).forEach((p) => {
        if (!blockedIds.has(p.id) && !blockedUserIdsRef.current.has(p.id)) {
          profileById.set(p.id, normalizeUserProfile(p));
        }
      });

      const seenMatchIds = new Set<string>();
      const hydrated: MatchRecord[] = [];
      rows.forEach((row) => {
        if (seenMatchIds.has(row.id)) return;
        const partnerId = row.user1_id === uid ? row.user2_id : row.user1_id;
        if (blockedIds.has(partnerId) || blockedUserIdsRef.current.has(partnerId)) {
          return;
        }
        const partnerProfile = profileById.get(partnerId);
        if (!partnerProfile) return;
        seenMatchIds.add(row.id);
        hydrated.push(buildMatchRecord(row, partnerProfile));
      });

      return { items: hydrated, hasMore };
    },
    [blockedUserIdsRef, onShowSnackbar]
  );

  // Cargar página paginada de Straiks (keyset en 1 sola RPC con respaldo acotado)
  const fetchMatchesPage = useCallback(
    async (mode: 'reset' | 'more') => {
      if (!currentUserId) return;
      if (mode === 'more') {
        if (loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMoreMatches(true);
      } else {
        setLoadingMatches(true);
      }

      try {
        const cursor = mode === 'more' ? matchesCursorRef.current : null;
        const offset = mode === 'more' ? matchesOffsetRef.current : 0;

        let resolvedItems: MatchRecord[] | null = null;
        let resolvedHasMore = false;
        let usedRpc = false;

        try {
          const { data, error } = await supabase.rpc(
            'get_own_matches_paginated',
            {
              p_limit: MATCHES_PAGE_SIZE + 1,
              p_cursor_created_at: cursor?.createdAt ?? null,
              p_cursor_id: cursor?.id ?? null,
            }
          );

          if (!error && Array.isArray(data)) {
            usedRpc = true;
            const rawRows = data as PaginatedMatchRpcRow[];
            resolvedHasMore = rawRows.length > MATCHES_PAGE_SIZE;
            const pageRows = resolvedHasMore
              ? rawRows.slice(0, MATCHES_PAGE_SIZE)
              : rawRows;

            const seenIds = new Set<string>();
            resolvedItems = [];
            for (const row of pageRows) {
              if (!row?.match_id || seenIds.has(row.match_id)) continue;
              if (blockedUserIdsRef.current.has(row.partner_id)) continue;
              seenIds.add(row.match_id);
              resolvedItems.push(buildMatchRecordFromPaginatedRow(row));
            }
          }
        } catch {
          // Respaldo compatible si el entorno todavía no expone la RPC paginada
          usedRpc = false;
        }

        if (!usedRpc) {
          const fallback = await fetchMatchesFallbackPage(currentUserId, offset);
          if (!fallback) return;
          resolvedItems = fallback.items;
          resolvedHasMore = fallback.hasMore;
        }

        const pageItems = resolvedItems ?? [];
        pageItems.forEach((m) => {
          celebratedMatchIdsRef.current.add(m.id);
        });

        const lastPageItem = pageItems[pageItems.length - 1] ?? null;
        if (mode === 'reset') {
          matchesCursorRef.current = lastPageItem
            ? { createdAt: lastPageItem.created_at, id: lastPageItem.id }
            : null;
          matchesOffsetRef.current = pageItems.length;
          setMatches(pageItems);
          setHasMoreMatches(resolvedHasMore);
          syncOnlineUserIdsFromMatches(pageItems);
          setSelectedMatchId((prev) =>
            prev && pageItems.some((m) => m.id === prev)
              ? prev
              : pageItems[0]?.id || null
          );
        } else {
          if (lastPageItem) {
            matchesCursorRef.current = {
              createdAt: lastPageItem.created_at,
              id: lastPageItem.id,
            };
          }
          matchesOffsetRef.current += pageItems.length;
          setHasMoreMatches(resolvedHasMore);
          setMatches((prev) => {
            const existingIds = new Set(prev.map((m) => m.id));
            const additions = pageItems.filter((m) => !existingIds.has(m.id));
            const merged = additions.length > 0 ? [...prev, ...additions] : prev;
            syncOnlineUserIdsFromMatches(merged);
            return merged;
          });
        }
      } catch (err: unknown) {
        onShowSnackbar(
          `Error de red al obtener Straiks: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        if (mode === 'more') {
          loadingMoreRef.current = false;
          setLoadingMoreMatches(false);
        } else {
          setLoadingMatches(false);
        }
      }
    },
    [
      currentUserId,
      blockedUserIdsRef,
      fetchMatchesFallbackPage,
      onShowSnackbar,
      syncOnlineUserIdsFromMatches,
    ]
  );

  const fetchMatches = useCallback(async () => {
    await fetchMatchesPage('reset');
  }, [fetchMatchesPage]);

  const loadMoreMatches = useCallback(async () => {
    if (!hasMoreMatches || loadingMoreRef.current) return;
    await fetchMatchesPage('more');
  }, [fetchMatchesPage, hasMoreMatches]);

  useEffect(() => {
    if (currentUserId) {
      void fetchMatches();
    }
  }, [currentUserId, fetchMatches]);

  // Presencia escalable basada en heartbeat `last_active_at` (sin canal global 'online-users')
  useEffect(() => {
    if (!currentUserId) {
      setOnlineUserIds(new Set());
      return;
    }

    let isActive = true;

    const sendActivityHeartbeat = (force = false) => {
      if (!isActive) return;
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastHeartbeatAtRef.current < ACTIVITY_HEARTBEAT_MIN_GAP_MS) {
        return;
      }
      lastHeartbeatAtRef.current = now;
      void Promise.resolve(supabase.rpc('touch_own_last_active')).catch(
        () => {}
      );
    };

    sendActivityHeartbeat(true);

    const heartbeatTimer = window.setInterval(() => {
      sendActivityHeartbeat(false);
    }, ACTIVITY_HEARTBEAT_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        sendActivityHeartbeat(false);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      isActive = false;
      window.clearInterval(heartbeatTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [currentUserId]);

  // Refresco periódico de actividad solo para los Straiks cargados y cuando la pestaña Straiks está activa
  useEffect(() => {
    if (!currentUserId || !isMatchesSectionActive) return;

    let isActive = true;

    const refreshPartnersActivity = async () => {
      if (!isActive) return;
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      const partnerIds = matchesRef.current
        .map((m) => m.partner.id)
        .slice(0, 100);
      if (partnerIds.length === 0) return;

      try {
        const { data, error } = await supabase.rpc(
          'get_match_partners_activity',
          {
            p_partner_ids: partnerIds,
          }
        );
        if (!isActive || error || !Array.isArray(data)) return;

        (
          data as Array<{ user_id?: string; last_active_at?: string | null }>
        ).forEach((entry) => {
          if (entry?.user_id && typeof entry.last_active_at === 'string') {
            partnerActivityByIdRef.current.set(
              entry.user_id,
              entry.last_active_at
            );
          }
        });

        setOnlineUserIds(
          computeOnlineUserIds(
            matchesRef.current,
            partnerActivityByIdRef.current
          )
        );
      } catch {
        // Silencioso si el servidor no ha aplicado aún la migración o hay microcorte
      }
    };

    void refreshPartnersActivity();

    const refreshTimer = window.setInterval(() => {
      void refreshPartnersActivity();
    }, PARTNERS_ACTIVITY_REFRESH_MS);

    const handleVisibilityChange = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        void refreshPartnersActivity();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      isActive = false;
      window.clearInterval(refreshTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [currentUserId, isMatchesSectionActive]);

  // Suscripción Realtime estrictamente filtrada por usuario en `matches` y `user_blocks`
  useEffect(() => {
    if (!currentUserId) return;
    let isActive = true;

    const handleRealtimeUserBlockInsert = (payload: { new?: unknown }) => {
      if (!isActive) return;
      const row = payload.new as Partial<UserBlockRow> | null;
      if (!row) return;

      const otherId =
        row.blocker_id === currentUserId
          ? row.blocked_id
          : row.blocked_id === currentUserId
            ? row.blocker_id
            : null;
      if (!otherId) return;

      blockedUserIdsRef.current.add(otherId);
      purgeBlockedUserFromMatches(otherId);
      onRealtimeUserBlockedRef.current?.(otherId);
    };

    const handleRealtimeMatchDelete = (payload: { old?: unknown }) => {
      if (!isActive) return;
      const deletedId = (payload.old as { id?: string } | null)?.id;
      if (!deletedId) return;

      const deletedMatch = matchesRef.current.find((m) => m.id === deletedId);
      const deletedPartnerId = deletedMatch?.partner.id ?? null;
      if (
        deletedPartnerId &&
        swipedIdsRef?.current &&
        !blockedUserIdsRef.current.has(deletedPartnerId)
      ) {
        swipedIdsRef.current.delete(deletedPartnerId);
      }

      const remainingMatches = matchesRef.current.filter(
        (m) => m.id !== deletedId
      );
      const activeWasDeleted =
        selectedMatchIdRef.current === deletedId ||
        (selectedMatchIdRef.current === null &&
          matchesRef.current[0]?.id === deletedId);

      setMatches((prev) => prev.filter((m) => m.id !== deletedId));
      setOnlineUserIds(
        computeOnlineUserIds(remainingMatches, partnerActivityByIdRef.current)
      );
      if (activeWasDeleted) {
        setSelectedMatchId(remainingMatches[0]?.id ?? null);
        setMobileExperienceOpen(false);
      }
      setCelebratedMatch((curr) => (curr?.id === deletedId ? null : curr));
    };

    const handleRealtimeMatchInsert = async (payload: { new?: unknown }) => {
      if (!isActive) return;
      const newRow = payload.new as SupabaseMatchRow | null;
      if (!newRow?.id) return;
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
        newRow.user1_id === currentUserId ? newRow.user2_id : newRow.user1_id;

      if (blockedUserIdsRef.current.has(partnerId)) return;

      try {
        const { data: partnerProfile } = await supabase
          .from('profiles')
          .select(PROFILE_PUBLIC_SELECT)
          .eq('id', partnerId)
          .maybeSingle();

        if (!isActive || blockedUserIdsRef.current.has(partnerId)) return;

        if (partnerProfile) {
          const normalizedPartner = normalizeUserProfile(
            partnerProfile as unknown as UserProfile
          );
          if (normalizedPartner.last_active_at) {
            partnerActivityByIdRef.current.set(
              normalizedPartner.id,
              normalizedPartner.last_active_at
            );
          }
          const matchObj = buildMatchRecord(newRow, normalizedPartner);
          setMatches((prev) => {
            const next = prev.some((m) => m.id === matchObj.id)
              ? prev
              : [matchObj, ...prev];
            setOnlineUserIds(
              computeOnlineUserIds(next, partnerActivityByIdRef.current)
            );
            return next;
          });
          setCelebratedMatch((curr) =>
            curr?.id === matchObj.id ? curr : matchObj
          );
        } else {
          void fetchMatches();
        }
      } catch {
        if (isActive) {
          void fetchMatches();
        }
      }
    };

    const channel = supabase
      .channel(`realtime-matches-${currentUserId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'matches',
          filter: `user1_id=eq.${currentUserId}`,
        },
        handleRealtimeMatchInsert
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'matches',
          filter: `user2_id=eq.${currentUserId}`,
        },
        handleRealtimeMatchInsert
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'matches',
          filter: `user1_id=eq.${currentUserId}`,
        },
        handleRealtimeMatchDelete
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'matches',
          filter: `user2_id=eq.${currentUserId}`,
        },
        handleRealtimeMatchDelete
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'user_blocks',
          filter: `blocked_id=eq.${currentUserId}`,
        },
        handleRealtimeUserBlockInsert
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'user_blocks',
          filter: `blocker_id=eq.${currentUserId}`,
        },
        handleRealtimeUserBlockInsert
      )
      .subscribe();

    return () => {
      isActive = false;
      supabase.removeChannel(channel);
    };
  }, [
    currentUserId,
    blockedUserIdsRef,
    swipedIdsRef,
    fetchMatches,
    purgeBlockedUserFromMatches,
  ]);

  const handleUnmatch = useCallback(
    async (matchId: string) => {
      const targetMatch = matchesRef.current.find((m) => m.id === matchId);
      const partnerId = targetMatch?.partner.id ?? null;

      try {
        const { error } = await supabase.rpc('unmatch_straik', {
          p_match_id: matchId,
        });

        if (error) {
          onShowSnackbar(`Error al deshacer Straik: ${error.message}`, 'error');
          return;
        }

        if (partnerId && swipedIdsRef?.current) {
          swipedIdsRef.current.delete(partnerId);
        }

        const nextSelectedMatchId =
          matchesRef.current.find((m) => m.id !== matchId)?.id ?? null;

        setMobileExperienceOpen(false);
        setMatches((prev) => prev.filter((m) => m.id !== matchId));
        setSelectedMatchId((curr) =>
          curr === matchId ? nextSelectedMatchId : curr
        );
        setCelebratedMatch((prev) => (prev?.id === matchId ? null : prev));

        await fetchMatches();
        onUnmatchSuccessRef.current?.(partnerId);
        onShowSnackbar('Straik eliminado correctamente.');
      } catch (err: unknown) {
        onShowSnackbar(
          `Error de red al deshacer Straik: ${getErrorMessage(err)}`,
          'error'
        );
      }
    },
    [fetchMatches, onShowSnackbar, swipedIdsRef]
  );

  return {
    matches,
    loadingMatches,
    loadingMoreMatches,
    hasMoreMatches,
    loadMoreMatches,
    selectedMatchId,
    setSelectedMatchId,
    activeMatch,
    mobileExperienceOpen,
    setMobileExperienceOpen,
    onlineUserIds,
    celebratedMatch,
    setCelebratedMatch,
    fetchMatches,
    handleUnmatch,
    registerMutualMatchIfNew,
    purgeBlockedUserFromMatches,
    resetMatchesSessionState,
  };
}
