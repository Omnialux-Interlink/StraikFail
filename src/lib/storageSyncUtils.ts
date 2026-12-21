import { MediaItem } from '../types/models';
import { extractManagedR2PhotoKeyForUser } from './photoStorageClient';
import { extractStorageRelativePath } from './profileUtils';

export interface ProfileMediaSnapshot {
  mediaUrls: readonly MediaItem[];
  favoritePhotoUrl?: string | null;
  proudPhotoUrl?: string | null;
}

/**
 * Devuelve el conjunto de URLs actualmente referenciadas en el perfil
 * (galería principal + foto favorita + foto de logro).
 */
export function collectReferencedMediaUrls(
  snapshot: ProfileMediaSnapshot
): Set<string> {
  const urls = new Set<string>();
  for (const item of snapshot.mediaUrls) {
    if (item?.url && typeof item.url === 'string') {
      urls.add(item.url);
    }
  }
  if (snapshot.favoritePhotoUrl) {
    urls.add(snapshot.favoritePhotoUrl);
  }
  if (snapshot.proudPhotoUrl) {
    urls.add(snapshot.proudPhotoUrl);
  }
  return urls;
}

/**
 * Calcula qué claves de Cloudflare R2 (`users/<uid>/<slot>/...`) deben borrarse
 * TRAS guardar con éxito el perfil en PostgreSQL.
 * Nunca borra una clave que siga referenciada por otro campo del perfil guardado.
 */
export function computeR2PhotoKeysToDeleteAfterSave(params: {
  userId: string;
  persistedBeforeSave: ProfileMediaSnapshot;
  persistedAfterSave: ProfileMediaSnapshot;
  stagedUrlsDuringEdit?: readonly string[];
}): string[] {
  const activeAfterSave = collectReferencedMediaUrls(params.persistedAfterSave);
  const candidates = new Set<string>(
    collectReferencedMediaUrls(params.persistedBeforeSave)
  );

  for (const staged of params.stagedUrlsDuringEdit ?? []) {
    if (staged) candidates.add(staged);
  }

  const keysToDelete = new Set<string>();
  for (const url of candidates) {
    if (activeAfterSave.has(url)) continue;
    const r2Key = extractManagedR2PhotoKeyForUser(url, params.userId);
    if (r2Key) {
      keysToDelete.add(r2Key);
    }
  }

  return Array.from(keysToDelete);
}

/**
 * Calcula qué claves temporales de Cloudflare R2 subidas durante la edición deben limpiarse
 * si el usuario descarta cambios sin guardar, preservando intactas las persistidas en BD.
 */
export function computeStagedR2PhotoKeysToCleanupOnDiscard(params: {
  userId: string;
  persistedBaseline: ProfileMediaSnapshot;
  stagedUrlsDuringEdit: readonly string[];
}): string[] {
  const persistedUrls = collectReferencedMediaUrls(params.persistedBaseline);
  const keysToDelete = new Set<string>();

  for (const url of params.stagedUrlsDuringEdit) {
    if (!url || persistedUrls.has(url)) continue;
    const r2Key = extractManagedR2PhotoKeyForUser(url, params.userId);
    if (r2Key) {
      keysToDelete.add(r2Key);
    }
  }

  return Array.from(keysToDelete);
}

/**
 * Calcula qué rutas relativas de Storage (audio/vídeo no-foto) deben borrarse TRAS guardar
 * con éxito el perfil en PostgreSQL.
 */
export function computeStoragePathsToDeleteAfterSave(params: {
  userId: string;
  persistedBeforeSave: ProfileMediaSnapshot;
  persistedAfterSave: ProfileMediaSnapshot;
  stagedUrlsDuringEdit?: readonly string[];
  bucketName?: string;
}): string[] {
  const bucket = params.bucketName ?? 'profile-media';
  const activeAfterSave = collectReferencedMediaUrls(params.persistedAfterSave);
  const candidates = new Set<string>(
    collectReferencedMediaUrls(params.persistedBeforeSave)
  );

  for (const staged of params.stagedUrlsDuringEdit ?? []) {
    if (staged) candidates.add(staged);
  }

  const pathsToDelete = new Set<string>();
  for (const url of candidates) {
    if (activeAfterSave.has(url)) continue;
    const relativePath = extractStorageRelativePath(url, params.userId, bucket);
    if (relativePath) {
      pathsToDelete.add(relativePath);
    }
  }

  return Array.from(pathsToDelete);
}

/**
 * Calcula qué rutas temporales (audio/vídeo no-foto) subidas durante la edición deben limpiarse
 * si el usuario descarta los cambios sin guardar.
 */
export function computeStagedPathsToCleanupOnDiscard(params: {
  userId: string;
  persistedBaseline: ProfileMediaSnapshot;
  stagedUrlsDuringEdit: readonly string[];
  bucketName?: string;
}): string[] {
  const bucket = params.bucketName ?? 'profile-media';
  const persistedUrls = collectReferencedMediaUrls(params.persistedBaseline);
  const pathsToDelete = new Set<string>();

  for (const url of params.stagedUrlsDuringEdit) {
    if (!url || persistedUrls.has(url)) continue;
    const relativePath = extractStorageRelativePath(url, params.userId, bucket);
    if (relativePath) {
      pathsToDelete.add(relativePath);
    }
  }

  return Array.from(pathsToDelete);
}

/**
 * Determina si una URL retirada en el editor corresponde únicamente a una subida
 * temporal no guardada todavía en BD (y por tanto puede limpiarse inmediatamente)
 * o si forma parte del perfil persistido (en cuyo caso debe conservarse hasta confirmar "Guardar Perfil").
 */
export function canImmediatelyDeleteRemovedUrl(params: {
  url: string;
  persistedBaseline: ProfileMediaSnapshot;
  stagedUrlsDuringEdit: readonly string[];
  nextDraftSnapshot: ProfileMediaSnapshot;
}): boolean {
  const persistedUrls = collectReferencedMediaUrls(params.persistedBaseline);
  if (persistedUrls.has(params.url)) {
    return false;
  }

  const stillReferencedInDraft = collectReferencedMediaUrls(
    params.nextDraftSnapshot
  ).has(params.url);
  if (stillReferencedInDraft) {
    return false;
  }

  return params.stagedUrlsDuringEdit.includes(params.url);
}
