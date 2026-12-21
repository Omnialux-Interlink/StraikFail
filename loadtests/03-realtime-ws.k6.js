import http from 'k6/http';
import ws from 'k6/ws';
import { check } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import {
  SUMMARY_TREND_STATS,
  getConfig,
  signUpOrSignIn,
  supabaseHeaders,
} from './lib/config.js';

const cfg = getConfig();
const SOCKET_HOLD_MS = Number(__ENV.SOCKET_HOLD_MS || 20000);
const SEED_USERS_COUNT = Number(__ENV.SEED_USERS_COUNT || 16);

const wsConnectErrors = new Rate('straik_realtime_connect_errors');
const wsConnectMs = new Trend('straik_realtime_connect_ms', true);
const wsJoinMs = new Trend('straik_realtime_join_ms', true);
const wsHeartbeatsOk = new Counter('straik_realtime_heartbeats_ok');

export const options = {
  stages: cfg.stages,
  summaryTrendStats: SUMMARY_TREND_STATS,
  thresholds: {
    straik_realtime_connect_errors: ['rate<0.02'],
    straik_realtime_connect_ms: ['p(95)<1000', 'p(99)<2000'],
    straik_realtime_join_ms: ['p(95)<800', 'p(99)<1500'],
  },
};

export function setup() {
  const users = [];
  for (let i = 0; i < SEED_USERS_COUNT; i++) {
    const email = `rt-${cfg.runId}-${i}@${cfg.testDomain}`;
    const auth = signUpOrSignIn(cfg, email, `RealtimeUser ${i}`);
    if (!auth.ok) {
      throw new Error(`No se pudo crear usuario Realtime ${email}: status ${auth.status}`);
    }
    users.push({ userId: auth.userId, accessToken: auth.accessToken });
  }
  return { users };
}

export default function (data) {
  const actor = data.users[(__VU - 1) % data.users.length];
  const wsBase = cfg.supabaseUrl.replace(/^https?:\/\//i, 'wss://');
  const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(
    cfg.supabaseAnonKey
  )}&vsn=1.0.0`;

  const startedAt = Date.now();
  let joinedAt = 0;
  let joinOk = false;

  const res = ws.connect(wsUrl, {}, function (socket) {
    let refCounter = 1;

    socket.on('open', function () {
      wsConnectMs.add(Date.now() - startedAt);
      const joinSentAt = Date.now();

      // Suscripción filtrada estrictamente al usuario (misma arquitectura que Etapa 4)
      socket.send(
        JSON.stringify({
          topic: `realtime:matches_sync_${actor.userId}`,
          event: 'phx_join',
          payload: {
            config: {
              broadcast: { ack: false, self: false },
              presence: { key: '' },
              postgres_changes: [
                {
                  event: '*',
                  schema: 'public',
                  table: 'matches',
                  filter: `user1_id=eq.${actor.userId}`,
                },
                {
                  event: '*',
                  schema: 'public',
                  table: 'matches',
                  filter: `user2_id=eq.${actor.userId}`,
                },
                {
                  event: '*',
                  schema: 'public',
                  table: 'user_blocks',
                  filter: `blocker_id=eq.${actor.userId}`,
                },
                {
                  event: '*',
                  schema: 'public',
                  table: 'user_blocks',
                  filter: `blocked_id=eq.${actor.userId}`,
                },
              ],
            },
            access_token: actor.accessToken,
          },
          ref: String(refCounter++),
        })
      );

      // Heartbeat Phoenix cada 8s durante la retención del socket
      socket.setInterval(function () {
        socket.send(
          JSON.stringify({
            topic: 'phoenix',
            event: 'heartbeat',
            payload: {},
            ref: String(refCounter++),
          })
        );
      }, 8000);

      socket.on('message', function (raw) {
        try {
          const msg = JSON.parse(raw);
          if (msg.event === 'phx_reply' && msg.payload?.status === 'ok') {
            if (msg.topic === 'phoenix') {
              wsHeartbeatsOk.add(1);
            } else if (!joinOk) {
              joinOk = true;
              joinedAt = Date.now() - joinSentAt;
              wsJoinMs.add(joinedAt);
            }
          }
        } catch {
          // Ignorar tramas no JSON
        }
      });
    });

    socket.setTimeout(function () {
      socket.close();
    }, SOCKET_HOLD_MS);
  });

  const ok = check(res, {
    'realtime websocket handshake 101': (r) => r && r.status === 101,
    'realtime filtered channel joined': () => joinOk,
  });

  wsConnectErrors.add(ok ? 0 : 1);
}

export function teardown(data) {
  for (const u of data.users) {
    http.post(
      `${cfg.supabaseUrl}/rest/v1/rpc/delete_own_account`,
      JSON.stringify({}),
      { headers: supabaseHeaders(cfg.supabaseAnonKey, u.accessToken) }
    );
  }
}
