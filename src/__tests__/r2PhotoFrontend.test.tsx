import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import {
  compressImageForUpload,
  computeScaledDimensions,
} from '../lib/imageCompression';
import {
  clearPrivatePhotoUrlCache,
  deleteAllOwnR2AccountPhotos,
  deleteR2Photos,
  extractManagedR2PhotoKeyForUser,
  isManagedPrivateR2PhotoUrl,
  isManagedR2PhotoUrl,
  parseManagedR2PhotoReference,
  resolvePrivateR2PhotoUrl,
  uploadPhotoToR2,
} from '../lib/photoStorageClient';
import {
  computeR2PhotoKeysToDeleteAfterSave,
  computeStagedR2PhotoKeysToCleanupOnDiscard,
} from '../lib/storageSyncUtils';
import { SecurePhotoImage } from '../components/SecurePhotoImage';
import { StraikUnlockablesVault } from '../components/StraikUnlockablesVault';
import { createInitialStraikExperience } from '../lib/straikExperienceUtils';
import {
  MatchPartner,
  UnlockedPartnerProfileRewards,
  UserProfile,
} from '../types/models';
import { StraikExperienceRow } from '../types/straikExperience';
import { supabase } from '../lib/supabase';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const MATCH_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const GALLERY_KEY_A = `users/${USER_A}/gallery/1700000000001_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
const FAVORITE_KEY_A = `users/${USER_A}/favorite/1700000000002_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;
const PROUD_KEY_A = `users/${USER_A}/proud/1700000000003_cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp`;
const FAVORITE_KEY_B = `users/${USER_B}/favorite/1700000000004_dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp`;
const PROUD_KEY_B = `users/${USER_B}/proud/1700000000005_eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.webp`;

function mockAuthenticatedSession(token = 'jwt-test-token-etapa3') {
  vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
    data: {
      session: {
        access_token: token,
      } as never,
    },
    error: null,
  });
}

