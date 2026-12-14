import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import {
  PROFILE_PUBLIC_SELECT,
  buildMatchRecord,
  getErrorMessage,
  normalizeUserProfile,
} from '../lib/profileUtils';
import {
  MatchRecord,
  PresencePayload,
  SupabaseMatchRow,
  UserBlockRow,
  UserProfile,
} from '../types/models';

export interface UseMatchesAndPresenceOptions {
  currentUserId: string | null;
  blockedUserIdsRef: React.MutableRefObject<Set<string>>;
  swipedIdsRef?: React.MutableRefObject<Set<string>>;
  fetchBidirectionalBlockedIds: (uid: string) => Promise<Set<string>>;
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
  onRealtimeUserBlocked?: (otherId: string) => void;
  onUnmatchSuccess?: (partnerId: string | null) => void;
}

export function useMatchesAndPresence({
  currentUserId,
  blockedUserIdsRef,
  swipedIdsRef,
  fetchBidirectionalBlockedIds,
  onShowSnackbar,
  onRealtimeUserBlocked,
  onUnmatchSuccess,
}: UseMatchesAndPresenceOptions) {
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [loadingMatches, setLoadingMatches] = useState<boolean>(false);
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
  const onRealtimeUserBlockedRef = useRef(onRealtimeUserBlocked);
  const onUnmatchSuccessRef = useRef(onUnmatchSuccess);

  matchesRef.current = matches;
  selectedMatchIdRef.current = selectedMatchId;
  onRealtimeUserBlockedRef.current = onRealtimeUserBlocked;
  onUnmatchSuccessRef.current = onUnmatchSuccess;

  const activeMatch = useMemo<MatchRecord | undefined>(
    () => matches.find((m) => m.id === selectedMatchId) || matches[0],
    [matches, selectedMatchId]
  );

  const registerMutualMatchIfNew = useCallback((matchObj: MatchRecord) => {
    if (celebratedMatchIdsRef.current.has(matchObj.id)) return;
    celebratedMatchIdsRef.current.add(matchObj.id);
    setMatches((prev) =>
      prev.some((m) => m.id === matchObj.id) ? prev : [matchObj, ...prev]
    );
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

      setMatches((prev) =>
        prev.filter(
          (m) =>
            m.partner.id !== otherId &&
            (explicitMatchId ? m.id !== explicitMatchId : true)
        )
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
    setMatches([]);
    setLoadingMatches(false);
    setOnlineUserIds(new Set());
    setSelectedMatchId(null);
    setMobileExperienceOpen(false);
    setCelebratedMatch(null);
  }, []);

  // Cargar lista de Straiks reales excluyendo bloqueos bidireccionales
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
        onShowSnackbar(`Error al cargar Straiks: ${error.message}`, 'error');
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
        onShowSnackbar(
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
      onShowSnackbar(
        `Error de red al obtener Straiks: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setLoadingMatches(false);
    }
  }, [currentUserId, fetchBidirectionalBlockedIds, onShowSnackbar]);

  useEffect(() => {
    if (currentUserId) {
      void fetchMatches();
    }
  }, [currentUserId, fetchMatches]);

  // Presencia en tiempo real (Supabase Realtime Presence) para mostrar usuarios activos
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

  // Suscripción Realtime a cambios en `matches` y bloqueos bidireccionales en `user_blocks`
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

            const deletedMatch = matchesRef.current.find(
              (m) => m.id === deletedId
            );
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
            if (activeWasDeleted) {
              setSelectedMatchId(remainingMatches[0]?.id ?? null);
              setMobileExperienceOpen(false);
            }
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
              void fetchMatches();
            }
          } catch {
            if (isActive) {
              void fetchMatches();
            }
          }
        }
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
    fetchBidirectionalBlockedIds,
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
