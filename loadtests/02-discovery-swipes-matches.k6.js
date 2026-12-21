import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import {
  SUMMARY_TREND_STATS,
  getConfig,
  signUpOrSignIn,
  supabaseHeaders,
  upsertSyntheticProfile,
} from './lib/config.js';

const cfg = getConfig();
const SEED_USERS_COUNT = Number(__ENV.SEED_USERS_COUNT || 24);

const flowErrors = new Rate('straik_discovery_errors');
const feedDuration = new Trend('straik_discovery_feed_ms', true);
const swipeDuration = new Trend('straik_swipe_ms', true);
const matchesDuration = new Trend('straik_matches_paginated_ms', true);
const activityDuration = new Trend('straik_activity_rpc_ms', true);
const swipesTotal = new Counter('straik_swipes_executed');

export const options = {
  stages: cfg.stages,
  summaryTrendStats: SUMMARY_TREND_STATS,
  thresholds: {
    http_req_failed: ['rate<0.01'],
    straik_discovery_errors: ['rate<0.01'],
    straik_discovery_feed_ms: ['p(95)<450', 'p(99)<900'],
    straik_swipe_ms: ['p(95)<300', 'p(99)<600'],
    straik_matches_paginated_ms: ['p(95)<250', 'p(99)<500'],
    straik_activity_rpc_ms: ['p(95)<200', 'p(99)<400'],
  },
};

export function setup() {
  // Buscar una ciudad válida (Madrid) en el nuevo proyecto Supabase
  const cityRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/search_cities_spain`,
    JSON.stringify({ p_query: 'Madrid', p_limit: 1 }),
    { headers: supabaseHeaders(cfg.supabaseAnonKey) }
  );
  const cities = cityRes.status === 200 ? cityRes.json() : [];
  const cityId = Array.isArray(cities) && cities[0]?.id ? cities[0].id : 1;

  const users = [];
  for (let i = 0; i < SEED_USERS_COUNT; i++) {
    const email = `disc-${cfg.runId}-${i}@${cfg.testDomain}`;
    const fullName = `DiscoveryUser ${i}`;
    const auth = signUpOrSignIn(cfg, email, fullName);
    if (!auth.ok) {
      throw new Error(`No se pudo crear usuario semilla ${email}: status ${auth.status}`);
    }
    const profileRes = upsertSyntheticProfile(
      cfg,
      auth.accessToken,
      fullName,
      cityId,
      i
    );
    if (profileRes.status !== 200 && profileRes.status !== 204) {
      throw new Error(`No se pudo crear perfil semilla ${email}: status ${profileRes.status}`);
    }
    users.push({
      email,
      userId: auth.userId,
      accessToken: auth.accessToken,
    });
  }

  return { users, cityId };
}

export default function (data) {
  const actor = data.users[(__VU - 1) % data.users.length];
  const partner = data.users[(__VU + __ITER) % data.users.length];
  const headers = supabaseHeaders(cfg.supabaseAnonKey, actor.accessToken);

  // 1. Consulta del feed bidireccional (get_discovery_feed)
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
    { headers, tags: { endpoint: 'rpc_get_discovery_feed' } }
  );
  feedDuration.add(feedRes.timings.duration);
  const feedOk = check(feedRes, {
    'get_discovery_feed 200': (r) => r.status === 200,
    'get_discovery_feed returns array': (r) => Array.isArray(r.json()),
  });

  // 2. Swipe (like / pass) con upsert idempotente
  let swipeOk = true;
  if (partner.userId !== actor.userId) {
    const swipeRes = http.post(
      `${cfg.supabaseUrl}/rest/v1/swipes?on_conflict=swiper_id,swiped_id`,
      JSON.stringify({
        swiper_id: actor.userId,
        swiped_id: partner.userId,
        direction: __ITER % 3 === 0 ? 'pass' : 'like',
      }),
      {
        headers: supabaseHeaders(cfg.supabaseAnonKey, actor.accessToken, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        tags: { endpoint: 'table_swipes_upsert' },
      }
    );
    swipeDuration.add(swipeRes.timings.duration);
    swipesTotal.add(1);
    swipeOk = check(swipeRes, {
      'swipe upsert 201/200/204': (r) =>
        r.status === 200 || r.status === 201 || r.status === 204,
    });
  }

  // 3. Consulta paginada keyset de Straiks activos (get_own_matches_paginated)
  const matchesRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/get_own_matches_paginated`,
    JSON.stringify({
      p_limit: 20,
      p_cursor_created_at: null,
      p_cursor_id: null,
    }),
    { headers, tags: { endpoint: 'rpc_get_own_matches_paginated' } }
  );
  matchesDuration.add(matchesRes.timings.duration);
  const matchesOk = check(matchesRes, {
    'get_own_matches_paginated 200': (r) => r.status === 200,
  });

  // 4. Latido ligero de actividad y consulta de actividad de parejas
  const touchRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/touch_own_last_active`,
    JSON.stringify({}),
    { headers, tags: { endpoint: 'rpc_touch_own_last_active' } }
  );
  activityDuration.add(touchRes.timings.duration);

  const partnersRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/get_match_partners_activity`,
    JSON.stringify({ p_partner_ids: [partner.userId] }),
    { headers, tags: { endpoint: 'rpc_get_match_partners_activity' } }
  );
  activityDuration.add(partnersRes.timings.duration);

  const activityOk = check(touchRes, {
    'touch_own_last_active 200/204': (r) => r.status === 200 || r.status === 204,
  }) && check(partnersRes, {
    'get_match_partners_activity 200': (r) => r.status === 200,
  });

  flowErrors.add(feedOk && swipeOk && matchesOk && activityOk ? 0 : 1);
  sleep(0.4);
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
