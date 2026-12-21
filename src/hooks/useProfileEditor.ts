import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  buildLegacyDisciplinesFromInstruments,
  deriveLegacyMusicFieldsFromDisciplines,
  extractStorageRelativePath,
  formatCityLabel,
  getErrorMessage,
  hasSelectedMusicDiscipline,
  isSafeHttpUrl,
  normalizeDisciplineSelections,
  normalizeExternalContacts,
  resolveMediaTypeFromMime,
} from '../lib/profileUtils';
import {
  SPAIN_PROVINCES,
  normalizeSpanishSearchText,
  registerSpainMunicipality,
  searchSpainCities,
} from '../lib/spainMunicipalities';
import {
  deleteR2Photos,
  extractManagedR2PhotoKeyForUser,
  uploadPhotoToR2,
} from '../lib/photoStorageClient';
import {
  canImmediatelyDeleteRemovedUrl,
  computeR2PhotoKeysToDeleteAfterSave,
  computeStagedPathsToCleanupOnDiscard,
  computeStagedR2PhotoKeysToCleanupOnDiscard,
  computeStoragePathsToDeleteAfterSave,
} from '../lib/storageSyncUtils';
import {
  CitySpain,
  CulturalWorkCategory,
  CulturalWorkInfo,
  DisciplineSelection,
  DiscoveryFeedItem,
  ExternalContactLinks,
  GenreType,
  MediaItem,
  ProfileUpsertPayload,
  UserProfile,
} from '../types/models';

const MAX_MEDIA_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_RAW_IMAGE_BEFORE_COMPRESSION_BYTES = 40 * 1024 * 1024; // 40 MB tope antes de comprimir a WebP
const MEDIA_BUCKET_NAME = 'profile-media';

export interface UseProfileEditorParams {
  currentUserId: string | null;
  currentProfile: UserProfile | null;
  defaultDisplayName?: string;
  citiesCatalog: CitySpain[];
  onUpdateCitiesCatalog: React.Dispatch<React.SetStateAction<CitySpain[]>>;
  onRefreshProfile: (userId: string) => Promise<boolean>;
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
}

