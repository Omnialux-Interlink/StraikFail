import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import {
  SUMMARY_TREND_STATS,
  buildMinimalValidWebpBytes,
  getConfig,
  signUpOrSignIn,
  supabaseHeaders,
} from './lib/config.js';

const cfg = getConfig();
const SEED_USERS_COUNT = Number(__ENV.SEED_USERS_COUNT || 12);
const WEBP_BYTES = buildMinimalValidWebpBytes();

const workerErrors = new Rate('straik_worker_photo_errors');
const healthDuration = new Trend('straik_worker_health_ms', true);
const presignDuration = new Trend('straik_worker_presign_ms', true);
const r2PutDuration = new Trend('straik_r2_direct_put_ms', true);
const confirmDuration = new Trend('straik_worker_confirm_ms', true);
const galleryReadMissDuration = new Trend('straik_worker_gallery_miss_ms', true);
const galleryReadHitDuration = new Trend('straik_worker_gallery_hit_ms', true);
const privateUrlDuration = new Trend('straik_worker_private_url_ms', true);

export const options = {
  stages: cfg.stages,
  summaryTrendStats: SUMMARY_TREND_STATS,
  thresholds: {
    http_req_failed: ['rate<0.02'],
    straik_worker_photo_errors: ['rate<0.02'],
    straik_worker_health_ms: ['p(95)<200', 'p(99)<400'],
    straik_worker_presign_ms: ['p(95)<350', 'p(99)<700'],
    straik_r2_direct_put_ms: ['p(95)<800', 'p(99)<1500'],
    straik_worker_confirm_ms: ['p(95)<400', 'p(99)<800'],
    straik_worker_gallery_hit_ms: ['p(95)<150', 'p(99)<300'],
    straik_worker_private_url_ms: ['p(95)<400', 'p(99)<800'],
  },
};

export function setup() {
  const users = [];
  for (let i = 0; i < SEED_USERS_COUNT; i++) {
    const email = `photo-${cfg.runId}-${i}@${cfg.testDomain}`;
    const auth = signUpOrSignIn(cfg, email, `PhotoUser ${i}`);
    if (!auth.ok) {
      throw new Error(`No se pudo crear usuario Photo ${email}: status ${auth.status}`);
    }
    users.push({ userId: auth.userId, accessToken: auth.accessToken });
  }
  return { users };
}

