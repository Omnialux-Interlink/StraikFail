import { describe, it, expect } from 'vitest';
import {
  CATEGORIES_TREE,
  FLATTENED_CATEGORIES,
  MUSIC_STYLE_ALL_ID,
  getAllowedLevelsForDiscipline,
  searchCategories,
} from '../data/categoriesCatalog';
import {
  PROFILE_PUBLIC_SELECT,
  buildLegacyDisciplinesFromInstruments,
  deriveLegacyMusicFieldsFromDisciplines,
  getDiscoveryProfileReadiness,
  matchesDisciplineCriterion,
  matchesMutualDisciplines,
  normalizeComparableLevel,
  normalizeDisciplineSelection,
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
      bio: 'Percusión y senderismo',
      level: 'Intermedio',
      city_id: null,
      city_name: null,
      province: null,
      instruments: ['Batería'],
      genres: ['Rock'],
      media_urls: [],
      disciplines_profile: [
        {
          id: 'musica-percusion',
          label: 'Percusión',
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

  it('getDiscoveryProfileReadiness exige disciplines_profile y seeking_disciplines, y permite sin ciudad solo en Toda España', () => {
    const profileWithoutSeeking: UserProfile = {
      id: USER_ID,
      full_name: 'Carlos',
      bio: 'Escalador',
      level: null,
      city_id: 1,
      instruments: [],
      genres: [],
      media_urls: [],
      disciplines_profile: [
        {
          id: 'deportes-escalada',
          label: 'Escalada',
          icon: '🧗',
          level: 'Avanzado',
        },
      ],
      seeking_disciplines: [],
    };

    const readinessMissingSeeking = getDiscoveryProfileReadiness(
      profileWithoutSeeking
    );
    expect(readinessMissingSeeking.missingOwnDisciplines).toBe(false);
    expect(readinessMissingSeeking.missingSeekingDisciplines).toBe(true);
    expect(readinessMissingSeeking.isReady).toBe(false);

    const profileWithoutCity: UserProfile = {
      ...profileWithoutSeeking,
      city_id: null,
      seeking_disciplines: [
        {
          id: 'deportes-escalada',
          label: 'Escalada',
          icon: '🧗',
          level: 'Cualquiera',
        },
      ],
    };

    expect(getDiscoveryProfileReadiness(profileWithoutCity).isReady).toBe(false);
    expect(
      getDiscoveryProfileReadiness(profileWithoutCity, {
        allowWithoutCity: true,
      }).isReady
    ).toBe(true);
  });

  it('getDiscoveryProfileReadiness devuelve isReady: true sin disciplinas cuando browseAllUsers es true', () => {
    const emptyDisciplinesWithCity: UserProfile = {
      id: USER_ID,
      full_name: 'Lucía',
      bio: 'Recién llegada',
      level: null,
      city_id: 1,
      instruments: [],
      genres: [],
      media_urls: [],
      disciplines_profile: [],
      seeking_disciplines: [],
    };

    expect(
      getDiscoveryProfileReadiness(emptyDisciplinesWithCity, {
        browseAllUsers: false,
      }).isReady
    ).toBe(false);

    const openWithCity = getDiscoveryProfileReadiness(
      emptyDisciplinesWithCity,
      { browseAllUsers: true }
    );
    expect(openWithCity.missingOwnDisciplines).toBe(true);
    expect(openWithCity.missingSeekingDisciplines).toBe(true);
    expect(openWithCity.missingCity).toBe(false);
    expect(openWithCity.isReady).toBe(true);

    const emptyDisciplinesWithoutCity: UserProfile = {
      ...emptyDisciplinesWithCity,
      city_id: null,
    };

    expect(
      getDiscoveryProfileReadiness(emptyDisciplinesWithoutCity, {
        browseAllUsers: true,
        allowWithoutCity: false,
      }).isReady
    ).toBe(false);

    expect(
      getDiscoveryProfileReadiness(emptyDisciplinesWithoutCity, {
        browseAllUsers: true,
        allowWithoutCity: true,
      }).isReady
    ).toBe(true);
  });

  it('expone exactamente las 3 categorías (Música, Deportes y Cultura y expresión) con todas sus subdivisiones y niveles diferenciados', () => {
    expect(CATEGORIES_TREE.map((c) => ({ id: c.id, label: c.label }))).toEqual([
      { id: 'musica', label: 'Música' },
      { id: 'deportes', label: 'Deportes' },
      { id: 'cultura-expresion', label: 'Cultura y expresión' },
    ]);

    const [musica, deportes, cultura] = CATEGORIES_TREE;

    // Música: Estilos musicales + Instrumentos y especialidades
    expect(musica.children?.map((c) => c.label)).toEqual([
      'Estilos musicales',
      'Instrumentos y especialidades',
    ]);
    expect(musica.children?.[0].children?.map((c) => c.label)).toEqual([
      'Todos',
      'Rock',
      'Pop',
      'Rap',
      'Clásica',
      'Jazz',
      'Otro',
    ]);
    expect(musica.children?.[1].children?.map((c) => c.label)).toEqual([
      'Piano',
      'Guitarra',
      'Percusión',
      'Voz',
      'Saxofón',
      'Bajo',
      'Otros',
    ]);

    // Deportes: exactamente 11 disciplinas
    expect(deportes.children?.map((c) => c.label)).toEqual([
      'Running',
      'Fútbol',
      'Senderismo',
      'Bici',
      'Skate',
      'Ski',
      'Pádel',
      'Yoga',
      'Escalada',
      'Artes marciales',
      'Airsoft',
    ]);

    // Cultura y expresión: 10 subdivisiones, incluyendo Intercambio de idiomas (5) y Baile (5)
    expect(cultura.children?.map((c) => c.label)).toEqual([
      'Dibujo',
      'Fotografía',
      'Graffiti',
      'Teatro',
      'Voluntariado',
      'Intercambio de idiomas',
      'Baile',
      'Ajedrez',
      'Equitación',
      'Juegos de rol',
    ]);
    const idiomasNode = cultura.children?.find((c) => c.id === 'cultura-idiomas');
    expect(idiomasNode?.children?.map((c) => c.label)).toEqual([
      'Inglés',
      'Francés',
      'Italiano',
      'Ruso',
      'Chino',
    ]);
    const baileNode = cultura.children?.find((c) => c.id === 'cultura-baile');
    expect(baileNode?.children?.map((c) => c.label)).toEqual([
      'Latino',
      'Break',
      'Urbano',
      'Salón',
      'Tradicional',
    ]);

    // No existe tarjeta duplicada "any-musica-estilos" porque existe "Todos"
    expect(
      FLATTENED_CATEGORIES.some((item) => item.id === 'any-musica-estilos')
    ).toBe(false);
    expect(
      FLATTENED_CATEGORIES.some((item) => item.id === MUSIC_STYLE_ALL_ID)
    ).toBe(true);

    // Niveles diferenciados: Instrumentos (Avanzado/Profesional), Deportes (Avanzado), Estilos & Cultura (sin nivel)
    for (const instrument of musica.children?.[1].children ?? []) {
      expect(getAllowedLevelsForDiscipline(instrument.id, 'profile')).toEqual([
        'Principiante',
        'Intermedio',
        'Avanzado/Profesional',
      ]);
      expect(getAllowedLevelsForDiscipline(instrument.id, 'seeking')).toEqual([
        'Cualquiera',
        'Principiante',
        'Intermedio',
        'Avanzado/Profesional',
      ]);
    }

    for (const sport of deportes.children ?? []) {
      expect(getAllowedLevelsForDiscipline(sport.id, 'profile')).toEqual([
        'Principiante',
        'Intermedio',
        'Avanzado',
      ]);
      expect(getAllowedLevelsForDiscipline(sport.id, 'seeking')).toEqual([
        'Cualquiera',
        'Principiante',
        'Intermedio',
        'Avanzado',
      ]);
    }

    for (const noLevelId of [
      MUSIC_STYLE_ALL_ID,
      'musica-estilo-rock',
      'musica-estilo-jazz',
      'cultura-dibujo',
      'cultura-idiomas-ingles',
      'cultura-idiomas-chino',
      'cultura-baile-latino',
      'cultura-baile-tradicional',
      'cultura-juegos-rol',
    ]) {
      expect(getAllowedLevelsForDiscipline(noLevelId, 'profile')).toEqual([]);
      expect(getAllowedLevelsForDiscipline(noLevelId, 'seeking')).toEqual([]);
    }

    // Buscador localiza elementos de las 3 categorías y elimina categorías antiguas
    expect(searchCategories('saxofon').some((i) => i.id === 'musica-saxofon')).toBe(true);
    expect(searchCategories('airsoft').some((i) => i.id === 'deportes-airsoft')).toBe(true);
    expect(searchCategories('chino').some((i) => i.id === 'cultura-idiomas-chino')).toBe(true);
    expect(searchCategories('equitacion').some((i) => i.id === 'cultura-equitacion')).toBe(true);
    expect(searchCategories('reposteria')).toHaveLength(0);
    expect(searchCategories('solo quedar')).toHaveLength(0);
  });

  it('normaliza niveles diferenciados, guarda level: null en Estilos y Cultura y rechaza incompatibilidades bidireccionales', () => {
    const piano = normalizeDisciplineSelection(
      { id: 'musica-piano', level: 'Avanzado/Profesional' },
      'profile'
    );
    const padel = normalizeDisciplineSelection(
      { id: 'deportes-padel', level: 'Avanzado/Profesional' },
      'profile'
    );
    const jazz = normalizeDisciplineSelection(
      { id: 'musica-estilo-jazz', level: 'Intermedio' },
      'profile'
    );
    const dibujo = normalizeDisciplineSelection(
      { id: 'cultura-dibujo', level: 'Avanzado' },
      'profile'
    );
    const ingles = normalizeDisciplineSelection(
      { id: 'cultura-idiomas-ingles', level: 'Intermedio' },
      'profile'
    );
    const baileLatino = normalizeDisciplineSelection(
      { id: 'cultura-baile-latino', level: 'Principiante' },
      'seeking'
    );

    expect(piano?.level).toBe('Avanzado/Profesional');
    expect(padel?.level).toBe('Avanzado');
    expect(jazz?.level).toBeNull();
    expect(dibujo?.level).toBeNull();
    expect(ingles?.level).toBeNull();
    expect(baileLatino?.level).toBeNull();

    expect(normalizeComparableLevel('Avanzado/Profesional')).toBe(
      'Avanzado/Profesional'
    );

    // Derivación legacy de instrumentos, géneros compatibles y nivel
    const legacy = deriveLegacyMusicFieldsFromDisciplines([
      piano!,
      normalizeDisciplineSelection(
        { id: 'musica-percusion', level: 'Intermedio' },
        'profile'
      )!,
      normalizeDisciplineSelection(
        { id: 'musica-voz', level: 'Principiante' },
        'profile'
      )!,
      normalizeDisciplineSelection(
        { id: 'musica-saxofon', level: 'Intermedio' },
        'profile'
      )!,
      normalizeDisciplineSelection(
        { id: 'musica-estilo-rock', level: null },
        'profile'
      )!,
      jazz!,
    ]);
    expect(legacy.instruments).toEqual(
      expect.arrayContaining(['Piano', 'Batería', 'Cantante', 'Otro'])
    );
    expect(legacy.genres).toEqual(['Rock']);
    expect(legacy.level).toBe('Profesional');

    // Hidratación desde instrumentos legacy a nuevos IDs
    const fromLegacy = buildLegacyDisciplinesFromInstruments(
      ['Batería', 'Cantante'],
      'Profesional',
      ['Rap']
    );
    expect(fromLegacy.map((d) => `${d.id}:${d.level}`)).toEqual([
      'musica-percusion:Avanzado/Profesional',
      'musica-voz:Avanzado/Profesional',
      'musica-estilo-rap:null',
    ]);

    // Coincidencia simétrica de Todos en Estilos musicales y validación estricta de nivel
    const styleTodos = normalizeDisciplineSelection(
      { id: MUSIC_STYLE_ALL_ID, level: null },
      'seeking'
    )!;
    const styleRock = normalizeDisciplineSelection(
      { id: 'musica-estilo-rock', level: null },
      'profile'
    )!;
    expect(matchesDisciplineCriterion(styleRock, styleTodos)).toBe(true);
    expect(matchesDisciplineCriterion(styleTodos, styleRock)).toBe(true);
    expect(matchesDisciplineCriterion(jazz!, styleRock)).toBe(false);

    const padelPrincipiante = normalizeDisciplineSelection(
      { id: 'deportes-padel', level: 'Principiante' },
      'profile'
    )!;
    const seekPadelAvanzado = normalizeDisciplineSelection(
      { id: 'deportes-padel', level: 'Avanzado' },
      'seeking'
    )!;
    expect(matchesDisciplineCriterion(padelPrincipiante, seekPadelAvanzado)).toBe(false);
    expect(matchesDisciplineCriterion(padel!, seekPadelAvanzado)).toBe(true);

    // Compatibilidad mutua en ambas direcciones (acepta si ambas encajan, rechaza si falla cualquiera)
    const userA = {
      instruments: [] as UserProfile['instruments'],
      level: null,
      disciplines_profile: [piano!, styleRock],
      seeking_disciplines: [
        normalizeDisciplineSelection(
          { id: 'musica-percusion', level: 'Intermedio' },
          'seeking'
        )!,
      ],
    };
    const userBCompatible = {
      instruments: [] as UserProfile['instruments'],
      level: null,
      disciplines_profile: [
        normalizeDisciplineSelection(
          { id: 'musica-percusion', level: 'Intermedio' },
          'profile'
        )!,
      ],
      seeking_disciplines: [
        normalizeDisciplineSelection(
          { id: 'musica-piano', level: 'Avanzado/Profesional' },
          'seeking'
        )!,
      ],
    };
    expect(matchesMutualDisciplines(userA, userBCompatible)).toBe(true);

    // Falla Dirección 2 (B busca Principiante en Piano, pero A es Avanzado/Profesional)
    const userBWrongLevel = {
      ...userBCompatible,
      seeking_disciplines: [
        normalizeDisciplineSelection(
          { id: 'musica-piano', level: 'Principiante' },
          'seeking'
        )!,
      ],
    };
    expect(matchesMutualDisciplines(userA, userBWrongLevel)).toBe(false);

    // Falla Dirección 1 (B ofrece Percusión Principiante, pero A busca Intermedio)
    const userBOfferedWrongLevel = {
      ...userBCompatible,
      disciplines_profile: [
        normalizeDisciplineSelection(
          { id: 'musica-percusion', level: 'Principiante' },
          'profile'
        )!,
      ],
    };
    expect(matchesMutualDisciplines(userA, userBOfferedWrongLevel)).toBe(false);

    // Falla Dirección 2 por disciplina distinta (B busca Fútbol en vez de Piano)
    const userBUnrelatedSeeking = {
      ...userBCompatible,
      seeking_disciplines: [
        normalizeDisciplineSelection(
          { id: 'deportes-futbol', level: 'Cualquiera' },
          'seeking'
        )!,
      ],
    };
    expect(matchesMutualDisciplines(userA, userBUnrelatedSeeking)).toBe(false);

    // getDiscoveryProfileReadiness también rechaza si falta disciplines_profile (aunque exista seeking_disciplines)
    const profileWithoutOwn: UserProfile = {
      id: USER_ID,
      full_name: 'Solo Busco',
      bio: '',
      level: null,
      city_id: 1,
      instruments: [],
      genres: [],
      media_urls: [],
      disciplines_profile: [],
      seeking_disciplines: [
        normalizeDisciplineSelection(
          { id: 'deportes-running', level: 'Cualquiera' },
          'seeking'
        )!,
      ],
    };
    const readinessWithoutOwn = getDiscoveryProfileReadiness(profileWithoutOwn);
    expect(readinessWithoutOwn.isReady).toBe(false);
    expect(readinessWithoutOwn.missingOwnDisciplines).toBe(true);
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
