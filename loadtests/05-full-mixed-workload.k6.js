import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import {
  SUMMARY_TREND_STATS,
  buildMinimalValidWebpBytes,
  getConfig,
  signUpOrSignIn,
  supabaseHeaders,
  upsertSyntheticProfile,
} from './lib/config.js';

const cfg = getConfig();
const WEBP_BYTES = buildMinimalValidWebpBytes();
const SEED_USERS_COUNT = Number(__ENV.SEED_USERS_COUNT || 24);

const mixedErrors = new Rate('straik_mixed_errors');
const discoveryTrend = new Trend('straik_mixed_discovery_ms', true);
const photoCycleTrend = new Trend('straik_mixed_photo_cycle_ms', true);
const realtimeJoinTrend = new Trend('straik_mixed_realtime_join_ms', true);

// Escalado progresivo por perfil para la carga mixta simultánea
const SCALE_MULTIPLIER =
  cfg.profile === 'stress'
    ? 8
    : cfg.profile === 'medium'
      ? 4
      : cfg.profile === 'small'
        ? 2
        : 1;

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  scenarios: {
    discovery_and_swipes: {
      executor: 'ramping-vus',
      exec: 'runDiscoveryWorkload',
      stages: [
        { duration: '20s', target: 5 * SCALE_MULTIPLIER },
        { duration: '1m', target: 15 * SCALE_MULTIPLIER },
        { duration: '30s', target: 15 * SCALE_MULTIPLIER },
        { duration: '15s', target: 0 },
      ],
    },
    worker_and_r2_photos: {
      executor: 'ramping-vus',
      exec: 'runPhotoWorkload',
      stages: [
        { duration: '20s', target: 2 * SCALE_MULTIPLIER },
        { duration: '1m', target: 6 * SCALE_MULTIPLIER },
        { duration: '30s', target: 6 * SCALE_MULTIPLIER },
        { duration: '15s', target: 0 },
      ],
    },
    realtime_connections: {
      executor: 'ramping-vus',
      exec: 'runRealtimeWorkload',
      stages: [
        { duration: '20s', target: 5 * SCALE_MULTIPLIER },
        { duration: '1m', target: 20 * SCALE_MULTIPLIER },
        { duration: '30s', target: 20 * SCALE_MULTIPLIER },
        { duration: '15s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    straik_mixed_errors: ['rate<0.02'],
    straik_mixed_discovery_ms: ['p(95)<500', 'p(99)<1000'],
    straik_mixed_photo_cycle_ms: ['p(95)<1500', 'p(99)<3000'],
    straik_mixed_realtime_join_ms: ['p(95)<1000', 'p(99)<2000'],
  },
};

export function setup() {
  const cityRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/search_cities_spain`,
    JSON.stringify({ p_query: 'Madrid', p_limit: 1 }),
    { headers: supabaseHeaders(cfg.supabaseAnonKey) }
  );
  const cities = cityRes.status === 200 ? cityRes.json() : [];
  const cityId = Array.isArray(cities) && cities[0]?.id ? cities[0].id : 1;

  const users = [];
  for (let i = 0; i < SEED_USERS_COUNT; i++) {
    const email = `mix-${cfg.runId}-${i}@${cfg.testDomain}`;
    const fullName = `MixedUser ${i}`;
    const auth = signUpOrSignIn(cfg, email, fullName);
    if (!auth.ok) {
      throw new Error(`No se pudo crear usuario mixto ${email}: status ${auth.status}`);
    }
    upsertSyntheticProfile(cfg, auth.accessToken, fullName, cityId, i);
    users.push({ userId: auth.userId, accessToken: auth.accessToken });
  }
  return { users };
}

export function runDiscoveryWorkload(data) {
  const actor = data.users[(__VU - 1) % data.users.length];
  const partner = data.users[(__VU + __ITER) % data.users.length];
  const headers = supabaseHeaders(cfg.supabaseAnonKey, actor.accessToken);

  const feedRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/get_discovery_feed`,
    JSON.stringify({
      p_max_distance_km: 50,
      p_limit: 20,
      p_instruments: null,
      p_genres: null,
      p_seeking_disciplines: null,
      p_level: null,
      p_everywhere: false,
      p_browse_all: false,
    }),
    { headers, tags: { scenario: 'mixed_discovery' } }
  );
  discoveryTrend.add(feedRes.timings.duration);

  const matchesRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/get_own_matches_paginated`,
    JSON.stringify({ p_limit: 20, p_cursor_created_at: null, p_cursor_id: null }),
    { headers, tags: { scenario: 'mixed_matches' } }
  );

  let swipeOk = true;
  if (partner.userId !== actor.userId) {
    const swipeRes = http.post(
      `${cfg.supabaseUrl}/rest/v1/swipes?on_conflict=swiper_id,swiped_id`,
      JSON.stringify({
        swiper_id: actor.userId,
        swiped_id: partner.userId,
        direction: 'like',
      }),
      {
        headers: supabaseHeaders(cfg.supabaseAnonKey, actor.accessToken, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        tags: { scenario: 'mixed_swipe' },
      }
    );
    swipeOk = swipeRes.status === 200 || swipeRes.status === 201 || swipeRes.status === 204;
  }

  const ok =
    check(feedRes, { 'mixed feed 200': (r) => r.status === 200 }) &&
    check(matchesRes, { 'mixed matches 200': (r) => r.status === 200 }) &&
    swipeOk;

  mixedErrors.add(ok ? 0 : 1);
  sleep(0.6);
}

export function runPhotoWorkload(data) {
  const actor = data.users[(__VU - 1) % data.users.length];
  const cycleStart = Date.now();

  const presignRes = http.post(
    `${cfg.baseUrl}/api/photos/presign`,
    JSON.stringify({
      slot: 'gallery',
      contentType: 'image/webp',
      sizeBytes: WEBP_BYTES.byteLength,
    }),
    {
      headers: {
        Origin: cfg.baseUrl,
        Authorization: `Bearer ${actor.accessToken}`,
        'Content-Type': 'application/json',
      },
      tags: { scenario: 'mixed_photo_presign' },
    }
  );

  if (presignRes.status !== 200) {
    mixedErrors.add(1);
    sleep(1);
    return;
  }

  const uploadUrl = presignRes.json('uploadUrl');
  const key = presignRes.json('key');
  const canonicalUrl = presignRes.json('canonicalUrl');

  const putRes = http.put(uploadUrl, WEBP_BYTES.buffer, {
    headers: { 'Content-Type': 'image/webp', Origin: cfg.baseUrl },
    tags: { scenario: 'mixed_r2_put' },
  });

  const confirmRes = http.post(
    `${cfg.baseUrl}/api/photos/confirm`,
    JSON.stringify({ key }),
    {
      headers: {
        Origin: cfg.baseUrl,
        Authorization: `Bearer ${actor.accessToken}`,
        'Content-Type': 'application/json',
      },
      tags: { scenario: 'mixed_photo_confirm' },
    }
  );

  const readRes = http.get(canonicalUrl, {
    tags: { scenario: 'mixed_gallery_read' },
  });

  http.del(`${cfg.baseUrl}/api/photos/object`, JSON.stringify({ key }), {
    headers: {
      Origin: cfg.baseUrl,
      Authorization: `Bearer ${actor.accessToken}`,
      'Content-Type': 'application/json',
    },
    tags: { scenario: 'mixed_photo_delete' },
  });

  photoCycleTrend.add(Date.now() - cycleStart);

  const ok =
    putRes.status === 200 &&
    confirmRes.status === 200 &&
    readRes.status === 200;

  mixedErrors.add(ok ? 0 : 1);
  sleep(1);
}

export function runRealtimeWorkload(data) {
  const actor = data.users[(__VU - 1) % data.users.length];
  const wsBase = cfg.supabaseUrl.replace(/^https?:\/\//i, 'wss://');
  const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(
    cfg.supabaseAnonKey
  )}&vsn=1.0.0`;

  let joined = false;
  const res = ws.connect(wsUrl, {}, function (socket) {
    let joinSentAt = 0;

    socket.on('open', function () {
      joinSentAt = Date.now();
      socket.send(
        JSON.stringify({
          topic: `realtime:matches_sync_${actor.userId}`,
          event: 'phx_join',
          payload: {
            config: {
              postgres_changes: [
                {
                  event: '*',
                  schema: 'public',
                  table: 'matches',
                  filter: `user1_id=eq.${actor.userId}`,
                },
              ],
            },
            access_token: actor.accessToken,
          },
          ref: '1',
        })
      );
    });

    socket.on('message', function (raw) {
      try {
        const msg = JSON.parse(raw);
        if (!joined && msg.event === 'phx_reply' && msg.payload?.status === 'ok') {
          joined = true;
          realtimeJoinTrend.add(Date.now() - joinSentAt);
        }
      } catch {
        // Ignorar
      }
    });

    socket.setTimeout(function () {
      socket.close();
    }, 15000);
  });

  const ok = Boolean(res && res.status === 101 && joined);
  mixedErrors.add(ok ? 0 : 1);
}

export function teardown(data) {
  for (const u of data.users) {
    http.del(`${cfg.baseUrl}/api/photos/account`, null, {
      headers: {
        Origin: cfg.baseUrl,
        Authorization: `Bearer ${u.accessToken}`,
      },
    });
    http.post(
      `${cfg.supabaseUrl}/rest/v1/rpc/delete_own_account`,
      JSON.stringify({}),
      { headers: supabaseHeaders(cfg.supabaseAnonKey, u.accessToken) }
    );
  }
}
