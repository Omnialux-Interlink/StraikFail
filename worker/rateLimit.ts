import type { RateLimitBinding } from './types';

interface CounterBucket {
  count: number;
  resetAtMs: number;
}

const MAX_IN_MEMORY_BUCKETS = 10_000;
const inMemoryBuckets = new Map<string, CounterBucket>();

export interface RateLimitCheckOptions {
  binding?: RateLimitBinding;
  key: string;
  limit: number;
  windowSeconds: number;
  nowMs?: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
  source: 'binding' | 'isolate-memory';
}

export function resetInMemoryRateLimits(): void {
  inMemoryBuckets.clear();
}

function pruneExpiredBuckets(nowMs: number): void {
  if (inMemoryBuckets.size < MAX_IN_MEMORY_BUCKETS) return;
  for (const [k, entry] of inMemoryBuckets.entries()) {
    if (entry.resetAtMs <= nowMs) {
      inMemoryBuckets.delete(k);
    }
  }
  // Si aún está lleno tras limpiar expirados, eliminar entradas más antiguas
  if (inMemoryBuckets.size >= MAX_IN_MEMORY_BUCKETS) {
    const excess = inMemoryBuckets.size - Math.floor(MAX_IN_MEMORY_BUCKETS * 0.8);
    let removed = 0;
    for (const k of inMemoryBuckets.keys()) {
      inMemoryBuckets.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

/**
 * Rate limiter híbrido:
 * - Si el Worker tiene configurado un binding nativo de Cloudflare Rate Limiting, lo usa primero.
 * - En caso contrario, aplica un límite defensivo acotado en memoria por isolate.
 */
export async function checkRateLimit(
  options: RateLimitCheckOptions
): Promise<RateLimitCheckResult> {
  if (options.binding) {
    try {
      const outcome = await options.binding.limit({ key: options.key });
      return {
        allowed: Boolean(outcome.success),
        retryAfterSeconds: outcome.success ? 0 : options.windowSeconds,
        source: 'binding',
      };
    } catch {
      // Ante fallo del binding, caer a protección en memoria en lugar de fallar abierto sin control
    }
  }

  const nowMs = options.nowMs ?? Date.now();
  const windowMs = options.windowSeconds * 1000;
  pruneExpiredBuckets(nowMs);

  const existing = inMemoryBuckets.get(options.key);
  if (!existing || existing.resetAtMs <= nowMs) {
    inMemoryBuckets.set(options.key, {
      count: 1,
      resetAtMs: nowMs + windowMs,
    });
    return {
      allowed: true,
      retryAfterSeconds: 0,
      source: 'isolate-memory',
    };
  }

  if (existing.count >= options.limit) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAtMs - nowMs) / 1000)
    );
    return {
      allowed: false,
      retryAfterSeconds,
      source: 'isolate-memory',
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    retryAfterSeconds: 0,
    source: 'isolate-memory',
  };
}

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (cfIp) return cfIp;
  const forwarded = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  return 'unknown';
}