function workerHeaders(accessToken, extra = {}) {
  const headers = {
    Origin: cfg.baseUrl,
    ...extra,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

export default function (data) {
  const actor = data.users[(__VU - 1) % data.users.length];
  const otherUser = data.users[__VU % data.users.length];

  // 1. Health check del Worker (sin secretos)
  const healthRes = http.get(`${cfg.baseUrl}/api/photos/health`, {
    headers: workerHeaders(null),
    tags: { endpoint: 'worker_health' },
  });
  healthDuration.add(healthRes.timings.duration);
  const healthOk = check(healthRes, {
    'worker health 200': (r) => r.status === 200,
    'worker r2 & auth ready': (r) =>
      r.json('capabilities.r2Binding') === true &&
      r.json('capabilities.presignReady') === true &&
      r.json('capabilities.supabaseAuthReady') === true,
  });

  // 2. Presign PUT para galería (o foto privada en iteraciones alternas)
  const slot = __ITER % 3 === 0 ? 'favorite' : 'gallery';
  const presignRes = http.post(
    `${cfg.baseUrl}/api/photos/presign`,
    JSON.stringify({
      slot,
      contentType: 'image/webp',
      sizeBytes: WEBP_BYTES.byteLength,
    }),
    {
      headers: workerHeaders(actor.accessToken, {
        'Content-Type': 'application/json',
      }),
      tags: { endpoint: 'worker_presign' },
    }
  );
  presignDuration.add(presignRes.timings.duration);

  const presignOk = check(presignRes, {
    'presign 200': (r) => r.status === 200,
    'presign returns uploadUrl and key': (r) =>
      Boolean(r.json('uploadUrl')) && Boolean(r.json('key')),
  });

  if (!presignOk) {
    workerErrors.add(1);
    sleep(0.5);
    return;
  }

  const uploadUrl = presignRes.json('uploadUrl');
  const objectKey = presignRes.json('key');
  const canonicalUrl = presignRes.json('canonicalUrl');

  // 3. Subida directa PUT al bucket privado R2 usando la URL firmada SigV4
  const putRes = http.put(uploadUrl, WEBP_BYTES.buffer, {
    headers: {
      'Content-Type': 'image/webp',
      Origin: cfg.baseUrl,
    },
    tags: { endpoint: 'r2_direct_put' },
  });
  r2PutDuration.add(putRes.timings.duration);
  const putOk = check(putRes, {
    'R2 direct PUT 200': (r) => r.status === 200,
  });

  // 4. Confirmación en servidor (HEAD R2 + verificación MIME y tamaño)
  const confirmRes = http.post(
    `${cfg.baseUrl}/api/photos/confirm`,
    JSON.stringify({ key: objectKey }),
    {
      headers: workerHeaders(actor.accessToken, {
        'Content-Type': 'application/json',
      }),
      tags: { endpoint: 'worker_confirm' },
    }
  );
  confirmDuration.add(confirmRes.timings.duration);
  const confirmOk = check(confirmRes, {
    'confirm 200': (r) => r.status === 200 && r.json('confirmed') === true,
  });

  let readOk = true;
  if (slot === 'gallery') {
    // 5a. Lectura de galería: primera lectura (MISS -> R2) + segunda lectura (HIT Edge Cache)
    const missRes = http.get(canonicalUrl, {
      tags: { endpoint: 'worker_gallery_miss' },
    });
    galleryReadMissDuration.add(missRes.timings.duration);

    const hitRes = http.get(canonicalUrl, {
      tags: { endpoint: 'worker_gallery_hit' },
    });
    galleryReadHitDuration.add(hitRes.timings.duration);

    readOk =
      check(missRes, {
        'gallery read 1 status 200': (r) => r.status === 200,
        'gallery read 1 content-type webp': (r) =>
          (r.headers['Content-Type'] || '').includes('image/webp'),
      }) &&
      check(hitRes, {
        'gallery read 2 status 200': (r) => r.status === 200,
      });
  } else {
    // 5b. Lectura privada: dueño -> 200 + URL firmada temporal; otro usuario sin desbloqueo -> 403
    const ownerPrivateRes = http.post(
      `${cfg.baseUrl}/api/photos/private-url`,
      JSON.stringify({ key: objectKey }),
      {
        headers: workerHeaders(actor.accessToken, {
          'Content-Type': 'application/json',
        }),
        tags: { endpoint: 'worker_private_url_owner' },
      }
    );
    privateUrlDuration.add(ownerPrivateRes.timings.duration);

    let unauthorizedOk = true;
    if (otherUser.userId !== actor.userId) {
      const otherPrivateRes = http.post(
        `${cfg.baseUrl}/api/photos/private-url`,
        JSON.stringify({ key: objectKey }),
        {
          headers: workerHeaders(otherUser.accessToken, {
            'Content-Type': 'application/json',
          }),
          tags: { endpoint: 'worker_private_url_denied' },
          responseCallback: http.expectedStatuses(403),
        }
      );
      unauthorizedOk = check(otherPrivateRes, {
        'foreign private photo denied 403': (r) => r.status === 403,
      });
    }

    readOk =
      check(ownerPrivateRes, {
        'owner private-url 200': (r) =>
          r.status === 200 && Boolean(r.json('url')),
      }) && unauthorizedOk;
  }

  // 6. Limpieza del objeto subido para no acumular basura en el bucket R2
  const deleteRes = http.del(
    `${cfg.baseUrl}/api/photos/object`,
    JSON.stringify({ key: objectKey }),
    {
      headers: workerHeaders(actor.accessToken, {
        'Content-Type': 'application/json',
      }),
      tags: { endpoint: 'worker_delete_object' },
    }
  );
  const delOk = check(deleteRes, {
    'delete uploaded test object 200': (r) => r.status === 200,
  });

  workerErrors.add(healthOk && putOk && confirmOk && readOk && delOk ? 0 : 1);
  sleep(0.5);
}

export function teardown(data) {
  for (const u of data.users) {
    http.del(`${cfg.baseUrl}/api/photos/account`, null, {
      headers: workerHeaders(u.accessToken),
    });
    http.post(
      `${cfg.supabaseUrl}/rest/v1/rpc/delete_own_account`,
      JSON.stringify({}),
      { headers: supabaseHeaders(cfg.supabaseAnonKey, u.accessToken) }
    );
  }
}
