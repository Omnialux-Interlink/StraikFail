const AWS_ALGORITHM = 'AWS4-HMAC-SHA256';
const R2_REGION = 'auto';
const S3_SERVICE = 's3';
const UNSIGNED_PAYLOAD = 'UNSIGNED-PAYLOAD';

export interface R2PresignCredentials {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface PresignPutOptions {
  credentials: R2PresignCredentials;
  key: string;
  contentType: string;
  expiresInSeconds?: number;
  now?: Date;
}

export interface PresignGetOptions {
  credentials: R2PresignCredentials;
  key: string;
  expiresInSeconds?: number;
  responseContentDisposition?: string;
  responseCacheControl?: string;
  now?: Date;
}

export interface PresignedUrlResult {
  url: string;
  expiresIn: number;
  expiresAt: string;
}

const textEncoder = new TextEncoder();

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3Path(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function sha256Hex(message: string): Promise<string> {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(message)
  );
  return toHex(hash);
}

async function hmacSha256Raw(
  keyData: Uint8Array,
  message: string
): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    textEncoder.encode(message)
  );
  return new Uint8Array(signature);
}

async function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string
): Promise<Uint8Array> {
  const kDate = await hmacSha256Raw(
    textEncoder.encode(`AWS4${secretAccessKey}`),
    dateStamp
  );
  const kRegion = await hmacSha256Raw(kDate, R2_REGION);
  const kService = await hmacSha256Raw(kRegion, S3_SERVICE);
  return hmacSha256Raw(kService, 'aws4_request');
}

function formatAmzTimestamps(date: Date): {
  amzDate: string;
  dateStamp: string;
} {
  const iso = date.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  const dateStamp = `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}`;
  const timeStamp = `${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`;
  return {
    dateStamp,
    amzDate: `${dateStamp}T${timeStamp}Z`,
  };
}

function buildCanonicalQueryString(entries: Array<[string, string]>): string {
  return entries
    .map(
      ([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as [string, string]
    )
    .sort(([kA, vA], [kB, vB]) => {
      if (kA !== kB) return kA < kB ? -1 : 1;
      if (vA !== vB) return vA < vB ? -1 : 1;
      return 0;
    })
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

async function createPresignedR2Url(params: {
  method: 'PUT' | 'GET';
  credentials: R2PresignCredentials;
  key: string;
  expiresInSeconds: number;
  signedHeaders: Record<string, string>;
  extraQueryParams?: Array<[string, string]>;
  now?: Date;
}): Promise<PresignedUrlResult> {
  const accountId = params.credentials.accountId.trim();
  const bucketName = params.credentials.bucketName.trim();
  const accessKeyId = params.credentials.accessKeyId.trim();
  const secretAccessKey = params.credentials.secretAccessKey.trim();

  if (!accountId || !bucketName || !accessKeyId || !secretAccessKey) {
    throw new Error('Credenciales S3 de Cloudflare R2 incompletas en el servidor');
  }

  const expiresIn = Math.max(
    30,
    Math.min(Math.floor(params.expiresInSeconds), 600)
  );
  const now = params.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzTimestamps(now);
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${encodeRfc3986(bucketName)}/${encodeS3Path(params.key)}`;
  const credentialScope = `${dateStamp}/${R2_REGION}/${S3_SERVICE}/aws4_request`;

  const normalizedHeaders: Array<[string, string]> = Object.entries({
    ...params.signedHeaders,
    host,
  })
    .map(
      ([k, v]) =>
        [k.toLowerCase().trim(), v.trim().replace(/\s+/g, ' ')] as [
          string,
          string,
        ]
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const signedHeaderNames = normalizedHeaders.map(([k]) => k).join(';');
  const canonicalHeaders = normalizedHeaders
    .map(([k, v]) => `${k}:${v}\n`)
    .join('');

  const queryParams: Array<[string, string]> = [
    ...(params.extraQueryParams ?? []),
    ['X-Amz-Algorithm', AWS_ALGORITHM],
    ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresIn)],
    ['X-Amz-SignedHeaders', signedHeaderNames],
  ];

  const canonicalQueryString = buildCanonicalQueryString(queryParams);
  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaderNames,
    UNSIGNED_PAYLOAD,
  ].join('\n');

  const stringToSign = [
    AWS_ALGORITHM,
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = await deriveSigningKey(secretAccessKey, dateStamp);
  const signatureBytes = await hmacSha256Raw(signingKey, stringToSign);
  const signature = toHex(signatureBytes.buffer as ArrayBuffer);

  const finalUrl = `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
  const expiresAt = new Date(now.getTime() + expiresIn * 1000).toISOString();

  return {
    url: finalUrl,
    expiresIn,
    expiresAt,
  };
}

/**
 * Genera una URL temporal firmada (AWS SigV4) para subida directa PUT desde el navegador a R2.
 * Firma explícitamente `content-type` y `host` para impedir suplantación de MIME en la subida.
 */
export async function createPresignedR2PutUrl(
  options: PresignPutOptions
): Promise<PresignedUrlResult> {
  return createPresignedR2Url({
    method: 'PUT',
    credentials: options.credentials,
    key: options.key,
    expiresInSeconds: options.expiresInSeconds ?? 120,
    signedHeaders: {
      'content-type': options.contentType.trim().toLowerCase(),
    },
    now: options.now,
  });
}

/**
 * Genera una URL temporal firmada (AWS SigV4) para descarga directa GET de una foto privada
 * una vez que el Worker ha validado la autorización del usuario.
 */
export async function createPresignedR2GetUrl(
  options: PresignGetOptions
): Promise<PresignedUrlResult> {
  const extraQueryParams: Array<[string, string]> = [];
  if (options.responseContentDisposition) {
    extraQueryParams.push([
      'response-content-disposition',
      options.responseContentDisposition,
    ]);
  }
  if (options.responseCacheControl) {
    extraQueryParams.push([
      'response-cache-control',
      options.responseCacheControl,
    ]);
  }

  return createPresignedR2Url({
    method: 'GET',
    credentials: options.credentials,
    key: options.key,
    expiresInSeconds: options.expiresInSeconds ?? 300,
    signedHeaders: {},
    extraQueryParams,
    now: options.now,
  });
}