describe('Etapa 3 — Compresión WebP en cliente (imageCompression)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('calcula dimensiones escaladas preservando proporción y evitando upscaling', () => {
    expect(computeScaledDimensions(3200, 1600, 1600)).toEqual({
      width: 1600,
      height: 800,
      scaled: true,
    });
    expect(computeScaledDimensions(1200, 2400, 1600)).toEqual({
      width: 800,
      height: 1600,
      scaled: true,
    });
    expect(computeScaledDimensions(1000, 800, 1600)).toEqual({
      width: 1000,
      height: 800,
      scaled: false,
    });
  });

  it('rechaza SVG y archivos no-imagen, y preserva GIFs animados sin aplanar', async () => {
    const svgFile = new File(['<svg><script>alert(1)</script></svg>'], 'xss.svg', {
      type: 'image/svg+xml',
    });
    await expect(compressImageForUpload(svgFile)).rejects.toThrow(/no permitido/i);

    const textFile = new File(['hola'], 'notas.txt', { type: 'text/plain' });
    await expect(compressImageForUpload(textFile)).rejects.toThrow(/no permitido/i);

    const gifBytes = new Uint8Array([71, 73, 70, 56, 57, 97]);
    const gifFile = new File([gifBytes], 'anim.gif', { type: 'image/gif' });
    const gifResult = await compressImageForUpload(gifFile);
    expect(gifResult.contentType).toBe('image/gif');
    expect(gifResult.wasCompressed).toBe(false);
    expect(gifResult.sizeBytes).toBe(gifBytes.byteLength);
    expect(gifResult.fileName).toBe('anim.gif');

    await expect(
      compressImageForUpload(gifFile, { maxBytes: 2 })
    ).rejects.toThrow(/supera el límite/i);
  });

  it('redimensiona a 1600px y codifica a WebP usando Canvas, con fallback a JPEG si el navegador no soporta WebP', async () => {
    const closeSpy = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({
        width: 3200,
        height: 2400,
        close: closeSpy,
      }))
    );

    const drawImageSpy = vi.fn();
    let simulatedToBlobMime: 'webp' | 'fallback-jpeg' = 'webp';

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      if (tagName.toLowerCase() === 'canvas') {
        const fakeCanvas = {
          width: 0,
          height: 0,
          getContext: vi.fn(() => ({
            imageSmoothingEnabled: false,
            imageSmoothingQuality: 'low',
            drawImage: drawImageSpy,
          })),
          toBlob: vi.fn(
            (cb: BlobCallback, mimeType?: string) => {
              if (simulatedToBlobMime === 'webp' && mimeType === 'image/webp') {
                cb(new Blob([new Uint8Array(120)], { type: 'image/webp' }));
              } else if (
                simulatedToBlobMime === 'fallback-jpeg' &&
                mimeType === 'image/webp'
              ) {
                // Navegador sin soporte WebP devuelve PNG al pedir WebP
                cb(new Blob([new Uint8Array(500)], { type: 'image/png' }));
              } else if (mimeType === 'image/jpeg') {
                cb(new Blob([new Uint8Array(180)], { type: 'image/jpeg' }));
              } else {
                cb(null);
              }
            }
          ),
        };
        return fakeCanvas as unknown as HTMLCanvasElement;
      }
      return originalCreateElement(tagName);
    }) as typeof document.createElement);

    const bigPhoto = new File([new Uint8Array(2000)], 'concierto.png', {
      type: 'image/png',
    });

    const webpResult = await compressImageForUpload(bigPhoto);
    expect(webpResult.contentType).toBe('image/webp');
    expect(webpResult.width).toBe(1600);
    expect(webpResult.height).toBe(1200);
    expect(webpResult.sizeBytes).toBe(120);
    expect(webpResult.wasCompressed).toBe(true);
    expect(webpResult.fileName).toBe('concierto.webp');
    expect(drawImageSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // Fallback a JPEG si Canvas no codifica WebP
    simulatedToBlobMime = 'fallback-jpeg';
    const jpegResult = await compressImageForUpload(bigPhoto);
    expect(jpegResult.contentType).toBe('image/jpeg');
    expect(jpegResult.sizeBytes).toBe(180);
    expect(jpegResult.wasCompressed).toBe(true);
    expect(jpegResult.fileName).toBe('concierto.jpg');
  });
});

