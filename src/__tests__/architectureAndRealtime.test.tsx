import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  renderHook,
  screen,
  fireEvent,
  act,
  waitFor,
  cleanup,
} from '@testing-library/react';
import {
  DiscoveryFeedRpcRow,
  PaginatedMatchRpcRow,
  UserProfile,
} from '../types/models';
import { createInitialStraikExperience } from '../lib/straikExperienceUtils';

interface PostgresListenerEntry {
  channelName: string;
  event: string;
  table: string;
  filter?: string;
  callback: (payload: Record<string, unknown>) => void;
}

const {
  mockRpc,
  mockFrom,
  mockChannel,
  mockRemoveChannel,
  postgresListeners,
  tableHandlers,
} = vi.hoisted(() => {
  const mockRpc = vi.fn();
  const mockRemoveChannel = vi.fn();
  const postgresListeners: PostgresListenerEntry[] = [];
  const tableHandlers: Record<string, (...args: unknown[]) => unknown> = {};

  const mockChannel = vi.fn((channelName: string) => {
    const instance = {
      on: vi.fn(
        (
          type: string,
          config: { event?: string; table?: string; filter?: string },
          callback: (payload: Record<string, unknown>) => void
        ) => {
          if (type === 'postgres_changes' && config.table) {
            postgresListeners.push({
              channelName,
              event: config.event ?? '*',
              table: config.table,
              filter: config.filter,
              callback,
            });
          }
          return instance;
        }
      ),
      subscribe: vi.fn((cb?: (status: string) => void) => {
        if (cb) {
          void Promise.resolve().then(() => cb('SUBSCRIBED'));
        }
        return instance;
      }),
      track: vi.fn().mockResolvedValue('ok'),
      untrack: vi.fn().mockResolvedValue('ok'),
      presenceState: vi.fn().mockReturnValue({}),
    };
    return instance;
  });

  const mockFrom = vi.fn((table: string) => {
    const handler = tableHandlers[table];
    if (handler) {
      return handler();
    }
    throw new Error(`Tabla no mockeada en test: ${table}`);
  });

  return {
    mockRpc,
    mockFrom,
    mockChannel,
    mockRemoveChannel,
    postgresListeners,
    tableHandlers,
  };
});

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
    channel: mockChannel,
    removeChannel: mockRemoveChannel,
  },
}));

import {
  resolveAssociationRoundOnServer,
  resolveImpostorTurnOnServer,
} from '../lib/straikExperienceUtils';
import {
  BLOCKED_USERS_PAGE_SIZE,
  useDiscoveryFeed,
} from '../hooks/useDiscoveryFeed';
import {
  MATCHES_PAGE_SIZE,
  useMatchesAndPresence,
} from '../hooks/useMatchesAndPresence';
import { ModalDialog } from '../components/ModalDialog';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PARTNER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ID = '33333333-3333-4333-8333-333333333333';
const MATCH_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const readyProfile: UserProfile = {
  id: USER_ID,
  full_name: 'Nora',
  bio: 'Pianista',
  level: 'Intermedio',
  city_id: 1,
  instruments: ['Piano'],
  genres: ['Rock'],
  media_urls: [],
  disciplines_profile: [
    {
      id: 'musica-piano',
      label: 'Piano',
      icon: '',
      level: 'Intermedio',
    },
  ],
  seeking_disciplines: [
    {
      id: 'musica-guitarra',
      label: 'Guitarra',
      icon: '',
      level: 'Cualquiera',
    },
  ],
};

