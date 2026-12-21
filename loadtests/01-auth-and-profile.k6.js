import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import {
  SUMMARY_TREND_STATS,
  getConfig,
  signUpOrSignIn,
  supabaseHeaders,
  upsertSyntheticProfile,
} from './lib/config.js';

const cfg = getConfig();

const authFlowErrors = new Rate('straik_auth_errors');
const signupDuration = new Trend('straik_signup_ms', true);
const citySearchDuration = new Trend('straik_city_search_ms', true);
const profileUpsertDuration = new Trend('straik_profile_upsert_ms', true);

export const options = {
  stages: cfg.stages,
  summaryTrendStats: SUMMARY_TREND_STATS,
  thresholds: {
    http_req_failed: ['rate<0.02'],
    straik_auth_errors: ['rate<0.02'],
    straik_city_search_ms: ['p(95)<350', 'p(99)<700'],
    straik_profile_upsert_ms: ['p(95)<500', 'p(99)<1000'],
    straik_signup_ms: ['p(95)<1200', 'p(99)<2500'],
  },
};

export default function () {
  const email = `auth-${cfg.runId}-vu${__VU}-it${__ITER}@${cfg.testDomain}`;
  const fullName = `LoadAuth ${__VU}-${__ITER}`;

  const authResult = signUpOrSignIn(cfg, email, fullName);
  signupDuration.add(authResult.res.timings.duration);

  if (!authResult.ok || !authResult.accessToken) {
    authFlowErrors.add(1);
    sleep(1);
    return;
  }

  // 1. Autocompletado de municipios bajo demanda (search_cities_spain)
  const searchRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/search_cities_spain`,
    JSON.stringify({ p_query: 'Mad', p_limit: 15 }),
    {
      headers: supabaseHeaders(cfg.supabaseAnonKey, authResult.accessToken),
      tags: { endpoint: 'rpc_search_cities_spain' },
    }
  );
  citySearchDuration.add(searchRes.timings.duration);

  let cityId = 1;
  const searchOk = check(searchRes, {
    'search_cities_spain 200': (r) => r.status === 200,
    'search_cities_spain returns rows': (r) => {
      const rows = r.json();
      if (Array.isArray(rows) && rows.length > 0 && rows[0].id) {
        cityId = rows[0].id;
        return true;
      }
      return false;
    },
  });

  // 2. Guardado completo del perfil mediante RPC segura upsert_own_profile
  const upsertRes = upsertSyntheticProfile(
    cfg,
    authResult.accessToken,
    fullName,
    cityId,
    __VU
  );
  profileUpsertDuration.add(upsertRes.timings.duration);
  const upsertOk = check(upsertRes, {
    'upsert_own_profile 200/204': (r) => r.status === 200 || r.status === 204,
  });

  // 3. Lectura privada del propio perfil (get_own_private_profile_data)
  const privateProfileRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/get_own_private_profile_data`,
    JSON.stringify({}),
    {
      headers: supabaseHeaders(cfg.supabaseAnonKey, authResult.accessToken),
      tags: { endpoint: 'rpc_get_own_private_profile_data' },
    }
  );
  const privateOk = check(privateProfileRes, {
    'get_own_private_profile_data 200': (r) => r.status === 200,
  });

  // 4. Verificación de aislamiento: SELECT directo de external_contacts debe ser rechazado (403/401)
  const forbiddenSelectRes = http.get(
    `${cfg.supabaseUrl}/rest/v1/profiles?select=external_contacts&limit=1`,
    {
      headers: supabaseHeaders(cfg.supabaseAnonKey, authResult.accessToken),
      tags: { endpoint: 'security_column_check' },
      responseCallback: http.expectedStatuses(400, 401, 403),
    }
  );
  const secOk = check(forbiddenSelectRes, {
    'direct select external_contacts blocked': (r) =>
      r.status === 401 || r.status === 403 || r.status === 400,
  });

  // 5. Limpieza inmediata de la cuenta sintética al terminar el ciclo (delete_own_account)
  const deleteRes = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/delete_own_account`,
    JSON.stringify({}),
    {
      headers: supabaseHeaders(cfg.supabaseAnonKey, authResult.accessToken),
      tags: { endpoint: 'rpc_delete_own_account' },
    }
  );
  const delOk = check(deleteRes, {
    'delete_own_account 200/204': (r) => r.status === 200 || r.status === 204,
  });

  authFlowErrors.add(searchOk && upsertOk && privateOk && secOk && delOk ? 0 : 1);
  sleep(0.5);
}