export function useProfileEditor({
  currentUserId,
  currentProfile,
  defaultDisplayName = '',
  citiesCatalog,
  onUpdateCitiesCatalog,
  onRefreshProfile,
  onShowSnackbar,
}: UseProfileEditorParams) {
  // Estado del formulario /profile
  const [draftName, setDraftName] = useState<string>('');
  const [draftBio, setDraftBio] = useState<string>('');
  const [draftCityId, setDraftCityId] = useState<number | null>(null);
  const [citySearchQuery, setCitySearchQuery] = useState<string>('');
  const [showCityDropdown, setShowCityDropdown] = useState<boolean>(false);
  const [remoteCities, setRemoteCities] = useState<CitySpain[]>([]);
  const [searchingCities, setSearchingCities] = useState<boolean>(false);
  const [showCustomCityForm, setShowCustomCityForm] = useState<boolean>(false);
  const [customCityName, setCustomCityName] = useState<string>('');
  const [customCityProvince, setCustomCityProvince] = useState<string>(
    SPAIN_PROVINCES[0]?.name ?? 'Madrid'
  );
  const [registeringCustomCity, setRegisteringCustomCity] =
    useState<boolean>(false);
  const [hasUnsavedProfileChanges, setHasUnsavedProfileChanges] =
    useState<boolean>(false);
  const [draftOwnDisciplines, setDraftOwnDisciplines] = useState<
    DisciplineSelection[]
  >([]);
  const [draftSeekingDisciplines, setDraftSeekingDisciplines] = useState<
    DisciplineSelection[]
  >([]);
  const [draftMedia, setDraftMedia] = useState<MediaItem[]>([]);

  // Información permanente del perfil desbloqueable tras etapas 1, 2 y 3 de cada Straik
  const [draftFavoritePhotoUrl, setDraftFavoritePhotoUrl] =
    useState<string>('');
  const [draftProudPhotoUrl, setDraftProudPhotoUrl] = useState<string>('');
  const [draftProudPhotoCaption, setDraftProudPhotoCaption] =
    useState<string>('');
  const [draftCulturalCategory, setDraftCulturalCategory] =
    useState<CulturalWorkCategory>('Canción');
  const [draftCulturalTitle, setDraftCulturalTitle] = useState<string>('');
  const [draftCulturalNote, setDraftCulturalNote] = useState<string>('');

  // Contactos externos desbloqueados al completar la Etapa 5
  const [draftContactInstagram, setDraftContactInstagram] =
    useState<string>('');
  const [draftContactWhatsapp, setDraftContactWhatsapp] = useState<string>('');
  const [draftContactTelegram, setDraftContactTelegram] = useState<string>('');
  const [draftContactOtherLabel, setDraftContactOtherLabel] =
    useState<string>('');
  const [draftContactOtherValue, setDraftContactOtherValue] =
    useState<string>('');

  const [uploadingUnlockableSlot, setUploadingUnlockableSlot] = useState<
    'favorite' | 'proud' | null
  >(null);
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [uploadingMedia, setUploadingMedia] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const favoritePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const proudPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const cityDropdownContainerRef = useRef<HTMLDivElement | null>(null);
  const isProfileDirtyRef = useRef<boolean>(false);
  const stagedUploadsRef = useRef<Set<string>>(new Set());
  const syncedProfileIdRef = useRef<string | null>(null);

  const markProfileDirty = useCallback(() => {
    isProfileDirtyRef.current = true;
    setHasUnsavedProfileChanges(true);
  }, []);

  const resetEditorSessionState = useCallback(() => {
    isProfileDirtyRef.current = false;
    stagedUploadsRef.current.clear();
    syncedProfileIdRef.current = null;
    setHasUnsavedProfileChanges(false);
    setShowCustomCityForm(false);
    setShowCityDropdown(false);
    setRemoteCities([]);
  }, []);

  // Cerrar el desplegable de ciudades al hacer clic fuera o pulsar Escape
  useEffect(() => {
    if (!showCityDropdown) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      if (
        cityDropdownContainerRef.current &&
        !cityDropdownContainerRef.current.contains(event.target as Node)
      ) {
        setShowCityDropdown(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowCityDropdown(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDownOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showCityDropdown]);

  // Sincronizar el formulario de perfil con `currentProfile` fuera de una edición activa o guardado
  useEffect(() => {
    if (!currentProfile) {
      syncedProfileIdRef.current = null;
      if (isProfileDirtyRef.current || savingProfile) {
        return;
      }
      stagedUploadsRef.current.clear();
      setHasUnsavedProfileChanges(false);
      setDraftName(defaultDisplayName.trim());
      setDraftBio('');
      setDraftCityId(null);
      setDraftOwnDisciplines([]);
      setDraftSeekingDisciplines([]);
      setDraftMedia([]);
      setDraftFavoritePhotoUrl('');
      setDraftProudPhotoUrl('');
      setDraftProudPhotoCaption('');
      setDraftCulturalCategory('Canción');
      setDraftCulturalTitle('');
      setDraftCulturalNote('');
      setDraftContactInstagram('');
      setDraftContactWhatsapp('');
      setDraftContactTelegram('');
      setDraftContactOtherLabel('');
      setDraftContactOtherValue('');
      setCitySearchQuery('');
      return;
    }

    const isDifferentUser = syncedProfileIdRef.current !== currentProfile.id;
    if (
      !isDifferentUser &&
      (isProfileDirtyRef.current ||
        savingProfile ||
        uploadingMedia ||
        uploadingUnlockableSlot !== null)
    ) {
      return;
    }

    syncedProfileIdRef.current = currentProfile.id;
    isProfileDirtyRef.current = false;
    setHasUnsavedProfileChanges(false);
    setDraftName(currentProfile.full_name || '');
    setDraftBio(currentProfile.bio || '');
    setDraftCityId(currentProfile.city_id ?? null);
    const hydratedOwnDisciplines =
      currentProfile.disciplines_profile &&
      currentProfile.disciplines_profile.length > 0
        ? normalizeDisciplineSelections(
            currentProfile.disciplines_profile,
            'profile'
          )
        : buildLegacyDisciplinesFromInstruments(
            currentProfile.instruments,
            currentProfile.level,
            currentProfile.genres
          );
    const hydratedSeekingDisciplines = normalizeDisciplineSelections(
      currentProfile.seeking_disciplines ?? [],
      'seeking'
    );
    setDraftOwnDisciplines(hydratedOwnDisciplines);
    setDraftSeekingDisciplines(hydratedSeekingDisciplines);
    setDraftMedia(currentProfile.media_urls);
    setDraftFavoritePhotoUrl(currentProfile.favorite_photo_url || '');
    setDraftProudPhotoUrl(currentProfile.proud_photo_url || '');
    setDraftProudPhotoCaption(currentProfile.proud_photo_caption || '');
    setDraftCulturalCategory(
      currentProfile.favorite_cultural_work?.category || 'Canción'
    );
    setDraftCulturalTitle(currentProfile.favorite_cultural_work?.title || '');
    setDraftCulturalNote(currentProfile.favorite_cultural_work?.note || '');
    setDraftContactInstagram(currentProfile.external_contacts?.instagram || '');
    setDraftContactWhatsapp(currentProfile.external_contacts?.whatsapp || '');
    setDraftContactTelegram(currentProfile.external_contacts?.telegram || '');
    setDraftContactOtherLabel(
      currentProfile.external_contacts?.other_label || ''
    );
    setDraftContactOtherValue(
      currentProfile.external_contacts?.other_value || ''
    );

    if (currentProfile.cities_spain) {
      setCitySearchQuery(formatCityLabel(currentProfile.cities_spain));
    } else if (currentProfile.city_id) {
      const matchedCity = citiesCatalog.find(
        (c) => c.id === currentProfile.city_id
      );
      setCitySearchQuery(matchedCity ? formatCityLabel(matchedCity) : '');
    } else {
      setCitySearchQuery('');
    }
  }, [
    currentProfile,
    defaultDisplayName,
    citiesCatalog,
    savingProfile,
    uploadingMedia,
    uploadingUnlockableSlot,
  ]);

  // Derivación unificada de instrumentos, géneros compatibles y nivel general desde `draftOwnDisciplines`
  const derivedDraftLegacyMusic = useMemo(
    () => deriveLegacyMusicFieldsFromDisciplines(draftOwnDisciplines),
    [draftOwnDisciplines]
  );
  const hasDraftMusicDiscipline = useMemo(
    () => hasSelectedMusicDiscipline(draftOwnDisciplines),
    [draftOwnDisciplines]
  );
  const effectiveDraftGenres = useMemo<GenreType[]>(
    () => (hasDraftMusicDiscipline ? derivedDraftLegacyMusic.genres : []),
    [hasDraftMusicDiscipline, derivedDraftLegacyMusic.genres]
  );

  // Edición unificada: `CategorySelector` es la única fuente de verdad para disciplinas, estilos musicales, instrumentos y niveles
  const handleChangeDraftOwnDisciplines = useCallback(
    (nextOwn: DisciplineSelection[]) => {
      markProfileDirty();
      setDraftOwnDisciplines(normalizeDisciplineSelections(nextOwn, 'profile'));
    },
    [markProfileDirty]
  );

  const handleChangeDraftSeekingDisciplines = useCallback(
    (nextSeeking: DisciplineSelection[]) => {
      markProfileDirty();
      setDraftSeekingDisciplines(
        normalizeDisciplineSelections(nextSeeking, 'seeking')
      );
    },
    [markProfileDirty]
  );

  // Subida multimedia:
  // - Todas las fotografías (`image/*`) se comprimen a WebP en cliente y se suben directamente a Cloudflare R2 (`gallery`).
  // - Audios/vídeos no fotográficos conservan el flujo multimedia estándar (máx. 15 MB).
  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const fileList = e.target.files;
      if (!fileList || fileList.length === 0 || !currentUserId) return;

      setUploadingMedia(true);
      try {
        const newlyUploaded: MediaItem[] = [];

        for (let i = 0; i < fileList.length; i++) {
          const file = fileList[i];
          const isImageFile =
            file.type.startsWith('image/') ||
            (!file.type &&
              /\.(webp|jpe?g|png|gif|avif|heic|heif)$/i.test(file.name));

          if (isImageFile) {
            if (file.size > MAX_RAW_IMAGE_BEFORE_COMPRESSION_BYTES) {
              onShowSnackbar(
                `La fotografía "${file.name}" es demasiado grande para procesarse en el navegador.`,
                'error'
              );
              continue;
            }

            try {
              const uploaded = await uploadPhotoToR2({
                file,
                slot: 'gallery',
              });
              stagedUploadsRef.current.add(uploaded.canonicalUrl);
              newlyUploaded.push({
                url: uploaded.canonicalUrl,
                type: 'image',
                name: uploaded.fileName,
              });
            } catch (uploadErr: unknown) {
              onShowSnackbar(
                `Error al subir "${file.name}": ${getErrorMessage(uploadErr)}`,
                'error'
              );
            }
            continue;
          }

          if (!file.type.startsWith('video/') && !file.type.startsWith('audio/')) {
            onShowSnackbar(
              `Formato no admitido para "${file.name}". Solo se aceptan imágenes, vídeos o audios.`,
              'error'
            );
            continue;
          }

          if (file.size > MAX_MEDIA_FILE_BYTES) {
            onShowSnackbar(
              `El archivo "${file.name}" supera el límite máximo permitido de 15 MB.`,
              'error'
            );
            continue;
          }

          const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const storagePath = `${currentUserId}/${Date.now()}_${sanitizedName}`;

          const { error: uploadError } = await supabase.storage
            .from(MEDIA_BUCKET_NAME)
            .upload(storagePath, file, {
              contentType: file.type || 'application/octet-stream',
              upsert: true,
            });

          if (uploadError) {
            onShowSnackbar(
              `Error al subir "${file.name}": ${uploadError.message}`,
              'error'
            );
            continue;
          }

          const {
            data: { publicUrl },
          } = supabase.storage
            .from(MEDIA_BUCKET_NAME)
            .getPublicUrl(storagePath);

          stagedUploadsRef.current.add(publicUrl);
          newlyUploaded.push({
            url: publicUrl,
            type: resolveMediaTypeFromMime(file.type),
            name: file.name,
          });
        }

        if (newlyUploaded.length > 0) {
          markProfileDirty();
          setDraftMedia((prev) => [...prev, ...newlyUploaded]);
          onShowSnackbar(
            'Archivo(s) subido(s). Pulsa "Guardar perfil" para confirmar los cambios.'
          );
        }
      } catch (err: unknown) {
        onShowSnackbar(
          `Error de red al subir multimedia: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setUploadingMedia(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    },
    [currentUserId, markProfileDirty, onShowSnackbar]
  );

  // Retirada segura de archivo multimedia:
  // Si el archivo ya estaba guardado en BD, NO se borra hasta que "Guardar perfil" tenga éxito.
  // Solo se elimina de inmediato si era una subida temporal aún no guardada.
  const handleRemoveMediaItem = useCallback(
    async (item: MediaItem) => {
      if (!currentUserId) return;

      const nextDraftMedia = draftMedia.filter((m) => m.url !== item.url);
      const persistedBaseline = {
        mediaUrls: currentProfile?.media_urls ?? [],
        favoritePhotoUrl: currentProfile?.favorite_photo_url ?? null,
        proudPhotoUrl: currentProfile?.proud_photo_url ?? null,
      };

      const shouldDeleteImmediately = canImmediatelyDeleteRemovedUrl({
        url: item.url,
        persistedBaseline,
        stagedUrlsDuringEdit: Array.from(stagedUploadsRef.current),
        nextDraftSnapshot: {
          mediaUrls: nextDraftMedia,
          favoritePhotoUrl: draftFavoritePhotoUrl.trim() || null,
          proudPhotoUrl: draftProudPhotoUrl.trim() || null,
        },
      });

      if (shouldDeleteImmediately) {
        const r2Key = extractManagedR2PhotoKeyForUser(item.url, currentUserId);
        if (r2Key) {
          try {
            await deleteR2Photos([r2Key]);
          } catch {
            // Limpieza best-effort de fotografía temporal no persistida en R2
          }
        } else {
          const relativePath = extractStorageRelativePath(
            item.url,
            currentUserId,
            MEDIA_BUCKET_NAME
          );
          if (relativePath) {
            try {
              await supabase.storage
                .from(MEDIA_BUCKET_NAME)
                .remove([relativePath]);
            } catch {
              // Limpieza best-effort de archivo temporal no persistido
            }
          }
        }
        stagedUploadsRef.current.delete(item.url);
      }

      markProfileDirty();
      setDraftMedia(nextDraftMedia);
    },
    [
      currentUserId,
      currentProfile,
      draftMedia,
      draftFavoritePhotoUrl,
      draftProudPhotoUrl,
      markProfileDirty,
    ]
  );

  // Retirada segura de foto desbloqueable (preserva archivos ya guardados hasta confirmar guardado)
  const handleClearUnlockablePhoto = useCallback(
    async (slot: 'favorite' | 'proud') => {
      const targetUrl =
        slot === 'favorite'
          ? draftFavoritePhotoUrl.trim()
          : draftProudPhotoUrl.trim();

      if (currentUserId && targetUrl) {
        const persistedBaseline = {
          mediaUrls: currentProfile?.media_urls ?? [],
          favoritePhotoUrl: currentProfile?.favorite_photo_url ?? null,
          proudPhotoUrl: currentProfile?.proud_photo_url ?? null,
        };
        const shouldDeleteImmediately = canImmediatelyDeleteRemovedUrl({
          url: targetUrl,
          persistedBaseline,
          stagedUrlsDuringEdit: Array.from(stagedUploadsRef.current),
          nextDraftSnapshot: {
            mediaUrls: draftMedia,
            favoritePhotoUrl:
              slot === 'favorite' ? null : draftFavoritePhotoUrl.trim() || null,
            proudPhotoUrl:
              slot === 'proud' ? null : draftProudPhotoUrl.trim() || null,
          },
        });

        if (shouldDeleteImmediately) {
          const r2Key = extractManagedR2PhotoKeyForUser(
            targetUrl,
            currentUserId
          );
          if (r2Key) {
            try {
              await deleteR2Photos([r2Key]);
            } catch {
              // Limpieza best-effort de subida temporal en R2
            }
          }
          stagedUploadsRef.current.delete(targetUrl);
        }
      }

      markProfileDirty();
      if (slot === 'favorite') {
        setDraftFavoritePhotoUrl('');
      } else {
        setDraftProudPhotoUrl('');
        setDraftProudPhotoCaption('');
      }
    },
    [
      currentUserId,
      currentProfile,
      draftMedia,
      draftFavoritePhotoUrl,
      draftProudPhotoUrl,
      markProfileDirty,
    ]
  );

  // Subida directa a Cloudflare R2 (bucket privado) de fotografía desbloqueable ("favorite" o "proud"):
  // Comprime a WebP en cliente, sube por URL firmada PUT y confirma en servidor.
  // Nunca borra la foto previamente persistida hasta que `upsert_own_profile` tenga éxito.
  const handleUploadUnlockablePhoto = useCallback(
    async (
      slot: 'favorite' | 'proud',
      e: React.ChangeEvent<HTMLInputElement>
    ) => {
      const file = e.target.files?.[0];
      if (!file || !currentUserId) return;

      if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
        onShowSnackbar(
          'Selecciona un archivo de imagen válido (JPG, PNG, WebP o GIF).',
          'error'
        );
        e.target.value = '';
        return;
      }

      if (file.size > MAX_RAW_IMAGE_BEFORE_COMPRESSION_BYTES) {
        onShowSnackbar(
          `La imagen "${file.name}" es demasiado grande para procesarse en el navegador.`,
          'error'
        );
        e.target.value = '';
        return;
      }

      const previousUrl =
        slot === 'favorite'
          ? draftFavoritePhotoUrl.trim()
          : draftProudPhotoUrl.trim();

      setUploadingUnlockableSlot(slot);
      try {
        const uploaded = await uploadPhotoToR2({
          file,
          slot,
        });
        const nextPhotoUrl = uploaded.canonicalUrl;

        stagedUploadsRef.current.add(nextPhotoUrl);

        // Si se sustituye una subida temporal anterior aún no persistida en BD, limpiarla sin tocar fotos guardadas
        if (previousUrl && previousUrl !== nextPhotoUrl) {
          const persistedBaseline = {
            mediaUrls: currentProfile?.media_urls ?? [],
            favoritePhotoUrl: currentProfile?.favorite_photo_url ?? null,
            proudPhotoUrl: currentProfile?.proud_photo_url ?? null,
          };
          const shouldCleanupStagedPrevious = canImmediatelyDeleteRemovedUrl({
            url: previousUrl,
            persistedBaseline,
            stagedUrlsDuringEdit: Array.from(stagedUploadsRef.current),
            nextDraftSnapshot: {
              mediaUrls: draftMedia,
              favoritePhotoUrl:
                slot === 'favorite'
                  ? nextPhotoUrl
                  : draftFavoritePhotoUrl.trim() || null,
              proudPhotoUrl:
                slot === 'proud'
                  ? nextPhotoUrl
                  : draftProudPhotoUrl.trim() || null,
            },
          });
          if (shouldCleanupStagedPrevious) {
            const previousR2Key = extractManagedR2PhotoKeyForUser(
              previousUrl,
              currentUserId
            );
            if (previousR2Key && previousR2Key !== uploaded.key) {
              try {
                await deleteR2Photos([previousR2Key]);
              } catch {
                // Limpieza best-effort de archivo temporal reemplazado en R2
              }
            }
            stagedUploadsRef.current.delete(previousUrl);
          }
        }

        markProfileDirty();
        if (slot === 'favorite') {
          setDraftFavoritePhotoUrl(nextPhotoUrl);
          onShowSnackbar(
            'Foto favorita subida. Pulsa "Guardar perfil" para confirmarla.'
          );
        } else {
          setDraftProudPhotoUrl(nextPhotoUrl);
          onShowSnackbar(
            'Foto de logro personal subida. Pulsa "Guardar perfil" para confirmarla.'
          );
        }
      } catch (err: unknown) {
        onShowSnackbar(
          `Error al subir la fotografía: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setUploadingUnlockableSlot(null);
        e.target.value = '';
      }
    },
    [
      currentUserId,
      currentProfile,
      draftMedia,
      draftFavoritePhotoUrl,
      draftProudPhotoUrl,
      markProfileDirty,
      onShowSnackbar,
    ]
  );

  // Descartar cambios no guardados: limpia únicamente subidas temporales sin borrar ningún archivo ya guardado
  const handleDiscardProfileChanges = useCallback(async () => {
    if (!currentProfile) return;

    if (currentUserId && stagedUploadsRef.current.size > 0) {
      const baseline = {
        mediaUrls: currentProfile.media_urls,
        favoritePhotoUrl: currentProfile.favorite_photo_url ?? null,
        proudPhotoUrl: currentProfile.proud_photo_url ?? null,
      };
      const stagedList = Array.from(stagedUploadsRef.current);

      const stagedR2Keys = computeStagedR2PhotoKeysToCleanupOnDiscard({
        userId: currentUserId,
        persistedBaseline: baseline,
        stagedUrlsDuringEdit: stagedList,
      });
      if (stagedR2Keys.length > 0) {
        try {
          await deleteR2Photos(stagedR2Keys);
        } catch {
          // Limpieza best-effort de fotografías temporales descartadas en R2
        }
      }

      const stagedStoragePaths = computeStagedPathsToCleanupOnDiscard({
        userId: currentUserId,
        persistedBaseline: baseline,
        stagedUrlsDuringEdit: stagedList,
        bucketName: MEDIA_BUCKET_NAME,
      });

      if (stagedStoragePaths.length > 0) {
        try {
          await supabase.storage
            .from(MEDIA_BUCKET_NAME)
            .remove(stagedStoragePaths);
        } catch {
          // Limpieza best-effort de archivos temporales descartados
        }
      }
    }

    stagedUploadsRef.current.clear();
    isProfileDirtyRef.current = false;
    setHasUnsavedProfileChanges(false);
    setShowCustomCityForm(false);

    setDraftName(currentProfile.full_name || '');
    setDraftBio(currentProfile.bio || '');
    setDraftCityId(currentProfile.city_id ?? null);
    const hydratedOwn =
      currentProfile.disciplines_profile &&
      currentProfile.disciplines_profile.length > 0
        ? normalizeDisciplineSelections(
            currentProfile.disciplines_profile,
            'profile'
          )
        : buildLegacyDisciplinesFromInstruments(
            currentProfile.instruments,
            currentProfile.level,
            currentProfile.genres
          );
    const hydratedSeeking = normalizeDisciplineSelections(
      currentProfile.seeking_disciplines ?? [],
      'seeking'
    );
    setDraftOwnDisciplines(hydratedOwn);
    setDraftSeekingDisciplines(hydratedSeeking);
    setDraftMedia(currentProfile.media_urls);
    setDraftFavoritePhotoUrl(currentProfile.favorite_photo_url || '');
    setDraftProudPhotoUrl(currentProfile.proud_photo_url || '');
    setDraftProudPhotoCaption(currentProfile.proud_photo_caption || '');
    setDraftCulturalCategory(
      currentProfile.favorite_cultural_work?.category || 'Canción'
    );
    setDraftCulturalTitle(currentProfile.favorite_cultural_work?.title || '');
    setDraftCulturalNote(currentProfile.favorite_cultural_work?.note || '');
    setDraftContactInstagram(currentProfile.external_contacts?.instagram || '');
    setDraftContactWhatsapp(currentProfile.external_contacts?.whatsapp || '');
    setDraftContactTelegram(currentProfile.external_contacts?.telegram || '');
    setDraftContactOtherLabel(
      currentProfile.external_contacts?.other_label || ''
    );
    setDraftContactOtherValue(
      currentProfile.external_contacts?.other_value || ''
    );

    if (currentProfile.cities_spain) {
      setCitySearchQuery(formatCityLabel(currentProfile.cities_spain));
    } else if (currentProfile.city_id) {
      const matchedCity = citiesCatalog.find(
        (c) => c.id === currentProfile.city_id
      );
      setCitySearchQuery(matchedCity ? formatCityLabel(matchedCity) : '');
    } else {
      setCitySearchQuery('');
    }

    onShowSnackbar(
      'Cambios descartados. Tus archivos guardados permanecen intactos.'
    );
  }, [currentProfile, currentUserId, citiesCatalog, onShowSnackbar]);

  const handleSaveProfile = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!currentUserId) return;

      if (!draftName.trim()) {
        onShowSnackbar('El nombre no puede estar vacío.', 'error');
        return;
      }

      const persistedBeforeSave = {
        mediaUrls: currentProfile?.media_urls ?? [],
        favoritePhotoUrl: currentProfile?.favorite_photo_url ?? null,
        proudPhotoUrl: currentProfile?.proud_photo_url ?? null,
      };

      setSavingProfile(true);
      try {
        const normalizedOwnDisciplines = normalizeDisciplineSelections(
          draftOwnDisciplines,
          'profile'
        );
        const normalizedSeekingDisciplines = normalizeDisciplineSelections(
          draftSeekingDisciplines,
          'seeking'
        );
        const derivedLegacyMusic = deriveLegacyMusicFieldsFromDisciplines(
          normalizedOwnDisciplines
        );
        const coherentGenres: GenreType[] = hasSelectedMusicDiscipline(
          normalizedOwnDisciplines
        )
          ? derivedLegacyMusic.genres
          : [];

        const normalizedFavoritePhoto = draftFavoritePhotoUrl.trim() || null;
        const normalizedProudPhoto = draftProudPhotoUrl.trim() || null;
        if (
          (normalizedFavoritePhoto && !isSafeHttpUrl(normalizedFavoritePhoto)) ||
          (normalizedProudPhoto && !isSafeHttpUrl(normalizedProudPhoto))
        ) {
          onShowSnackbar(
            'Las URLs de tus fotos desbloqueables deben empezar por http:// o https://.',
            'error'
          );
          return;
        }
        const normalizedProudCaption = draftProudPhotoCaption.trim() || null;
        const normalizedCulturalWork: CulturalWorkInfo | null =
          draftCulturalTitle.trim()
            ? {
                category: draftCulturalCategory,
                title: draftCulturalTitle.trim(),
                ...(draftCulturalNote.trim()
                  ? { note: draftCulturalNote.trim() }
                  : {}),
              }
            : null;
        const normalizedExternalContacts: ExternalContactLinks | null =
          normalizeExternalContacts({
            instagram: draftContactInstagram,
            whatsapp: draftContactWhatsapp,
            telegram: draftContactTelegram,
            other_label: draftContactOtherLabel,
            other_value: draftContactOtherValue,
          });

        const fullPayload: ProfileUpsertPayload = {
          id: currentUserId,
          full_name: draftName.trim(),
          bio: draftBio.trim(),
          level: derivedLegacyMusic.level,
          city_id: draftCityId,
          instruments: derivedLegacyMusic.instruments,
          genres: coherentGenres,
          media_urls: draftMedia,
          favorite_photo_url: normalizedFavoritePhoto,
          proud_photo_url: normalizedProudPhoto,
          proud_photo_caption: normalizedProudCaption,
          favorite_cultural_work: normalizedCulturalWork,
          external_contacts: normalizedExternalContacts,
          disciplines_profile: normalizedOwnDisciplines,
          seeking_disciplines: normalizedSeekingDisciplines,
          updated_at: new Date().toISOString(),
        };

        const { error } = await supabase.rpc('upsert_own_profile', {
          p_full_name: fullPayload.full_name,
          p_bio: fullPayload.bio,
          p_level: fullPayload.level,
          p_city_id: fullPayload.city_id,
          p_instruments: fullPayload.instruments,
          p_genres: fullPayload.genres,
          p_media_urls: fullPayload.media_urls,
          p_favorite_photo_url: fullPayload.favorite_photo_url,
          p_proud_photo_url: fullPayload.proud_photo_url,
          p_proud_photo_caption: fullPayload.proud_photo_caption,
          p_favorite_cultural_work: fullPayload.favorite_cultural_work,
          p_external_contacts: fullPayload.external_contacts,
          p_disciplines_profile: fullPayload.disciplines_profile,
          p_seeking_disciplines: fullPayload.seeking_disciplines,
        });

        if (error) {
          onShowSnackbar(
            `Error al guardar el perfil: ${error.message}`,
            'error'
          );
          return;
        }

        // Solo TRAS confirmar la persistencia en PostgreSQL limpiamos en Cloudflare R2
        // (y en Storage si hubiese audio/vídeo obsoleto) los archivos que ya no estén referenciados.
        const persistedAfterSave = {
          mediaUrls: draftMedia,
          favoritePhotoUrl: normalizedFavoritePhoto,
          proudPhotoUrl: normalizedProudPhoto,
        };
        const stagedList = Array.from(stagedUploadsRef.current);

        const r2KeysToDelete = computeR2PhotoKeysToDeleteAfterSave({
          userId: currentUserId,
          persistedBeforeSave,
          persistedAfterSave,
          stagedUrlsDuringEdit: stagedList,
        });

        if (r2KeysToDelete.length > 0) {
          try {
            await deleteR2Photos(r2KeysToDelete);
          } catch (cleanupErr: unknown) {
            console.warn(
              'No se pudieron limpiar fotografías obsoletas en Cloudflare R2 tras guardar:',
              getErrorMessage(cleanupErr)
            );
          }
        }

        const pathsToDelete = computeStoragePathsToDeleteAfterSave({
          userId: currentUserId,
          persistedBeforeSave,
          persistedAfterSave,
          stagedUrlsDuringEdit: stagedList,
          bucketName: MEDIA_BUCKET_NAME,
        });

        if (pathsToDelete.length > 0) {
          try {
            const { error: cleanupError } = await supabase.storage
              .from(MEDIA_BUCKET_NAME)
              .remove(pathsToDelete);
            if (cleanupError) {
              console.warn(
                'No se pudieron limpiar archivos obsoletos en Storage tras guardar:',
                cleanupError.message
              );
            }
          } catch {
            // Limpieza diferida best-effort sin afectar al perfil ya guardado
          }
        }

        stagedUploadsRef.current.clear();
        setDraftOwnDisciplines(normalizedOwnDisciplines);
        setDraftSeekingDisciplines(normalizedSeekingDisciplines);
        const refreshed = await onRefreshProfile(currentUserId);
        if (refreshed) {
          isProfileDirtyRef.current = false;
          setHasUnsavedProfileChanges(false);
        }
        onShowSnackbar(
          'Perfil, disciplinas y recompensas guardados correctamente.'
        );
      } catch (err: unknown) {
        onShowSnackbar(
          `Error de red al guardar el perfil: ${getErrorMessage(err)}`,
          'error'
        );
      } finally {
        setSavingProfile(false);
      }
    },
    [
      currentUserId,
      currentProfile,
      draftName,
      draftBio,
      draftCityId,
      draftOwnDisciplines,
      draftSeekingDisciplines,
      draftMedia,
      draftFavoritePhotoUrl,
      draftProudPhotoUrl,
      draftProudPhotoCaption,
      draftCulturalCategory,
      draftCulturalTitle,
      draftCulturalNote,
      draftContactInstagram,
      draftContactWhatsapp,
      draftContactTelegram,
      draftContactOtherLabel,
      draftContactOtherValue,
      onRefreshProfile,
      onShowSnackbar,
    ]
  );

  // Búsqueda escalable de municipios españoles en servidor (RPC `search_cities_spain`)
  useEffect(() => {
    if (!showCityDropdown) return;
    const trimmed = citySearchQuery.trim();
    if (trimmed.length < 2) {
      setRemoteCities([]);
      setSearchingCities(false);
      return;
    }

    let isActive = true;
    const timer = window.setTimeout(async () => {
      setSearchingCities(true);
      try {
        const results = await searchSpainCities(trimmed, 40);
        if (!isActive) return;
        setRemoteCities(results);
        if (results.length > 0) {
          onUpdateCitiesCatalog((prev) => {
            const byId = new Map(prev.map((c) => [c.id, c]));
            let changed = false;
            results.forEach((city) => {
              if (!byId.has(city.id)) {
                byId.set(city.id, city);
                changed = true;
              }
            });
            return changed ? Array.from(byId.values()) : prev;
          });
        }
      } catch {
        // Si la búsqueda remota falla temporalmente, el filtrado local sigue funcionando
      } finally {
        if (isActive) {
          setSearchingCities(false);
        }
      }
    }, 220);

    return () => {
      isActive = false;
      window.clearTimeout(timer);
    };
  }, [showCityDropdown, citySearchQuery, onUpdateCitiesCatalog]);

  // Alta validada de cualquier municipio español adicional en `cities_spain`
  const handleRegisterCustomMunicipality = useCallback(async () => {
    const cleanName = customCityName.trim();
    if (cleanName.length < 2) {
      onShowSnackbar(
        'Escribe el nombre del municipio español (mínimo 2 caracteres).',
        'error'
      );
      return;
    }

    setRegisteringCustomCity(true);
    try {
      const createdCity = await registerSpainMunicipality({
        name: cleanName,
        province: customCityProvince,
      });

      onUpdateCitiesCatalog((prev) =>
        prev.some((c) => c.id === createdCity.id)
          ? prev
          : [...prev, createdCity].sort((a, b) => a.name.localeCompare(b.name))
      );
      markProfileDirty();
      setDraftCityId(createdCity.id);
      setCitySearchQuery(formatCityLabel(createdCity));
      setShowCustomCityForm(false);
      setShowCityDropdown(false);
      setCustomCityName('');
      onShowSnackbar(
        `Municipio ${formatCityLabel(createdCity)} seleccionado. Pulsa "Guardar perfil" para confirmarlo.`
      );
    } catch (err: unknown) {
      onShowSnackbar(
        `No se pudo añadir el municipio: ${getErrorMessage(err)}`,
        'error'
      );
    } finally {
      setRegisteringCustomCity(false);
    }
  }, [
    customCityName,
    customCityProvince,
    markProfileDirty,
    onShowSnackbar,
    onUpdateCitiesCatalog,
  ]);

  // Filtrado del Autocomplete predictivo de Ciudad sobre `cities_spain` (insensible a tildes)
  const filteredCities = useMemo<CitySpain[]>(() => {
    const mergedMap = new Map<number, CitySpain>();
    citiesCatalog.forEach((c) => mergedMap.set(c.id, c));
    remoteCities.forEach((c) => mergedMap.set(c.id, c));
    const merged = Array.from(mergedMap.values());

    const q = normalizeSpanishSearchText(citySearchQuery);
    if (!q) return merged.slice(0, 60);

    return merged
      .filter(
        (c) =>
          normalizeSpanishSearchText(c.name).includes(q) ||
          normalizeSpanishSearchText(c.province).includes(q) ||
          normalizeSpanishSearchText(formatCityLabel(c)).includes(q)
      )
      .sort((a, b) => {
        const aName = normalizeSpanishSearchText(a.name);
        const bName = normalizeSpanishSearchText(b.name);
        const aPrefix = aName.startsWith(q) ? 0 : 1;
        const bPrefix = bName.startsWith(q) ? 0 : 1;
        if (aPrefix !== bPrefix) return aPrefix - bPrefix;
        return a.name.localeCompare(b.name, 'es');
      })
      .slice(0, 60);
  }, [citiesCatalog, remoteCities, citySearchQuery]);

  // Datos actuales para el modal "Ver vista previa del perfil"
  const previewProfileItem = useMemo<DiscoveryFeedItem>(() => {
    const cityObj = citiesCatalog.find((c) => c.id === draftCityId);
    return {
      id: currentUserId || 'preview',
      full_name: draftName.trim() || 'Sin nombre',
      bio: draftBio.trim(),
      level: derivedDraftLegacyMusic.level,
      city_id: draftCityId,
      city_name: cityObj ? cityObj.name : 'España',
      province: cityObj ? cityObj.province : null,
      instruments: derivedDraftLegacyMusic.instruments,
      genres: effectiveDraftGenres,
      media_urls: draftMedia,
      disciplines_profile: draftOwnDisciplines,
      seeking_disciplines: draftSeekingDisciplines,
      distance_km: cityObj ? 0.0 : null,
    };
  }, [
    currentUserId,
    draftName,
    draftBio,
    derivedDraftLegacyMusic,
    draftCityId,
    citiesCatalog,
    effectiveDraftGenres,
    draftMedia,
    draftOwnDisciplines,
    draftSeekingDisciplines,
  ]);

  return {
    draftName,
    setDraftName,
    draftBio,
    setDraftBio,
    draftCityId,
    setDraftCityId,
    citySearchQuery,
    setCitySearchQuery,
    showCityDropdown,
    setShowCityDropdown,
    searchingCities,
    showCustomCityForm,
    setShowCustomCityForm,
    customCityName,
    setCustomCityName,
    customCityProvince,
    setCustomCityProvince,
    registeringCustomCity,
    hasUnsavedProfileChanges,
    draftOwnDisciplines,
    draftSeekingDisciplines,
    draftMedia,
    draftFavoritePhotoUrl,
    setDraftFavoritePhotoUrl,
    draftProudPhotoUrl,
    setDraftProudPhotoUrl,
    draftProudPhotoCaption,
    setDraftProudPhotoCaption,
    draftCulturalCategory,
    setDraftCulturalCategory,
    draftCulturalTitle,
    setDraftCulturalTitle,
    draftCulturalNote,
    setDraftCulturalNote,
    draftContactInstagram,
    setDraftContactInstagram,
    draftContactWhatsapp,
    setDraftContactWhatsapp,
    draftContactTelegram,
    setDraftContactTelegram,
    draftContactOtherLabel,
    setDraftContactOtherLabel,
    draftContactOtherValue,
    setDraftContactOtherValue,
    uploadingUnlockableSlot,
    savingProfile,
    uploadingMedia,
    fileInputRef,
    favoritePhotoInputRef,
    proudPhotoInputRef,
    cityDropdownContainerRef,
    derivedDraftLegacyMusic,
    hasDraftMusicDiscipline,
    effectiveDraftGenres,
    filteredCities,
    previewProfileItem,
    markProfileDirty,
    resetEditorSessionState,
    handleChangeDraftOwnDisciplines,
    handleChangeDraftSeekingDisciplines,
    handleFileUpload,
    handleRemoveMediaItem,
    handleClearUnlockablePhoto,
    handleUploadUnlockablePhoto,
    handleDiscardProfileChanges,
    handleSaveProfile,
    handleRegisterCustomMunicipality,
  };
}

export type ProfileEditorController = ReturnType<typeof useProfileEditor>;