describe('Etapa 3 — Cliente R2 (photoStorageClient) y limpieza transaccional (storageSyncUtils)', () => {
  beforeEach(() => {
    clearPrivatePhotoUrlCache();
    mockAuthenticatedSession();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearPrivatePhotoUrlCache();
  });

  it('reconoce claves/URLs de R2 públicas y privadas sin confundirlas con otras URLs', () => {
    const galleryUrl = `https://straikfail.com/api/photos/gallery/${GALLERY_KEY_A}`;
    const privateUrl = `https://straikfail.com/api/photos/private/${FAVORITE_KEY_A}`;

    expect(isManagedR2PhotoUrl(galleryUrl)).toBe(true);
    expect(isManagedPrivateR2PhotoUrl(galleryUrl)).toBe(false);
    expect(isManagedPrivateR2PhotoUrl(privateUrl)).toBe(true);
    expect(parseManagedR2PhotoReference(privateUrl)).toEqual({
      key: FAVORITE_KEY_A,
      userId: USER_A,
      slot: 'favorite',
      isPrivate: true,
    });
    expect(extractManagedR2PhotoKeyForUser(privateUrl, USER_A)).toBe(FAVORITE_KEY_A);
    expect(extractManagedR2PhotoKeyForUser(privateUrl, USER_B)).toBeNull();
    // Un intento de usar una clave privada en /gallery/ debe rechazarse
    expect(
      parseManagedR2PhotoReference(
        `https://straikfail.com/api/photos/gallery/${FAVORITE_KEY_A}`
      )
    ).toBeNull();
  });

  it('ejecuta el flujo completo presign -> PUT directo a R2 -> confirm sin enviar bytes al Worker', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/photos/presign')) {
        const body = JSON.parse(String(init?.body));
        expect(body.slot).toBe('gallery');
        expect(body.contentType).toBe('image/gif');
        expect(init?.headers).toMatchObject({
          Authorization: 'Bearer jwt-test-token-etapa3',
        });
        return new Response(
          JSON.stringify({
            key: GALLERY_KEY_A,
            slot: 'gallery',
            uploadUrl: `https://cf-account.r2.cloudflarestorage.com/red-social-fotografias/${GALLERY_KEY_A}?X-Amz-Signature=abc`,
            method: 'PUT',
            requiredHeaders: { 'Content-Type': 'image/gif' },
            expiresIn: 120,
            expiresAt: new Date(Date.now() + 120_000).toISOString(),
            canonicalUrl: `https://straikfail.com/api/photos/gallery/${GALLERY_KEY_A}`,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.startsWith('https://cf-account.r2.cloudflarestorage.com/')) {
        expect(init?.method).toBe('PUT');
        expect(init?.body).toBeInstanceOf(Blob);
        return new Response(null, { status: 200 });
      }

      if (url.endsWith('/api/photos/confirm')) {
        const body = JSON.parse(String(init?.body));
        expect(body).toEqual({ key: GALLERY_KEY_A });
        return new Response(
          JSON.stringify({
            confirmed: true,
            key: GALLERY_KEY_A,
            slot: 'gallery',
            size: 6,
            contentType: 'image/gif',
            etag: '"etag-1"',
            canonicalUrl: `https://straikfail.com/api/photos/gallery/${GALLERY_KEY_A}`,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const gifFile = new File([new Uint8Array([71, 73, 70, 56, 57, 97])], 'demo.gif', {
      type: 'image/gif',
    });

    const uploaded = await uploadPhotoToR2({
      file: gifFile,
      slot: 'gallery',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(uploaded.key).toBe(GALLERY_KEY_A);
    expect(uploaded.canonicalUrl).toBe(
      `https://straikfail.com/api/photos/gallery/${GALLERY_KEY_A}`
    );
    expect(uploaded.sizeBytes).toBe(6);
  });

  it('cachea y deduplica peticiones concurrentes a /api/photos/private-url y respeta passthrough de fotos no privadas', async () => {
    const galleryUrl = `https://straikfail.com/api/photos/gallery/${GALLERY_KEY_A}`;
    expect(await resolvePrivateR2PhotoUrl({ reference: galleryUrl })).toBe(galleryUrl);

    const privateRef = `https://straikfail.com/api/photos/private/${FAVORITE_KEY_B}`;
    const signedUrl = `https://cf-account.r2.cloudflarestorage.com/red-social-fotografias/${FAVORITE_KEY_B}?X-Amz-Signature=sig1`;

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          url: signedUrl,
          key: FAVORITE_KEY_B,
          slot: 'favorite',
          expiresIn: 300,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          authorization: 'unlocked-straik',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    // Dos llamadas simultáneas -> una única petición HTTP
    const [r1, r2] = await Promise.all([
      resolvePrivateR2PhotoUrl({
        reference: privateRef,
        matchId: MATCH_ID,
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
      resolvePrivateR2PhotoUrl({
        reference: privateRef,
        matchId: MATCH_ID,
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ]);
    expect(r1).toBe(signedUrl);
    expect(r2).toBe(signedUrl);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Tercera llamada dentro del TTL -> sale de caché en memoria sin red
    const r3 = await resolvePrivateR2PhotoUrl({
      reference: privateRef,
      matchId: MATCH_ID,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(r3).toBe(signedUrl);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('divide borrados de R2 en lotes de 50 e itera paginación en borrado total de cuenta', async () => {
    const keys = Array.from({ length: 55 }, (_, idx) => {
      const suffix = String(idx).padStart(12, '0');
      return `users/${USER_A}/gallery/1700000000${String(idx).padStart(3, '0')}_aaaaaaaa-aaaa-4aaa-8aaa-${suffix}.webp`;
    });

    const deleteFetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { keys: string[] };
      return new Response(
        JSON.stringify({ deletedCount: payload.keys.length }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const deleted = await deleteR2Photos(
      keys,
      deleteFetchMock as unknown as typeof fetch
    );
    expect(deleted).toBe(55);
    expect(deleteFetchMock).toHaveBeenCalledTimes(2);

    let call = 0;
    const accountDeleteFetch = vi.fn(async () => {
      call += 1;
      return new Response(
        JSON.stringify({ deletedCount: call === 1 ? 10 : 4, truncated: call === 1 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    const accountTotal = await deleteAllOwnR2AccountPhotos(
      accountDeleteFetch as unknown as typeof fetch
    );
    expect(accountTotal).toBe(14);
    expect(accountDeleteFetch).toHaveBeenCalledTimes(2);
  });

  it('calcula borrados transaccionales en R2 sin eliminar fotos aún referenciadas ni fotos persistidas al descartar', () => {
    const galleryUrl = `https://straikfail.com/api/photos/gallery/${GALLERY_KEY_A}`;
    const oldFavUrl = `https://straikfail.com/api/photos/private/${FAVORITE_KEY_A}`;
    const stagedProudUrl = `https://straikfail.com/api/photos/private/${PROUD_KEY_A}`;
    const otherUserUrl = `https://straikfail.com/api/photos/private/${FAVORITE_KEY_B}`;

    const toDeleteAfterSave = computeR2PhotoKeysToDeleteAfterSave({
      userId: USER_A,
      persistedBeforeSave: {
        mediaUrls: [{ url: galleryUrl, type: 'image' }],
        favoritePhotoUrl: oldFavUrl,
        proudPhotoUrl: null,
      },
      persistedAfterSave: {
        mediaUrls: [{ url: galleryUrl, type: 'image' }],
        favoritePhotoUrl: stagedProudUrl,
        proudPhotoUrl: null,
      },
      stagedUrlsDuringEdit: [stagedProudUrl, otherUserUrl],
    });
    // Debe borrar únicamente oldFavUrl (reemplazada); nunca galleryUrl, stagedProudUrl ni claves ajenas
    expect(toDeleteAfterSave).toEqual([FAVORITE_KEY_A]);

    const toCleanupOnDiscard = computeStagedR2PhotoKeysToCleanupOnDiscard({
      userId: USER_A,
      persistedBaseline: {
        mediaUrls: [{ url: galleryUrl, type: 'image' }],
        favoritePhotoUrl: oldFavUrl,
        proudPhotoUrl: null,
      },
      stagedUrlsDuringEdit: [oldFavUrl, stagedProudUrl, otherUserUrl],
    });
    expect(toCleanupOnDiscard).toEqual([PROUD_KEY_A]);
  });
});

describe('Etapa 3 — SecurePhotoImage y StraikUnlockablesVault con fotos privadas R2', () => {
  beforeEach(() => {
    clearPrivatePhotoUrlCache();
    mockAuthenticatedSession();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearPrivatePhotoUrlCache();
  });

  it('resuelve fotos privadas R2 en la bóveda pasando matchId para la pareja y omitiéndolo para el dueño, y reintenta si expira', async () => {
    const calls: Array<{ key: string; matchId?: string }> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        key: string;
        matchId?: string;
      };
      calls.push(body);
      const attempt = calls.filter((c) => c.key === body.key).length;
      return new Response(
        JSON.stringify({
          url: `https://signed.r2.example/${body.key}?attempt=${attempt}`,
          key: body.key,
          slot: body.key.includes('/favorite/') ? 'favorite' : 'proud',
          expiresIn: 300,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          authorization: body.matchId ? 'unlocked-straik' : 'owner',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const baseExp = createInitialStraikExperience(MATCH_ID);
    const unlockedExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 3,
      status: 'active',
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true },
        '2': { ...baseExp.stage_results['2'], outcome: 'won', revealed: true },
      },
    };

    const partner: MatchPartner = {
      id: USER_B,
      full_name: 'Nora',
      bio: 'Teclista',
      level: 'Avanzado',
      city_id: 2,
      city_name: 'Barcelona',
      instruments: ['Piano'],
      genres: ['Rock'],
      media_urls: [],
      disciplines_profile: [],
    };

    const currentProfile: UserProfile = {
      id: USER_A,
      full_name: 'Carlos',
      bio: 'Batería',
      level: 'Intermedio',
      city_id: 2,
      instruments: ['Batería'],
      genres: ['Rock'],
      media_urls: [],
      favorite_photo_url: `https://straikfail.com/api/photos/private/${FAVORITE_KEY_A}`,
      proud_photo_url: `https://straikfail.com/api/photos/private/${PROUD_KEY_A}`,
    };

    const partnerRewards: UnlockedPartnerProfileRewards = {
      partner_id: USER_B,
      favorite_photo_url: `https://straikfail.com/api/photos/private/${FAVORITE_KEY_B}`,
      proud_photo_url: `https://straikfail.com/api/photos/private/${PROUD_KEY_B}`,
      proud_photo_caption: 'Directo en sala',
      favorite_cultural_work: null,
      external_contacts: null,
    };

    const { getByAltText } = render(
      <StraikUnlockablesVault
        experience={unlockedExp}
        currentUserId={USER_A}
        currentProfile={currentProfile}
        partner={partner}
        ownPlanProposal={null}
        revealedPlans={{}}
        partnerUnlockedRewards={partnerRewards}
        onOpenProfileEditor={vi.fn()}
      />
    );

    await waitFor(() => {
      const partnerFav = getByAltText('Foto favorita de Nora') as HTMLImageElement;
      expect(partnerFav.src).toBe(
        `https://signed.r2.example/${FAVORITE_KEY_B}?attempt=1`
      );
      const ownFav = getByAltText('Foto favorita de Tú') as HTMLImageElement;
      expect(ownFav.src).toBe(
        `https://signed.r2.example/${FAVORITE_KEY_A}?attempt=1`
      );
    });

    // Verifica que para Nora se envió matchId y para Carlos (dueño) no se envió matchId
    expect(calls).toContainEqual({ key: FAVORITE_KEY_B, matchId: MATCH_ID });
    expect(calls).toContainEqual({ key: PROUD_KEY_B, matchId: MATCH_ID });
    expect(calls).toContainEqual({ key: FAVORITE_KEY_A });
    expect(calls).toContainEqual({ key: PROUD_KEY_A });

    // Si la URL temporal firmada falla (p.ej. expirada), SecurePhotoImage reintenta una vez con forceRefresh
    const partnerFavImg = getByAltText('Foto favorita de Nora') as HTMLImageElement;
    fireEvent.error(partnerFavImg);

    await waitFor(() => {
      const refreshed = getByAltText('Foto favorita de Nora') as HTMLImageElement;
      expect(refreshed.src).toBe(
        `https://signed.r2.example/${FAVORITE_KEY_B}?attempt=2`
      );
    });
  });

  it('muestra estado de respaldo limpio si el servidor deniega una foto privada (403)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error: 'Acceso denegado' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    const { getByText } = render(
      <SecurePhotoImage
        src={`https://straikfail.com/api/photos/private/${FAVORITE_KEY_B}`}
        alt="Foto privada restringida"
        matchId={MATCH_ID}
      />
    );

    await waitFor(() => {
      expect(getByText(/Fotografía privada no disponible/i)).toBeInTheDocument();
    });
  });
});
