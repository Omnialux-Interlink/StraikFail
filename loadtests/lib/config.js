import http from 'k6/http';
import { check } from 'k6';

/**
 * Configuración compartida para la suite de pruebas de carga progresiva de StraikFail (k6).
 *
 * Variables de entorno requeridas al ejecutar k6:
 *   - BASE_URL:          https://straikfail.com (o URL del Worker desplegado)
 *   - SUPABASE_URL:      https://<nuevo-proyecto>.supabase.co
 *   - SUPABASE_ANON_KEY: <anon-key-publica-del-nuevo-proyecto>
 *
 * Variables opcionales:
 *   - LOAD_PROFILE:      smoke | small | medium | stress (por defecto: smoke)
 *   - TEST_PASSWORD:     contraseña sintética para cuentas de prueba (>= 10 chars)
 *   - TEST_DOMAIN:       dominio sintético para emails de prueba (por defecto: loadtest.straikfail.invalid)
 *   - RUN_ID:            sufijo único para agrupar/limpiar usuarios sintéticos de una ejecución
 */

export const SUMMARY_TREND_STATS = [
  'avg',
  'min',
  'med',
  'p(90)',
  'p(95)',
  'p(99)',
  'max',
];

export const STAGE_PROFILES = {
  smoke: [
    { duration: '15s', target: 5 },
    { duration: '30s', target: 5 },
    { duration: '10s', target: 0 },
  ],
  small: [
    { duration: '30s', target: 25 },
    { duration: '1m', target: 50 },
    { duration: '30s', target: 50 },
    { duration: '20s', target: 0 },
  ],
  medium: [
    { duration: '1m', target: 100 },
    { duration: '2m', target: 250 },
    { duration: '1m', target: 250 },
    { duration: '30s', target: 0 },
  ],
  stress: [
    { duration: '1m', target: 250 },
    { duration: '2m', target: 500 },
    { duration: '2m', target: 1000 },
    { duration: '1m', target: 1000 },
    { duration: '45s', target: 0 },
  ],
};

export function getConfig() {
  const baseUrl = (__ENV.BASE_URL || 'https://straikfail.com').replace(/\/+$/, '');
  const supabaseUrl = (__ENV.SUPABASE_URL || '').replace(/\/+$/, '');
  const supabaseAnonKey = (__ENV.SUPABASE_ANON_KEY || '').trim();
  const profile = (__ENV.LOAD_PROFILE || 'smoke').trim().toLowerCase();
  const testPassword = __ENV.TEST_PASSWORD || 'StraikLoadTest#2026!';
  const testDomain = __ENV.TEST_DOMAIN || 'loadtest.straikfail.invalid';
  const runId =
    __ENV.RUN_ID ||
    `lt${Date.now().toString(36).slice(-6)}`;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Faltan SUPABASE_URL y/o SUPABASE_ANON_KEY. Exporta ambas variables antes de ejecutar k6.'
    );
  }

  return {
    baseUrl,
    supabaseUrl,
    supabaseAnonKey,
    profile: Object.prototype.hasOwnProperty.call(STAGE_PROFILES, profile)
      ? profile
      : 'smoke',
    stages:
      STAGE_PROFILES[profile] || STAGE_PROFILES.smoke,
    testPassword,
    testDomain,
    runId,
  };
}