function makeFeedRow(id: string, fullName: string): DiscoveryFeedRpcRow {
  return {
    id,
    full_name: fullName,
    bio: `Bio de ${fullName}`,
    level: 'Intermedio',
    city_id: 1,
    city_name: 'Madrid',
    province: 'Madrid',
    instruments: ['Guitarra'],
    genres: ['Rock'],
    media_urls: [],
    disciplines_profile: [
      {
        id: 'musica-guitarra',
        label: 'Guitarra',
        icon: '',
        level: 'Intermedio',
      },
    ],
    distance_km: 4.5,
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('Arquitectura de hooks, resolución asíncrona, Realtime y accesibilidad', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    postgresListeners.length = 0;
    for (const key of Object.keys(tableHandlers)) {
      delete tableHandlers[key];
    }
  });

  afterEach(() => {
    cleanup();
  });

  describe('(a) Resolución asíncrona de Etapas 2 y 3 en servidor', () => {
    it('resolveAssociationRoundOnServer invoca resolve_association_round y normaliza la experiencia devuelta', async () => {
      const serverExp = createInitialStraikExperience(MATCH_ID);
      serverExp.current_stage = 2;
      serverExp.stage_results['2'].outcome = 'won';
      serverExp.stage_results['2'].revealed = true;

      mockRpc.mockResolvedValueOnce({ data: serverExp, error: null });

      const result = await resolveAssociationRoundOnServer(MATCH_ID);

      expect(mockRpc).toHaveBeenCalledWith('resolve_association_round', {
        p_match_id: MATCH_ID,
      });
      expect(result.match_id).toBe(MATCH_ID);
      expect(result.stage_results['2'].revealed).toBe(true);
      expect(result.stage_results['2'].outcome).toBe('won');
    });

    it('resolveImpostorTurnOnServer invoca resolve_impostor_turn y propaga errores de Supabase', async () => {
      const serverExp = createInitialStraikExperience(MATCH_ID);
      serverExp.current_stage = 3;
      serverExp.stage_results['3'].outcome = 'won';
      serverExp.stage_results['3'].revealed = true;

      mockRpc.mockResolvedValueOnce({ data: serverExp, error: null });

      const resolved = await resolveImpostorTurnOnServer(MATCH_ID);
      expect(mockRpc).toHaveBeenCalledWith('resolve_impostor_turn', {
        p_match_id: MATCH_ID,
      });
      expect(resolved.stage_results['3'].revealed).toBe(true);

      const rpcError = { message: 'Turno de impostor ya resuelto' };
      mockRpc.mockResolvedValueOnce({ data: null, error: rpcError });

      await expect(resolveImpostorTurnOnServer(MATCH_ID)).rejects.toEqual(
        rpcError
      );
    });
  });

  describe('(b) Purga en tiempo real de matches y feed al recibir un bloqueo en user_blocks', () => {
    it('elimina al instante matches, selección móvil, celebración y candidatos del feed al recibir INSERT en user_blocks', async () => {
      const onShowSnackbar = vi.fn();

      tableHandlers.user_blocks = () => ({
        select: vi.fn(() => ({
          or: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
      });

      tableHandlers.matches = () => ({
        select: vi.fn(() => ({
          or: vi.fn(() => ({
            order: vi.fn().mockResolvedValue({
              data: [
                {
                  id: MATCH_ID,
                  user1_id: USER_ID,
                  user2_id: PARTNER_ID,
                  created_at: '2026-05-01T10:00:00.000Z',
                },
              ],
              error: null,
            }),
          })),
        })),
      });

      tableHandlers.profiles = () => ({
        select: vi.fn(() => ({
          in: vi.fn().mockResolvedValue({
            data: [
              {
                id: PARTNER_ID,
                full_name: 'Elena',
                bio: 'Guitarrista',
                level: 'Avanzado',
                city_id: 1,
                instruments: ['Guitarra'],
                genres: ['Rock'],
                media_urls: [],
                disciplines_profile: [],
              },
            ],
            error: null,
          }),
        })),
      });

      mockRpc.mockImplementation(async (fnName: string) => {
        if (fnName === 'get_discovery_feed') {
          return {
            data: [
              makeFeedRow(PARTNER_ID, 'Elena'),
              makeFeedRow(OTHER_ID, 'Mateo'),
            ],
            error: null,
          };
        }
        throw new Error(`RPC inesperada: ${fnName}`);
      });

      const { result } = renderHook(() => {
        const discovery = useDiscoveryFeed({
          currentUserId: USER_ID,
          currentProfile: readyProfile,
          isProfileSectionActive: false,
          onShowSnackbar,
        });
        const matchesState = useMatchesAndPresence({
          currentUserId: USER_ID,
          blockedUserIdsRef: discovery.blockedUserIdsRef,
          fetchBidirectionalBlockedIds: discovery.fetchBidirectionalBlockedIds,
          onShowSnackbar,
          onRealtimeUserBlocked: discovery.purgeBlockedUserFromDiscovery,
        });
        return { discovery, matchesState };
      });

      await waitFor(() => {
        expect(result.current.matchesState.matches).toHaveLength(1);
        expect(result.current.discovery.discoveryFeed).toHaveLength(2);
      });

      // Simular que el usuario tiene abierto el match en móvil y la celebración activa
      act(() => {
        result.current.matchesState.setSelectedMatchId(MATCH_ID);
        result.current.matchesState.setMobileExperienceOpen(true);
        result.current.matchesState.setCelebratedMatch(
          result.current.matchesState.matches[0]
        );
      });

      const blockListeners = postgresListeners.filter(
        (entry) => entry.table === 'user_blocks' && entry.event === 'INSERT'
      );
      expect(blockListeners.map((l) => l.filter)).toEqual(
        expect.arrayContaining([
          `blocked_id=eq.${USER_ID}`,
          `blocker_id=eq.${USER_ID}`,
        ])
      );

      const incomingBlockListener = blockListeners.find(
        (entry) => entry.filter === `blocked_id=eq.${USER_ID}`
      );
      expect(incomingBlockListener).toBeDefined();

      // Disparar bloqueo entrante desde PARTNER_ID hacia USER_ID en Realtime
      act(() => {
        incomingBlockListener!.callback({
          eventType: 'INSERT',
          new: {
            blocker_id: PARTNER_ID,
            blocked_id: USER_ID,
          },
        });
      });

      expect(result.current.discovery.blockedUserIdsRef.current.has(PARTNER_ID)).toBe(
        true
      );
      expect(result.current.matchesState.matches).toHaveLength(0);
      expect(result.current.matchesState.selectedMatchId).toBeNull();
      expect(result.current.matchesState.mobileExperienceOpen).toBe(false);
      expect(result.current.matchesState.celebratedMatch).toBeNull();
      expect(
        result.current.discovery.discoveryFeed.map((item) => item.id)
      ).toEqual([OTHER_ID]);
    });
  });

  describe('(c) Exclusión de swipedIdsRef ante respuestas concurrentes del feed', () => {
    it('descarta respuestas obsoletas y excluye candidatos ya deslizados incluso si vuelven en una respuesta concurrente', async () => {
      const onShowSnackbar = vi.fn();
      const firstFeedDeferred = createDeferred<{
        data: DiscoveryFeedRpcRow[];
        error: null;
      }>();
      const secondFeedDeferred = createDeferred<{
        data: DiscoveryFeedRpcRow[];
        error: null;
      }>();
      const thirdFeedDeferred = createDeferred<{
        data: DiscoveryFeedRpcRow[];
        error: null;
      }>();

      let rpcCallIndex = 0;
      mockRpc.mockImplementation((fnName: string) => {
        if (fnName !== 'get_discovery_feed') {
          throw new Error(`RPC inesperada: ${fnName}`);
        }
        rpcCallIndex += 1;
        if (rpcCallIndex === 1) return firstFeedDeferred.promise;
        if (rpcCallIndex === 2) return secondFeedDeferred.promise;
        return thirdFeedDeferred.promise;
      });

      tableHandlers.user_blocks = () => ({
        select: vi.fn(() => ({
          or: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
      });

      tableHandlers.swipes = () => ({
        upsert: vi.fn().mockResolvedValue({ error: null }),
      });

      const { result } = renderHook(() =>
        useDiscoveryFeed({
          currentUserId: USER_ID,
          currentProfile: readyProfile,
          isProfileSectionActive: false,
          onShowSnackbar,
        })
      );

      // Petición #1 (automática al montar) está en vuelo; lanzamos Petición #2 concurrente
      act(() => {
        void result.current.fetchDiscoveryFeed(150, false, []);
      });

      // Resolvemos Petición #2 primero con PARTNER_ID y OTHER_ID
      await act(async () => {
        secondFeedDeferred.resolve({
          data: [
            makeFeedRow(PARTNER_ID, 'Elena'),
            makeFeedRow(OTHER_ID, 'Mateo'),
          ],
          error: null,
        });
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(
          result.current.discoveryFeed.map((item) => item.id)
        ).toEqual([PARTNER_ID, OTHER_ID]);
      });

      // Ahora llega tarde la Petición #1 (obsoleta) con otro candidato: debe ignorarse por secuencia
      await act(async () => {
        firstFeedDeferred.resolve({
          data: [makeFeedRow('99999999-9999-4999-8999-999999999999', 'Obsoleto')],
          error: null,
        });
        await Promise.resolve();
      });

      expect(result.current.discoveryFeed.map((item) => item.id)).toEqual([
        PARTNER_ID,
        OTHER_ID,
      ]);

      // El usuario desliza PARTNER_ID (quedan <= 1 candidatos -> dispara Petición #3)
      const targetCandidate = result.current.discoveryFeed[0];
      await act(async () => {
        await result.current.handleSwipe(targetCandidate, 'pass');
      });

      expect(result.current.swipedIdsRef.current.has(PARTNER_ID)).toBe(true);

      // Petición #3 responde todavía incluyendo a PARTNER_ID (condición de carrera en réplica/red)
      await act(async () => {
        thirdFeedDeferred.resolve({
          data: [
            makeFeedRow(PARTNER_ID, 'Elena'),
            makeFeedRow(OTHER_ID, 'Mateo'),
          ],
          error: null,
        });
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(result.current.loadingFeed).toBe(false);
      });

      // PARTNER_ID queda filtrado definitivamente por swipedIdsRef
      expect(result.current.discoveryFeed.map((item) => item.id)).toEqual([
        OTHER_ID,
      ]);
    });
  });

  describe('(d) Accesibilidad, cierre con Escape y restauración de foco en ModalDialog', () => {
    it('expone atributos ARIA de diálogo, cierra con Escape si no está bloqueado y restaura el foco al disparador', () => {
      function Harness({ closeDisabled = false }: { closeDisabled?: boolean }) {
        const [open, setOpen] = useState(false);
        return (
          <div>
            <button type="button" onClick={() => setOpen(true)}>
              Abrir diálogo
            </button>
            <ModalDialog
              isOpen={open}
              onClose={() => setOpen(false)}
              titleId="test-modal-title"
              closeDisabled={closeDisabled}
            >
              <div>
                <h2 id="test-modal-title">Confirmación de seguridad</h2>
                <button type="button" onClick={() => setOpen(false)}>
                  Aceptar
                </button>
              </div>
            </ModalDialog>
          </div>
        );
      }

      const { rerender } = render(<Harness closeDisabled={false} />);
      const triggerButton = screen.getByRole('button', {
        name: 'Abrir diálogo',
      });
      triggerButton.focus();
      expect(document.activeElement).toBe(triggerButton);

      fireEvent.click(triggerButton);

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(dialog).toHaveAttribute('aria-labelledby', 'test-modal-title');
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Si closeDisabled está activo, Escape NO debe cerrar el diálogo
      rerender(<Harness closeDisabled={true} />);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      // Al volver a habilitar cierre, Escape cierra y restaura foco al botón disparador
      rerender(<Harness closeDisabled={false} />);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(triggerButton);
    });
  });

  describe('(e) Modo abierto «Ver a todo el mundo» y preservación de Straiks al limpiar disciplinas', () => {
    it('useDiscoveryFeed envía p_browse_all: true al activar el modo abierto sin disciplinas en el perfil', async () => {
      const onShowSnackbar = vi.fn();
      const profileWithoutDisciplines: UserProfile = {
        ...readyProfile,
        instruments: [],
        genres: [],
        disciplines_profile: [],
        seeking_disciplines: [],
      };

      tableHandlers.user_blocks = () => ({
        select: vi.fn(() => ({
          or: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
      });

      mockRpc.mockResolvedValue({
        data: [makeFeedRow(OTHER_ID, 'Mateo')],
        error: null,
      });

      const { result } = renderHook(() =>
        useDiscoveryFeed({
          currentUserId: USER_ID,
          currentProfile: profileWithoutDisciplines,
          isProfileSectionActive: false,
          onShowSnackbar,
        })
      );

      // En modo estricto por defecto no dispara el RPC sin disciplinas
      expect(result.current.hasValidDiscoveryProfile).toBe(false);
      expect(mockRpc).not.toHaveBeenCalled();

      // Al activar "Ver a todo el mundo", solicita el feed con p_browse_all: true
      act(() => {
        result.current.setBrowseAllUsers(true);
      });

      await waitFor(() => {
        expect(mockRpc).toHaveBeenCalledWith(
          'get_discovery_feed',
          expect.objectContaining({
            p_browse_all: true,
          })
        );
        expect(result.current.discoveryFeed.map((item) => item.id)).toEqual([
          OTHER_ID,
        ]);
      });
    });

    it('eliminar todas las disciplinas del perfil mantiene intactos los Straiks existentes', async () => {
      const onShowSnackbar = vi.fn();

      tableHandlers.user_blocks = () => ({
        select: vi.fn(() => ({
          or: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
      });

      tableHandlers.matches = () => ({
        select: vi.fn(() => ({
          or: vi.fn(() => ({
            order: vi.fn().mockResolvedValue({
              data: [
                {
                  id: MATCH_ID,
                  user1_id: USER_ID,
                  user2_id: PARTNER_ID,
                  created_at: '2026-05-01T10:00:00.000Z',
                },
              ],
              error: null,
            }),
          })),
        })),
      });

      tableHandlers.profiles = () => ({
        select: vi.fn(() => ({
          in: vi.fn().mockResolvedValue({
            data: [
              {
                id: PARTNER_ID,
                full_name: 'Elena',
                bio: 'Guitarrista',
                level: 'Avanzado',
                city_id: 1,
                instruments: ['Guitarra'],
                genres: ['Rock'],
                media_urls: [],
                disciplines_profile: [],
              },
            ],
            error: null,
          }),
        })),
      });

      mockRpc.mockImplementation(async (fnName: string) => {
        if (fnName === 'get_own_matches_paginated') {
          return {
            data: [
              {
                match_id: MATCH_ID,
                user1_id: USER_ID,
                user2_id: PARTNER_ID,
                created_at: '2026-05-01T10:00:00.000Z',
                partner_id: PARTNER_ID,
                partner_full_name: 'Elena',
                partner_bio: 'Guitarrista',
                partner_level: 'Avanzado',
                partner_city_id: 1,
                partner_city_name: 'Madrid',
                partner_province: 'Madrid',
                partner_instruments: ['Guitarra'],
                partner_genres: ['Rock'],
                partner_media_urls: [],
                partner_disciplines_profile: [],
                partner_last_active_at: null,
              } satisfies PaginatedMatchRpcRow,
            ],
            error: null,
          };
        }
        if (fnName === 'touch_own_last_active') {
          return { data: null, error: null };
        }
        return { data: [], error: null };
      });

      const { result, rerender } = renderHook(
        ({ profile }: { profile: UserProfile }) => {
          const discovery = useDiscoveryFeed({
            currentUserId: USER_ID,
            currentProfile: profile,
            isProfileSectionActive: false,
            onShowSnackbar,
          });
          const matchesState = useMatchesAndPresence({
            currentUserId: USER_ID,
            blockedUserIdsRef: discovery.blockedUserIdsRef,
            fetchBidirectionalBlockedIds:
              discovery.fetchBidirectionalBlockedIds,
            onShowSnackbar,
            onRealtimeUserBlocked: discovery.purgeBlockedUserFromDiscovery,
          });
          return { discovery, matchesState };
        },
        { initialProps: { profile: readyProfile } }
      );

      await waitFor(() => {
        expect(result.current.matchesState.matches).toHaveLength(1);
      });

      // El usuario borra todas sus disciplinas de "Mi perfil" y "Qué busco"
      const clearedProfile: UserProfile = {
        ...readyProfile,
        instruments: [],
        genres: [],
        disciplines_profile: [],
        seeking_disciplines: [],
        updated_at: '2026-05-08T12:00:00.000Z',
      };
      rerender({ profile: clearedProfile });

      // Los Straiks existentes y el match activo permanecen intactos
      expect(result.current.matchesState.matches).toHaveLength(1);
      expect(result.current.matchesState.matches[0].id).toBe(MATCH_ID);
      expect(result.current.matchesState.activeMatch?.id).toBe(MATCH_ID);
    });
  });

  describe('(f) Deshacer Straik (unmatch_straik) y desbloqueo: limpieza de swipedIdsRef y recarga de Explorar', () => {
    it('handleUnmatch invoca unmatch_straik, elimina partner.id de swipedIdsRef y refresca el feed de descubrimiento', async () => {
      const onShowSnackbar = vi.fn();
      let matchRows: Array<{
        id: string;
        user1_id: string;
        user2_id: string;
        created_at: string;
      }> = [
        {
          id: MATCH_ID,
          user1_id: USER_ID,
          user2_id: PARTNER_ID,
          created_at: '2026-05-01T10:00:00.000Z',
        },
      ];

      tableHandlers.user_blocks = () => ({
        select: vi.fn(() => ({
          or: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
      });

      const matchesDeleteSpy = vi.fn();
      tableHandlers.matches = () => ({
        select: vi.fn(() => ({
          or: vi.fn(() => ({
            order: vi.fn().mockImplementation(async () => ({
              data: matchRows,
              error: null,
            })),
          })),
        })),
        delete: matchesDeleteSpy,
      });

      tableHandlers.profiles = () => ({
        select: vi.fn(() => ({
          in: vi.fn().mockResolvedValue({
            data: [
              {
                id: PARTNER_ID,
                full_name: 'Elena',
                bio: 'Guitarrista',
                level: 'Avanzado',
                city_id: 1,
                instruments: ['Guitarra'],
                genres: ['Rock'],
                media_urls: [],
                disciplines_profile: [],
              },
            ],
            error: null,
          }),
        })),
      });

      let feedCalls = 0;
      mockRpc.mockImplementation(async (fnName: string) => {
        if (fnName === 'get_discovery_feed') {
          feedCalls += 1;
          return {
            data:
              feedCalls === 1
                ? [makeFeedRow(OTHER_ID, 'Mateo')]
                : [
                    makeFeedRow(PARTNER_ID, 'Elena'),
                    makeFeedRow(OTHER_ID, 'Mateo'),
                  ],
            error: null,
          };
        }
        if (fnName === 'unmatch_straik') {
          matchRows = [];
          return { data: null, error: null };
        }
        throw new Error(`RPC inesperada: ${fnName}`);
      });

      const { result } = renderHook(() => {
        const discovery = useDiscoveryFeed({
          currentUserId: USER_ID,
          currentProfile: readyProfile,
          isProfileSectionActive: false,
          onShowSnackbar,
        });
        const matchesState = useMatchesAndPresence({
          currentUserId: USER_ID,
          blockedUserIdsRef: discovery.blockedUserIdsRef,
          swipedIdsRef: discovery.swipedIdsRef,
          fetchBidirectionalBlockedIds: discovery.fetchBidirectionalBlockedIds,
          onShowSnackbar,
          onRealtimeUserBlocked: discovery.purgeBlockedUserFromDiscovery,
          onUnmatchSuccess: discovery.handlePartnerUnmatched,
        });
        return { discovery, matchesState };
      });

      await waitFor(() => {
        expect(result.current.matchesState.matches).toHaveLength(1);
        expect(result.current.discovery.discoveryFeed).toHaveLength(1);
      });

      // Simular que PARTNER_ID estaba en swipedIdsRef durante la sesión actual
      result.current.discovery.swipedIdsRef.current.add(PARTNER_ID);
      expect(result.current.discovery.swipedIdsRef.current.has(PARTNER_ID)).toBe(
        true
      );

      await act(async () => {
        await result.current.matchesState.handleUnmatch(MATCH_ID);
      });

      // Debe invocar la RPC autoritativa `unmatch_straik` y NO DELETE directo sobre `matches`
      expect(mockRpc).toHaveBeenCalledWith('unmatch_straik', {
        p_match_id: MATCH_ID,
      });
      expect(matchesDeleteSpy).not.toHaveBeenCalled();

      // PARTNER_ID se elimina de swipedIdsRef y vuelve a aparecer al refrescar Explorar
      expect(result.current.discovery.swipedIdsRef.current.has(PARTNER_ID)).toBe(
        false
      );
      expect(result.current.matchesState.matches).toHaveLength(0);

      await waitFor(() => {
        expect(
          result.current.discovery.discoveryFeed.map((item) => item.id)
        ).toEqual([PARTNER_ID, OTHER_ID]);
      });
    });

    it('handleUnblockUser elimina blockedId de swipedIdsRef antes de recargar el feed', async () => {
      const onShowSnackbar = vi.fn();

      tableHandlers.user_blocks = () => ({
        select: vi.fn(() => ({
          or: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
        delete: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ error: null }),
          })),
        })),
      });

      mockRpc.mockResolvedValue({
        data: [makeFeedRow(PARTNER_ID, 'Elena')],
        error: null,
      });

      const { result } = renderHook(() =>
        useDiscoveryFeed({
          currentUserId: USER_ID,
          currentProfile: readyProfile,
          isProfileSectionActive: false,
          onShowSnackbar,
        })
      );

      await waitFor(() => {
        expect(result.current.loadingFeed).toBe(false);
      });

      result.current.blockedUserIdsRef.current.add(PARTNER_ID);
      result.current.swipedIdsRef.current.add(PARTNER_ID);

      await act(async () => {
        await result.current.handleUnblockUser(PARTNER_ID);
      });

      expect(result.current.blockedUserIdsRef.current.has(PARTNER_ID)).toBe(
        false
      );
      expect(result.current.swipedIdsRef.current.has(PARTNER_ID)).toBe(false);

      await waitFor(() => {
        expect(
          result.current.discoveryFeed.map((item) => item.id)
        ).toContain(PARTNER_ID);
      });
    });
  });

  describe('(g) Escalabilidad Etapa 4: presencia sin canal global, Realtime filtrado, paginación y cero consultas repetidas', () => {
    const makePaginatedMatchRow = (
      index: number,
      lastActiveAt: string | null = null
    ): PaginatedMatchRpcRow => {
      const hex = String(index).padStart(12, '0');
      const partnerId = `44444444-4444-4444-8444-${hex}`;
      const matchId = `bbbbbbbb-bbbb-4bbb-8bbb-${hex}`;
      const createdAt = new Date(
        Date.UTC(2026, 4, 1, 12, 0, 0) - index * 60_000
      ).toISOString();
      return {
        match_id: matchId,
        user1_id: USER_ID,
        user2_id: partnerId,
        created_at: createdAt,
        partner_id: partnerId,
        partner_full_name: `Artista ${index}`,
        partner_bio: `Bio ${index}`,
        partner_level: 'Intermedio',
        partner_city_id: 1,
        partner_city_name: 'Madrid',
        partner_province: 'Madrid',
        partner_instruments: ['Guitarra'],
        partner_genres: ['Rock'],
        partner_media_urls: [],
        partner_disciplines_profile: [],
        partner_last_active_at: lastActiveAt,
      };
    };

    it('elimina el canal global online-users, filtra todos los listeners Realtime de matches por usuario y calcula actividad reciente con last_active_at', async () => {
      const onShowSnackbar = vi.fn();
      const recentIso = new Date(Date.now() - 45_000).toISOString();
      const staleIso = new Date(Date.now() - 20 * 60_000).toISOString();
      const activeRow = makePaginatedMatchRow(1, recentIso);
      const staleRow = makePaginatedMatchRow(2, staleIso);

      const userBlocksSelectSpy = vi.fn(() => ({
        or: vi.fn().mockResolvedValue({ data: [], error: null }),
      }));
      tableHandlers.user_blocks = () => ({
        select: userBlocksSelectSpy,
      });

      const partnerProfileRow: UserProfile = {
        id: OTHER_ID,
        full_name: 'Sofía',
        bio: 'Batería',
        level: 'Avanzado',
        city_id: 1,
        instruments: ['Batería'],
        genres: ['Rock'],
        media_urls: [],
        disciplines_profile: [],
        last_active_at: recentIso,
      };

      tableHandlers.profiles = () => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: partnerProfileRow,
              error: null,
            }),
          })),
        })),
      });

      mockRpc.mockImplementation(async (fnName: string) => {
        if (fnName === 'get_own_matches_paginated') {
          return { data: [activeRow, staleRow], error: null };
        }
        if (fnName === 'touch_own_last_active') {
          return { data: null, error: null };
        }
        if (fnName === 'get_match_partners_activity') {
          return {
            data: [
              { user_id: activeRow.partner_id, last_active_at: recentIso },
              { user_id: staleRow.partner_id, last_active_at: staleIso },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      });

      const blockedUserIdsRef = { current: new Set<string>() };
      const fetchBidirectionalBlockedIds = vi
        .fn()
        .mockResolvedValue(new Set<string>());

      const { result } = renderHook(() =>
        useMatchesAndPresence({
          currentUserId: USER_ID,
          blockedUserIdsRef,
          fetchBidirectionalBlockedIds,
          isMatchesSectionActive: true,
          onShowSnackbar,
        })
      );

      await waitFor(() => {
        expect(result.current.matches).toHaveLength(2);
      });

      // 1. CERO canal global 'online-users'
      const channelNames = mockChannel.mock.calls.map((call) => call[0]);
      expect(channelNames).not.toContain('online-users');
      expect(channelNames).toEqual([`realtime-matches-${USER_ID}`]);

      // 2. Heartbeat escalable touch_own_last_active invocado y actividad reciente calculada
      expect(mockRpc).toHaveBeenCalledWith('touch_own_last_active');
      expect(result.current.onlineUserIds.has(activeRow.partner_id)).toBe(true);
      expect(result.current.onlineUserIds.has(staleRow.partner_id)).toBe(false);

      // 3. Todos los listeners de matches llevan filtro estricto por user1_id / user2_id (CERO listener sin filtro)
      const matchListeners = postgresListeners.filter(
        (entry) => entry.table === 'matches'
      );
      expect(matchListeners).toHaveLength(4);
      expect(matchListeners.every((entry) => Boolean(entry.filter))).toBe(true);
      expect(matchListeners.some((entry) => entry.event === '*')).toBe(false);
      expect(
        matchListeners.map((entry) => `${entry.event}:${entry.filter}`)
      ).toEqual(
        expect.arrayContaining([
          `INSERT:user1_id=eq.${USER_ID}`,
          `INSERT:user2_id=eq.${USER_ID}`,
          `DELETE:user1_id=eq.${USER_ID}`,
          `DELETE:user2_id=eq.${USER_ID}`,
        ])
      );

      // 4. Un INSERT en Realtime hidrata el nuevo Straik sin disparar una consulta extra a user_blocks
      const insertListener = matchListeners.find(
        (entry) =>
          entry.event === 'INSERT' && entry.filter === `user1_id=eq.${USER_ID}`
      );
      expect(insertListener).toBeDefined();

      await act(async () => {
        await insertListener!.callback({
          eventType: 'INSERT',
          new: {
            id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            user1_id: USER_ID,
            user2_id: OTHER_ID,
            created_at: new Date().toISOString(),
          },
        });
      });

      await waitFor(() => {
        expect(result.current.matches).toHaveLength(3);
      });
      expect(fetchBidirectionalBlockedIds).not.toHaveBeenCalled();
      expect(userBlocksSelectSpy).not.toHaveBeenCalled();
    });

    it('pagina Straiks por cursor keyset (MATCHES_PAGE_SIZE = 25) y carga páginas siguientes bajo demanda', async () => {
      const onShowSnackbar = vi.fn();
      const firstPagePlusOne = Array.from(
        { length: MATCHES_PAGE_SIZE + 1 },
        (_, idx) => makePaginatedMatchRow(idx + 1)
      );
      const secondPageRows = [
        makePaginatedMatchRow(MATCHES_PAGE_SIZE + 1),
        makePaginatedMatchRow(MATCHES_PAGE_SIZE + 2),
      ];

      mockRpc.mockImplementation(
        async (
          fnName: string,
          params?: {
            p_limit?: number;
            p_cursor_created_at?: string | null;
            p_cursor_id?: string | null;
          }
        ) => {
          if (fnName === 'touch_own_last_active') {
            return { data: null, error: null };
          }
          if (fnName === 'get_own_matches_paginated') {
            if (!params?.p_cursor_created_at) {
              return { data: firstPagePlusOne, error: null };
            }
            return { data: secondPageRows, error: null };
          }
          return { data: [], error: null };
        }
      );

      const blockedUserIdsRef = { current: new Set<string>() };
      const fetchBidirectionalBlockedIds = vi
        .fn()
        .mockResolvedValue(new Set<string>());
      const { result } = renderHook(() =>
        useMatchesAndPresence({
          currentUserId: USER_ID,
          blockedUserIdsRef,
          fetchBidirectionalBlockedIds,
          onShowSnackbar,
        })
      );

      await waitFor(() => {
        expect(result.current.matches).toHaveLength(MATCHES_PAGE_SIZE);
      });
      expect(result.current.hasMoreMatches).toBe(true);

      const lastItemOfPage1 = result.current.matches[MATCHES_PAGE_SIZE - 1];

      await act(async () => {
        await result.current.loadMoreMatches();
      });

      expect(mockRpc).toHaveBeenCalledWith('get_own_matches_paginated', {
        p_limit: MATCHES_PAGE_SIZE + 1,
        p_cursor_created_at: lastItemOfPage1.created_at,
        p_cursor_id: lastItemOfPage1.id,
      });
      expect(result.current.matches).toHaveLength(MATCHES_PAGE_SIZE + 2);
      expect(result.current.hasMoreMatches).toBe(false);
    });

    it('evita re-consultar user_blocks en recargas repetidas de fetchDiscoveryFeed y pagina usuarios bloqueados', async () => {
      const onShowSnackbar = vi.fn();
      const userBlocksSpy = vi.fn();
      tableHandlers.user_blocks = () => {
        userBlocksSpy();
        return {
          select: vi.fn(() => ({
            or: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
        };
      };

      const blockedPage1PlusOne = Array.from(
        { length: BLOCKED_USERS_PAGE_SIZE + 1 },
        (_, idx) => ({
          blocked_id: `55555555-5555-4555-8555-${String(idx + 1).padStart(12, '0')}`,
          full_name: `Bloqueado ${idx + 1}`,
          created_at: '2026-05-01T10:00:00.000Z',
        })
      );
      const blockedPage2 = [
        {
          blocked_id: `55555555-5555-4555-8555-${String(BLOCKED_USERS_PAGE_SIZE + 1).padStart(12, '0')}`,
          full_name: `Bloqueado ${BLOCKED_USERS_PAGE_SIZE + 1}`,
          created_at: '2026-05-01T09:00:00.000Z',
        },
      ];

      mockRpc.mockImplementation(
        async (
          fnName: string,
          params?: { p_limit?: number; p_offset?: number }
        ) => {
          if (fnName === 'get_discovery_feed') {
            return { data: [makeFeedRow(OTHER_ID, 'Mateo')], error: null };
          }
          if (fnName === 'get_own_blocked_users_paginated') {
            return {
              data:
                (params?.p_offset ?? 0) === 0
                  ? blockedPage1PlusOne
                  : blockedPage2,
              error: null,
            };
          }
          return { data: [], error: null };
        }
      );

      const { result } = renderHook(() =>
        useDiscoveryFeed({
          currentUserId: USER_ID,
          currentProfile: readyProfile,
          isProfileSectionActive: true,
          onShowSnackbar,
        })
      );

      await waitFor(() => {
        expect(result.current.discoveryFeed).toHaveLength(1);
        expect(result.current.blockedUsers).toHaveLength(BLOCKED_USERS_PAGE_SIZE);
      });

      // Múltiples recargas de Explorar NO consultan la tabla user_blocks
      await act(async () => {
        await result.current.fetchDiscoveryFeed(100, false, []);
        await result.current.fetchDiscoveryFeed(250, true, []);
      });
      expect(userBlocksSpy).not.toHaveBeenCalled();

      // Paginación de usuarios bloqueados con offset 30
      expect(result.current.hasMoreBlockedUsers).toBe(true);
      await act(async () => {
        await result.current.loadMoreBlockedUsers();
      });

      expect(mockRpc).toHaveBeenCalledWith('get_own_blocked_users_paginated', {
        p_limit: BLOCKED_USERS_PAGE_SIZE + 1,
        p_offset: BLOCKED_USERS_PAGE_SIZE,
      });
      expect(result.current.blockedUsers).toHaveLength(
        BLOCKED_USERS_PAGE_SIZE + 1
      );
      expect(result.current.hasMoreBlockedUsers).toBe(false);
    });
  });
});

