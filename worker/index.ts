import {
  buildApiJsonResponse,
  buildPhotosHealthPayload,
  handlePhotosApiRequest,
  type PhotoApiRuntimeOptions,
} from './photosApi';
import type { WorkerEnv, WorkerExecutionContext } from './types';

const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  'https://straikfail.com',
  'https://www.straikfail.com',
];

function parseAllowedOrigins(raw: string | undefined): Set<string> {
  const allowed = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  if (!raw) return allowed;
  for (const part of raw.split(',')) {
    const cleaned = part.trim().replace(/\/+$/, '');
    if (!cleaned) continue;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignorar entradas malformadas en ALLOWED_ORIGINS
    }
  }
  return allowed;
}

function isOriginAllowed(
  originHeader: string | null,
  requestOrigin: string,
  env: WorkerEnv
): boolean {
  if (!originHeader) return true;
  if (originHeader === requestOrigin) return true;
  const configured = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  return configured.has(originHeader);
}

function applyCorsHeaders(
  response: Response,
  originHeader: string | null,
  requestOrigin: string,
  env: WorkerEnv
): Response {
  if (!originHeader || !isOriginAllowed(originHeader, requestOrigin, env)) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', originHeader);
  headers.append('Vary', 'Origin');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
  ctx: WorkerExecutionContext,
  runtime: PhotoApiRuntimeOptions = {}
): Promise<Response> {
  const url = new URL(request.url);

  if (!url.pathname.startsWith('/api/')) {
    return env.ASSETS.fetch(request);
  }

  const originHeader = request.headers.get('Origin');
  const originPermitted = isOriginAllowed(originHeader, url.origin, env);

  if (request.method === 'OPTIONS') {
    if (!originPermitted) {
      return buildApiJsonResponse({ error: 'Origin not allowed' }, 403);
    }
    const headers = new Headers({
      'Access-Control-Allow-Methods': 'GET, HEAD, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '600',
      'X-Content-Type-Options': 'nosniff',
    });
    if (originHeader) {
      headers.set('Access-Control-Allow-Origin', originHeader);
      headers.set('Vary', 'Origin');
    }
    return new Response(null, { status: 204, headers });
  }

  if (originHeader && !originPermitted) {
    return buildApiJsonResponse({ error: 'Origin not allowed' }, 403);
  }

  try {
    let response: Response | null = null;

    if (url.pathname === '/api/health') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response = buildApiJsonResponse({ error: 'Method not allowed' }, 405);
      } else {
        response = buildApiJsonResponse(buildPhotosHealthPayload(env));
      }
    } else if (url.pathname.startsWith('/api/photos/')) {
      response = await handlePhotosApiRequest(
        request,
        env,
        ctx,
        url,
        runtime
      );
    }

    const finalResponse =
      response ?? buildApiJsonResponse({ error: 'API endpoint not found' }, 404);

    return applyCorsHeaders(finalResponse, originHeader, url.origin, env);
  } catch {
    const errorResponse = buildApiJsonResponse(
      { error: 'Error interno del servidor' },
      500
    );
    return applyCorsHeaders(errorResponse, originHeader, url.origin, env);
  }
}

export default {
  fetch(
    request: Request,
    env: WorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<Response> {
    return handleWorkerRequest(request, env, ctx);
  },
};