export function supabaseHeaders(anonKey, accessToken, extra = {}) {
  const headers = {
    apikey: anonKey,
    'Content-Type': 'application/json',
    ...extra,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

/**
 * Crea un usuario sintético en Supabase Auth (requiere Confirm Email desactivado).
 * Si el email ya existe, intenta iniciar sesión directamente.
 */
export function signUpOrSignIn(cfg, email, fullName) {
  const signupRes = http.post(
    `${cfg.supabaseUrl}/auth/v1/signup`,
    JSON.stringify({
      email,
      password: cfg.testPassword,
      data: { full_name: fullName },
    }),
    {
      headers: supabaseHeaders(cfg.supabaseAnonKey),
      tags: { endpoint: 'auth_signup' },
    }
  );

  if (signupRes.status === 200 || signupRes.status === 201) {
    const body = signupRes.json();
    const accessToken = body?.access_token || body?.session?.access_token || null;
    const userId = body?.user?.id || body?.id || null;
    if (accessToken && userId) {
      return { ok: true, accessToken, userId, status: signupRes.status, res: signupRes };
    }
  }

  // Fallback a login si ya existía en una re-ejecución
  const loginRes = http.post(
    `${cfg.supabaseUrl}/auth/v1/token?grant_type=password`,
    JSON.stringify({
      email,
      password: cfg.testPassword,
    }),
    {
      headers: supabaseHeaders(cfg.supabaseAnonKey),
      tags: { endpoint: 'auth_login' },
    }
  );

  const ok = check(loginRes, {
    'auth login status 200': (r) => r.status === 200,
    'auth login returns access_token': (r) => Boolean(r.json('access_token')),
  });

  if (!ok) {
    return { ok: false, accessToken: null, userId: null, status: loginRes.status, res: loginRes };
  }

  return {
    ok: true,
    accessToken: loginRes.json('access_token'),
    userId: loginRes.json('user.id'),
    status: loginRes.status,
    res: loginRes,
  };
}

/**
 * Llama a la RPC `upsert_own_profile` con un perfil sintético compatible para discovery.
 */
export function upsertSyntheticProfile(cfg, accessToken, fullName, cityId, variantIndex = 0) {
  const disciplinePool = [
    [
      {
        id: 'musica-guitarra',
        label: 'Guitarra',
        category: 'musica',
        level: 'Intermedio',
        branchPath: ['Música', 'Instrumentos'],
      },
      {
        id: 'musica-estilo-rock',
        label: 'Rock',
        category: 'musica',
        branchPath: ['Música', 'Estilos musicales'],
      },
    ],
    [
      {
        id: 'musica-bajo',
        label: 'Bajo',
        category: 'musica',
        level: 'Intermedio',
        branchPath: ['Música', 'Instrumentos'],
      },
      {
        id: 'musica-estilo-rock',
        label: 'Rock',
        category: 'musica',
        branchPath: ['Música', 'Estilos musicales'],
      },
    ],
  ];

  const myDisciplines = disciplinePool[variantIndex % disciplinePool.length];
  const seekingDisciplines = [
    {
      id: 'any-musica',
      label: 'Cualquier disciplina de Música',
      category: 'musica',
      level: 'Intermedio',
      branchPath: ['Música'],
    },
  ];

  const res = http.post(
    `${cfg.supabaseUrl}/rest/v1/rpc/upsert_own_profile`,
    JSON.stringify({
      p_full_name: fullName,
      p_bio: 'Perfil sintético generado por la suite k6 de StraikFail.',
      p_level: 'Intermedio',
      p_city_id: cityId,
      p_instruments: ['Guitarra'],
      p_genres: ['Rock'],
      p_media_urls: [],
      p_favorite_photo_url: null,
      p_proud_photo_url: null,
      p_proud_photo_caption: null,
      p_favorite_cultural_work: { category: 'Música', title: 'Kind of Blue' },
      p_external_contacts: { instagram: '@straikfail_loadtest' },
      p_disciplines_profile: myDisciplines,
      p_seeking_disciplines: seekingDisciplines,
    }),
    {
      headers: supabaseHeaders(cfg.supabaseAnonKey, accessToken),
      tags: { endpoint: 'rpc_upsert_own_profile' },
    }
  );

  return res;
}

/**
 * Devuelve un archivo WebP binario válido mínimo (1x1 píxel VP8L) para probar subidas reales a R2.
 */
export function buildMinimalValidWebpBytes() {
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
    0x0d, 0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00,
    0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe,
    0x07, 0x00,
  ]);
}
