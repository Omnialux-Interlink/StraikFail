import { describe, it, expect } from 'vitest';
import {
  PROFILE_PUBLIC_SELECT,
  isDiscoveryProfileReady,
  normalizeDiscoveryFeedRow,
} from '../lib/profileUtils';
import {
  SPAIN_PROVINCES,
  isValidSpainCoordinates,
  normalizeSpanishSearchText,
} from '../lib/spainMunicipalities';
import {
  canImmediatelyDeleteRemovedUrl,
  computeStagedPathsToCleanupOnDiscard,
  computeStoragePathsToDeleteAfterSave,
} from '../lib/storageSyncUtils';
import { DiscoveryFeedRpcRow, UserProfile } from '../types/models';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const BUCKET_URL_PREFIX = `https://example.supabase.co/storage/v1/object/public/profile-media/${USER_ID}`;

describe('Privacidad de perfiles, descubrimiento y municipios de España', () => {
  it('PROFILE_PUBLIC_SELECT excluye todas las columnas privadas y recompensas desbloqueables', () => {
    const privateColumns = [
      'favorite_photo_url',
      'proud_photo_url',
      'proud_photo_caption',
      'favorite_cultural_work',
      'external_contacts',
      'seeking_disciplines',
    ];

    for (const column of privateColumns) {
      expect(PROFILE_PUBLIC_SELECT).not.toContain(column);
    }
  });

  it('normalizeDiscoveryFeedRow no expone seeking_disciplines y preserva distance_km null en Toda España', () => {
    const rpcRow: DiscoveryFeedRpcRow = {
      id: '22222222-2222-2222-2222-222222222222',
      full_name: 'Sofía',
      bio: 'Batería y senderismo',
      level: 'Intermedio',
      city_id: null,
      city_name: null,
      province: null,
      instruments: ['Batería'],
      genres: ['Rock'],
      media_urls: [],
      disciplines_profile: [
        {
          id: 'musica-bateria',
          label: 'Batería',
          icon: '🥁',
          level: 'Intermedio',
        },
      ],
      distance_km: null,
    };

    const normalized = normalizeDiscoveryFeedRow(rpcRow);
    expect(normalized.distance_km).toBeNull();
    expect(normalized.city_name).toBeNull();
    expect(normalized.seeking_disciplines).toBeUndefined();
  });

  it('isDiscoveryProfileReady permite perfiles sin ciudad en modo Toda España pero la requiere en modo radio', () => {
    const profileWithoutCity: UserProfile = {
      id: USER_ID,
      full_name: 'Carlos',
      bio: 'Escalador',
      level: null,
      city_id: null,
      instruments: [],
      genres: [],
      media_urls: [],
      disciplines_profile: [
        {
          id: 'deporte-escalada',
          label: 'Escalada',
          icon: '🧗',
          level: 'Avanzado',
        },
      ],
      seeking_disciplines: [],
    };

    expect(isDiscoveryProfileReady(profileWithoutCity)).toBe(false);
    expect(
      isDiscoveryProfileReady(profileWithoutCity, { allowWithoutCity: true })
    ).toBe(true);
  });

  it('cubre las 50 provincias españolas más Ceuta y Melilla y valida coordenadas de Península, Baleares y Canarias', () => {
    expect(SPAIN_PROVINCES).toHaveLength(52);
    expect(normalizeSpanishSearchText('Álava')).toBe('alava');
    expect(normalizeSpanishSearchText('Málaga')).toBe('malaga');

    // Madrid (Península)
    expect(isValidSpainCoordinates(40.4168, -3.7038)).toBe(true);
    // Palma (Illes Balears)
    expect(isValidSpainCoordinates(39.5696, 2.6502)).toBe(true);
    // Las Palmas de Gran Canaria (Canarias)
    expect(isValidSpainCoordinates(28.1235, -15.4363)).toBe(true);
    // Fuera de España (Nueva York)
    expect(isValidSpainCoordinates(40.7128, -74.006)).toBe(false);
  });
});

describe('Sincronización segura de Supabase Storage (sin borrado prematuro)', () => {
  const persistedFavUrl = `${BUCKET_URL_PREFIX}/unlockable_favorite_old.jpg`;
  const persistedGalleryUrl = `${BUCKET_URL_PREFIX}/gallery_1.jpg`;
  const stagedNewUrl = `${BUCKET_URL_PREFIX}/unlockable_favorite_new.jpg`;

  const persistedBaseline = {
    mediaUrls: [
      { url: persistedGalleryUrl, type: 'image' as const, name: 'gallery_1.jpg' },
    ],
    favoritePhotoUrl: persistedFavUrl,
    proudPhotoUrl: null,
  };

  it('NUNCA borra de inmediato una imagen que ya está persistida en BD', () => {
    const canDelete = canImmediatelyDeleteRemovedUrl({
      url: persistedFavUrl,
      persistedBaseline,
      stagedUrlsDuringEdit: [stagedNewUrl],
      nextDraftSnapshot: {
        mediaUrls: persistedBaseline.mediaUrls,
        favoritePhotoUrl: stagedNewUrl,
        proudPhotoUrl: null,
      },
    });

    expect(canDelete).toBe(false);
  });

  it('sí permite limpiar de inmediato una subida temporal no guardada todavía', () => {
    const canDelete = canImmediatelyDeleteRemovedUrl({
      url: stagedNewUrl,
      persistedBaseline,
      stagedUrlsDuringEdit: [stagedNewUrl],
      nextDraftSnapshot: {
        mediaUrls: persistedBaseline.mediaUrls,
        favoritePhotoUrl: null,
        proudPhotoUrl: null,
      },
    });

    expect(canDelete).toBe(true);
  });

  it('borra la imagen antigua en Storage SOLO tras guardar el perfil con éxito y conserva imágenes compartidas', () => {
    const pathsAfterSave = computeStoragePathsToDeleteAfterSave({
      userId: USER_ID,
      persistedBeforeSave: {
        mediaUrls: persistedBaseline.mediaUrls,
        favoritePhotoUrl: persistedFavUrl,
        proudPhotoUrl: persistedGalleryUrl, // compartida con galería
      },
      persistedAfterSave: {
        mediaUrls: persistedBaseline.mediaUrls,
        favoritePhotoUrl: stagedNewUrl,
        proudPhotoUrl: null, // quitada de proud, pero sigue en galería
      },
      stagedUrlsDuringEdit: [stagedNewUrl],
    });

    expect(pathsAfterSave).toEqual([`${USER_ID}/unlockable_favorite_old.jpg`]);
    expect(pathsAfterSave).not.toContain(`${USER_ID}/gallery_1.jpg`);
  });

  it('al descartar cambios limpia únicamente subidas temporales y deja intactos los archivos guardados', () => {
    const cleanupOnDiscard = computeStagedPathsToCleanupOnDiscard({
      userId: USER_ID,
      persistedBaseline,
      stagedUrlsDuringEdit: [stagedNewUrl, persistedFavUrl],
    });

    expect(cleanupOnDiscard).toEqual([`${USER_ID}/unlockable_favorite_new.jpg`]);
    expect(cleanupOnDiscard).not.toContain(
      `${USER_ID}/unlockable_favorite_old.jpg`
    );
  });
});
