export interface WorkerR2HTTPMetadata {
  contentType?: string;
  contentLanguage?: string;
  contentDisposition?: string;
  contentEncoding?: string;
  cacheControl?: string;
  cacheExpiry?: Date;
}

export interface WorkerR2Object {
  key: string;
  size: number;
  etag: string;
  httpEtag: string;
  uploaded?: Date;
  httpMetadata?: WorkerR2HTTPMetadata;
  customMetadata?: Record<string, string>;
}

export interface WorkerR2ObjectBody extends WorkerR2Object {
  body: ReadableStream<Uint8Array> | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface WorkerR2ListOptions {
  prefix?: string;
  cursor?: string;
  limit?: number;
}

export interface WorkerR2ListResult {
  objects: WorkerR2Object[];
  truncated: boolean;
  cursor?: string;
}

export interface WorkerR2Bucket {
  head(key: string): Promise<WorkerR2Object | null>;
  get(key: string): Promise<WorkerR2ObjectBody | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: WorkerR2ListOptions): Promise<WorkerR2ListResult>;
}

export interface WorkerFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?: () => void;
}

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface WorkerCacheLike {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
  delete(request: Request | string): Promise<boolean>;
}

export interface WorkerEnv {
  /** Binding de Cloudflare Static Assets apuntando al build de Vite en ./dist */
  ASSETS: WorkerFetcher;

  /** Binding privado de Cloudflare R2 hacia el bucket `red-social-fotografias` */
  PHOTOS_BUCKET?: WorkerR2Bucket;

  /** Configuración privada de servidor para Supabase Auth y RPCs de autorización */
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  /**
   * Opcional: únicamente si tu proyecto Supabase aún firma tokens de usuario con HS256
   * y deseas verificar JWT localmente en el Worker sin llamada HTTP a /auth/v1/user.
   * Si tu proyecto usa claves asimétricas (JWKS ES256/RS256), no hace falta configurarlo.
   */
  SUPABASE_JWT_SECRET?: string;

  /** Credenciales privadas S3 de R2 exclusivamente en servidor para firmar URLs temporales */
  R2_ACCOUNT_ID?: string;
  R2_BUCKET_NAME?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;

  /** Opcional: lista separada por comas de orígenes permitidos para CORS en /api/* */
  ALLOWED_ORIGINS?: string;

  /** Opcionales: bindings nativos de Cloudflare Workers Rate Limiting para escala distribuida */
  PHOTO_UPLOAD_RATE_LIMITER?: RateLimitBinding;
  PHOTO_API_RATE_LIMITER?: RateLimitBinding;
}
