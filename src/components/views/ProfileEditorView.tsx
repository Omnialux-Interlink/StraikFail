import React from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Eye,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { CategorySelector } from '../CategorySelector';
import { formatCityLabel } from '../../lib/profileUtils';
import { SPAIN_PROVINCES } from '../../lib/spainMunicipalities';
import { ProfileEditorController } from '../../hooks/useProfileEditor';
import {
  BlockedUserSummary,
  CULTURAL_WORK_CATEGORIES,
  UserProfile,
} from '../../types/models';
import { GothicFrame } from '../GothicFrame';
import {
  GothicButton,
  GothicDivider,
  GothicIconButton,
  GothicPanel,
} from '../GothicPrimitives';
import { SecurePhotoImage } from '../SecurePhotoImage';

export interface ProfileEditorViewProps {
  editor: ProfileEditorController;
  currentProfile: UserProfile | null;
  blockedUsers?: BlockedUserSummary[];
  loadingBlockedUsers?: boolean;
  hasMoreBlockedUsers?: boolean;
  loadingMoreBlockedUsers?: boolean;
  unblockingUserId?: string | null;
  onLoadMoreBlockedUsers?: () => Promise<void> | void;
  onUnblockUser?: (blockedId: string) => Promise<void> | void;
  onOpenPreview: () => void;
  onSignOut: () => void;
  onOpenDeleteAccountModal: () => void;
}

export const ProfileEditorView: React.FC<ProfileEditorViewProps> = ({
  editor,
  currentProfile,
  blockedUsers = [],
  loadingBlockedUsers = false,
  hasMoreBlockedUsers = false,
  loadingMoreBlockedUsers = false,
  unblockingUserId = null,
  onLoadMoreBlockedUsers,
  onUnblockUser,
  onOpenPreview,
  onSignOut,
  onOpenDeleteAccountModal,
}) => {
  const {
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
    filteredCities,
    markProfileDirty,
    handleChangeDraftOwnDisciplines,
    handleChangeDraftSeekingDisciplines,
    handleFileUpload,
    handleRemoveMediaItem,
    handleClearUnlockablePhoto,
    handleUploadUnlockablePhoto,
    handleDiscardProfileChanges,
    handleSaveProfile,
    handleRegisterCustomMunicipality,
  } = editor;

  return (
    <div className="flex-1 max-w-3xl w-full mx-auto p-6 space-y-8">
      {/* Cabecera destacada: Ver vista previa del perfil */}
      <GothicPanel contentClassName="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-white tracking-wide">
            Editar Perfil
          </h1>
          <p className="text-xs text-[#8B8B99] mt-1">
            Configura tu municipio, tu &ldquo;Mi perfil&rdquo; y tu &ldquo;Qué busco&rdquo; en Música, Deportes y Cultura y expresión para activar el descubrimiento bidireccional.
          </p>
        </div>
        <GothicButton
          type="button"
          variant="surface-cyan"
          size="md"
          onClick={onOpenPreview}
          className="shrink-0"
        >
          <Eye className="w-4 h-4" />
          <span>Ver vista previa del perfil</span>
        </GothicButton>
      </GothicPanel>

      <GothicPanel
        as="form"
        onSubmit={handleSaveProfile}
        contentClassName="p-6 md:p-8 space-y-8"
      >
        {/* Gestor de archivos multimedia (Fotos en Cloudflare R2 privado; vídeo/audio en bucket profile-media, máx 15 MB) */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Archivos Multimedia (Fotos, Vídeos y Audios)
              </h2>
              <p className="text-xs text-[#8B8B99]">
                Máximo 15 MB por archivo · Imágenes, vídeos o audios
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*"
              onChange={handleFileUpload}
              className="hidden"
            />
            <GothicButton
              type="button"
              variant="surface-cyan"
              size="sm"
              disabled={uploadingMedia}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-4 h-4" />
              <span>{uploadingMedia ? 'Subiendo...' : 'Subir archivos'}</span>
            </GothicButton>
          </div>

          {draftMedia.length === 0 ? (
            <GothicPanel
              fill="var(--bg-primary)"
              cornerRadius={12}
              contentClassName="p-6 text-center text-xs text-[#8B8B99]"
            >
              No has subido archivos multimedia todavía.
            </GothicPanel>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {draftMedia.map((item, idx) => (
                <GothicPanel
                  key={`${item.url}-${idx}`}
                  fill="var(--bg-primary)"
                  cornerRadius={10}
                  contentClassName="p-5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white truncate">
                      {item.name || item.title || `Archivo ${idx + 1}`}
                    </p>
                    <p className="font-mono text-[11px] text-[#00E5FF]">
                      {item.type.toUpperCase()}
                    </p>
                  </div>
                  <GothicIconButton
                    tone="pink"
                    size="sm"
                    onClick={() => handleRemoveMediaItem(item)}
                    aria-label="Eliminar archivo multimedia"
                  >
                    <Trash2 className="w-4 h-4" />
                  </GothicIconButton>
                </GothicPanel>
              ))}
            </div>
          )}
        </div>

        <GothicDivider />

        {/* Nombre y Biografía */}
        <div className="grid grid-cols-1 gap-5">
          <div>
            <label className="block text-xs font-medium text-[#8B8B99] mb-1.5">
              Nombre
            </label>
            <GothicFrame
              variant="escociaPanel"
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              cornerRadius={8}
              className="gothic-field w-full"
              contentClassName="px-5 py-3"
            >
              <input
                type="text"
                required
                value={draftName}
                onChange={(e) => {
                  markProfileDirty();
                  setDraftName(e.target.value);
                }}
                placeholder="Tu nombre o alias"
                className="w-full bg-transparent border-0 focus:outline-none text-sm text-white placeholder-[#8B8B99]"
              />
            </GothicFrame>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8B8B99] mb-1.5">
              Biografía
            </label>
            <GothicFrame
              variant="escociaPanel"
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              cornerRadius={10}
              className="gothic-field w-full"
              contentClassName="p-5"
            >
              <textarea
                rows={3}
                value={draftBio}
                onChange={(e) => {
                  markProfileDirty();
                  setDraftBio(e.target.value);
                }}
                placeholder="Cuéntanos tus intereses, disciplinas, proyectos o qué tipo de planes buscas..."
                className="w-full bg-transparent border-0 focus:outline-none text-sm text-white placeholder-[#8B8B99] resize-y"
              />
            </GothicFrame>
          </div>
        </div>

        {/* Buscador predictivo manual de Ciudad (Autocomplete escalable sobre cities_spain sin GPS) */}
        <div ref={cityDropdownContainerRef} className="space-y-2.5 relative">
          <div className="flex items-center justify-between gap-2">
            <label className="block text-xs font-medium text-[#8B8B99]">
              Ciudad (Municipio de España)
            </label>
            <button
              type="button"
              onClick={() => {
                setShowCustomCityForm((prev) => !prev);
                if (!customCityName && citySearchQuery.trim()) {
                  setCustomCityName(
                    citySearchQuery.split('(')[0]?.trim() || ''
                  );
                }
              }}
              className="text-[11px] font-semibold text-[#00E5FF] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>¿No aparece tu municipio?</span>
            </button>
          </div>

          <GothicFrame
            variant="escociaPanel"
            fill="var(--bg-primary)"
            stroke="var(--border-subtle)"
            cornerRadius={8}
            className="gothic-field w-full"
            contentClassName="px-5 py-3 flex items-center gap-2"
          >
            <input
              type="text"
              value={citySearchQuery}
              onFocus={() => setShowCityDropdown(true)}
              onChange={(e) => {
                const nextValue = e.target.value;
                markProfileDirty();
                setCitySearchQuery(nextValue);
                if (!nextValue.trim()) {
                  setDraftCityId(null);
                }
                setShowCityDropdown(true);
              }}
              placeholder="Escribe para buscar cualquier municipio o provincia (ej. Zaragoza, Vigo, Alcoy...)"
              className="w-full bg-transparent border-0 focus:outline-none text-sm text-white placeholder-[#8B8B99]"
            />
            {searchingCities ? (
              <Loader2 className="w-4 h-4 text-[#00E5FF] animate-spin shrink-0 pointer-events-none" />
            ) : (
              <Search className="w-4 h-4 text-[#00E5FF] shrink-0 pointer-events-none" />
            )}
          </GothicFrame>

          {showCityDropdown && (
            <GothicPanel
              fill="var(--bg-primary)"
              stroke="var(--accent-cyan)"
              cornerRadius={10}
              className="relative z-30 shadow-2xl"
              contentClassName="px-4 py-3.5 max-h-60 overflow-y-auto divide-y divide-[#2A2A35]"
            >
              {filteredCities.length === 0 ? (
                <div className="px-4 py-3 text-xs text-[#8B8B99] space-y-2">
                  <p>
                    No se encontraron municipios con &ldquo;
                    {citySearchQuery.trim()}&rdquo;.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomCityName(citySearchQuery.trim());
                      setShowCustomCityForm(true);
                      setShowCityDropdown(false);
                    }}
                    className="inline-flex items-center gap-1.5 text-[#00E5FF] font-semibold hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      Añadir &ldquo;{citySearchQuery.trim()}&rdquo; como
                      municipio de España
                    </span>
                  </button>
                </div>
              ) : (
                <>
                  {filteredCities.map((c) => {
                    const isSelected = c.id === draftCityId;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          markProfileDirty();
                          setDraftCityId(c.id);
                          setCitySearchQuery(formatCityLabel(c));
                          setShowCityDropdown(false);
                          setShowCustomCityForm(false);
                        }}
                        className={`w-full text-left px-4 py-2.5 text-xs flex items-center justify-between cursor-pointer gothic-transition ${
                          isSelected
                            ? 'bg-[#00E5FF] text-[#0F0F13] font-bold'
                            : 'text-white hover:bg-[#20202C]'
                        }`}
                      >
                        <span>{formatCityLabel(c)}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setCustomCityName(
                        citySearchQuery.split('(')[0]?.trim() || ''
                      );
                      setShowCustomCityForm(true);
                      setShowCityDropdown(false);
                    }}
                    className="w-full text-left px-4 py-2.5 text-xs text-[#00E5FF] hover:bg-[#20202C] flex items-center gap-1.5 font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Añadir otro municipio de España</span>
                  </button>
                </>
              )}
            </GothicPanel>
          )}

          {showCustomCityForm && (
            <GothicPanel
              fill="var(--bg-primary)"
              stroke="var(--accent-cyan)"
              cornerRadius={12}
              contentClassName="p-5 space-y-3"
            >
              <p className="text-xs font-semibold text-white">
                Registrar otro municipio de España
              </p>
              <p className="text-[11px] text-[#8B8B99]">
                Añade tu localidad indicando su provincia para poder buscar y calcular distancias aproximadas.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <GothicFrame
                  variant="escociaPanel"
                  fill="var(--bg-field)"
                  stroke="var(--border-subtle)"
                  cornerRadius={8}
                  className="gothic-field w-full"
                  contentClassName="px-4 py-2.5"
                >
                  <input
                    type="text"
                    maxLength={100}
                    value={customCityName}
                    onChange={(e) => setCustomCityName(e.target.value)}
                    placeholder="Nombre del municipio (ej. Alcañiz, Astorga...)"
                    className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
                  />
                </GothicFrame>
                <GothicFrame
                  variant="escociaPanel"
                  fill="var(--bg-field)"
                  stroke="var(--border-subtle)"
                  cornerRadius={8}
                  className="gothic-field w-full"
                  contentClassName="px-4 py-2.5"
                >
                  <select
                    value={customCityProvince}
                    onChange={(e) => setCustomCityProvince(e.target.value)}
                    className="w-full bg-transparent border-0 focus:outline-none text-xs text-white"
                    aria-label="Provincia española"
                  >
                    {SPAIN_PROVINCES.map((prov) => (
                      <option
                        key={prov.name}
                        value={prov.name}
                        className="bg-[#0F0F13] text-white"
                      >
                        {prov.name}
                      </option>
                    ))}
                  </select>
                </GothicFrame>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <GothicButton
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={registeringCustomCity}
                  onClick={() => setShowCustomCityForm(false)}
                >
                  Cancelar
                </GothicButton>
                <GothicButton
                  type="button"
                  variant="primary"
                  size="xs"
                  disabled={registeringCustomCity}
                  onClick={handleRegisterCustomMunicipality}
                >
                  {registeringCustomCity
                    ? 'Añadiendo...'
                    : 'Añadir y seleccionar'}
                </GothicButton>
              </div>
            </GothicPanel>
          )}
        </div>

        <GothicDivider />

        {/* Edición unificada de disciplinas ("Mi perfil" y "Qué busco"), estilos musicales, instrumentos y niveles */}
        <div className="space-y-4">
          <CategorySelector
            ownDisciplines={draftOwnDisciplines}
            seekingDisciplines={draftSeekingDisciplines}
            onChangeOwnDisciplines={handleChangeDraftOwnDisciplines}
            onChangeSeekingDisciplines={handleChangeDraftSeekingDisciplines}
            heading="Disciplinas, nivel y qué buscas"
            description='Configura tus disciplinas en "Mi perfil" (Música, Deportes y Cultura y expresión) y tus preferencias en "Qué busco" para activar la compatibilidad mutua.'
          />
        </div>

        <GothicDivider />

        {/* Sección permanente: Recompensas desbloqueables en tus Straiks (Etapas 1, 2 y 3) */}
        <GothicPanel
          fill="var(--bg-primary)"
          stroke="var(--border-subtle)"
          contentClassName="p-6 space-y-6"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#00E5FF] shrink-0" />
              <h2 className="font-display text-lg font-bold text-white">
                Recompensas permanentes para tus Straiks
              </h2>
            </div>
            <p className="text-xs text-[#8B8B99] leading-relaxed">
              Se guardan una sola vez en tu perfil y se desbloquean progresivamente tras las Etapas 1, 2 y 3 con cada nuevo Straik (no aparecen en tu tarjeta pública de Explorar).
            </p>
          </div>

          {/* 1) Foto favorita (desbloqueada tras Etapa 1) */}
          <GothicPanel
            fill="var(--bg-surface)"
            cornerRadius={10}
            contentClassName="p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-[#00E5FF] shrink-0" />
                <div>
                  <p className="text-xs font-bold text-white">
                    1. Foto favorita
                  </p>
                  <p className="text-[11px] text-[#8B8B99]">
                    Se desbloquea tras completar el minijuego de la Etapa 1
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={favoritePhotoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleUploadUnlockablePhoto('favorite', e)}
                  className="hidden"
                />
                <GothicButton
                  type="button"
                  variant="surface-cyan"
                  size="xs"
                  disabled={uploadingUnlockableSlot !== null}
                  onClick={() => favoritePhotoInputRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {uploadingUnlockableSlot === 'favorite'
                      ? 'Subiendo...'
                      : 'Subir foto'}
                  </span>
                </GothicButton>
                {draftFavoritePhotoUrl && (
                  <GothicButton
                    type="button"
                    variant="tertiary"
                    size="xs"
                    onClick={() => handleClearUnlockablePhoto('favorite')}
                    className="text-[#FF007F] hover:text-[#FF007F]"
                  >
                    Quitar
                  </GothicButton>
                )}
              </div>
            </div>

            {draftFavoritePhotoUrl && (
              <GothicFrame
                variant="escociaPanel"
                fill="var(--bg-media)"
                stroke="var(--border-subtle)"
                cornerRadius={12}
                clipContent
                className="w-full h-44"
                contentClassName="w-full h-full"
              >
                <SecurePhotoImage
                  src={draftFavoritePhotoUrl}
                  alt="Vista previa de tu foto favorita"
                  className="w-full h-full object-cover"
                />
              </GothicFrame>
            )}

            {draftMedia.some((m) => m.type === 'image') && (
              <div className="space-y-1.5">
                <p className="text-[11px] text-[#8B8B99]">
                  O elige una foto ya subida en tu galería:
                </p>
                <div className="flex flex-wrap gap-2">
                  {draftMedia
                    .filter((m) => m.type === 'image')
                    .map((img, idx) => {
                      const selected = draftFavoritePhotoUrl === img.url;
                      return (
                        <GothicFrame
                          key={`fav-pick-${img.url}-${idx}`}
                          as="button"
                          type="button"
                          variant="adQuadratum"
                          fill="var(--bg-primary)"
                          stroke={
                            selected
                              ? 'var(--accent-cyan)'
                              : 'var(--border-subtle)'
                          }
                          strokeWidth={selected ? 2 : 1.25}
                          glow={selected ? 'cyan-soft' : 'none'}
                          clipContent
                          onClick={() => {
                            markProfileDirty();
                            setDraftFavoritePhotoUrl(img.url);
                          }}
                          className={`w-12 h-12 cursor-pointer gothic-transition ${
                            selected
                              ? 'opacity-100'
                              : 'opacity-75 hover:opacity-100'
                          }`}
                          contentClassName="w-full h-full"
                          title={img.name || `Imagen ${idx + 1}`}
                        >
                          <img
                            src={img.url}
                            alt={img.name || `Imagen ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </GothicFrame>
                      );
                    })}
                </div>
              </div>
            )}

            <GothicFrame
              variant="escociaPanel"
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              cornerRadius={8}
              className="gothic-field w-full"
              contentClassName="px-4 py-2.5"
            >
              <input
                type="url"
                value={draftFavoritePhotoUrl}
                onChange={(e) => {
                  markProfileDirty();
                  setDraftFavoritePhotoUrl(e.target.value);
                }}
                placeholder="O pega aquí la URL directa de tu foto favorita"
                className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
              />
            </GothicFrame>
          </GothicPanel>

          {/* 2) Foto de orgullo / logro personal (desbloqueada tras Etapa 2) */}
          <GothicPanel
            fill="var(--bg-surface)"
            cornerRadius={10}
            contentClassName="p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#FF007F] shrink-0" />
                <div>
                  <p className="text-xs font-bold text-white">
                    2. Foto de orgullo o logro personal
                  </p>
                  <p className="text-[11px] text-[#8B8B99]">
                    Actuación, viaje, deporte o experiencia relevante · Se desbloquea tras la Etapa 2
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={proudPhotoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleUploadUnlockablePhoto('proud', e)}
                  className="hidden"
                />
                <GothicButton
                  type="button"
                  variant="surface-pink"
                  size="xs"
                  disabled={uploadingUnlockableSlot !== null}
                  onClick={() => proudPhotoInputRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {uploadingUnlockableSlot === 'proud'
                      ? 'Subiendo...'
                      : 'Subir foto'}
                  </span>
                </GothicButton>
                {draftProudPhotoUrl && (
                  <GothicButton
                    type="button"
                    variant="tertiary"
                    size="xs"
                    onClick={() => handleClearUnlockablePhoto('proud')}
                    className="text-[#FF007F] hover:text-[#FF007F]"
                  >
                    Quitar
                  </GothicButton>
                )}
              </div>
            </div>

            {draftProudPhotoUrl && (
              <GothicFrame
                variant="escociaPanel"
                fill="var(--bg-media)"
                stroke="var(--border-subtle)"
                cornerRadius={12}
                clipContent
                className="w-full h-44"
                contentClassName="w-full h-full"
              >
                <SecurePhotoImage
                  src={draftProudPhotoUrl}
                  alt="Vista previa de tu foto de orgullo o logro personal"
                  className="w-full h-full object-cover"
                />
              </GothicFrame>
            )}

            {draftMedia.some((m) => m.type === 'image') && (
              <div className="space-y-1.5">
                <p className="text-[11px] text-[#8B8B99]">
                  O elige una foto ya subida en tu galería:
                </p>
                <div className="flex flex-wrap gap-2">
                  {draftMedia
                    .filter((m) => m.type === 'image')
                    .map((img, idx) => {
                      const selected = draftProudPhotoUrl === img.url;
                      return (
                        <GothicFrame
                          key={`proud-pick-${img.url}-${idx}`}
                          as="button"
                          type="button"
                          variant="adQuadratum"
                          fill="var(--bg-primary)"
                          stroke={
                            selected
                              ? 'var(--accent-pink)'
                              : 'var(--border-subtle)'
                          }
                          strokeWidth={selected ? 2 : 1.25}
                          glow={selected ? 'pink-soft' : 'none'}
                          clipContent
                          onClick={() => {
                            markProfileDirty();
                            setDraftProudPhotoUrl(img.url);
                          }}
                          className={`w-12 h-12 cursor-pointer gothic-transition ${
                            selected
                              ? 'opacity-100'
                              : 'opacity-75 hover:opacity-100'
                          }`}
                          contentClassName="w-full h-full"
                          title={img.name || `Imagen ${idx + 1}`}
                        >
                          <img
                            src={img.url}
                            alt={img.name || `Imagen ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </GothicFrame>
                      );
                    })}
                </div>
              </div>
            )}

            <GothicFrame
              variant="escociaPanel"
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              cornerRadius={8}
              className="gothic-field w-full"
              contentClassName="px-4 py-2.5"
            >
              <input
                type="url"
                value={draftProudPhotoUrl}
                onChange={(e) => {
                  markProfileDirty();
                  setDraftProudPhotoUrl(e.target.value);
                }}
                placeholder="O pega aquí la URL directa de tu foto de logro o experiencia"
                className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
              />
            </GothicFrame>

            <GothicFrame
              variant="escociaPanel"
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              cornerRadius={8}
              className="gothic-field w-full"
              contentClassName="px-4 py-2.5"
            >
              <input
                type="text"
                maxLength={120}
                value={draftProudPhotoCaption}
                onChange={(e) => {
                  markProfileDirty();
                  setDraftProudPhotoCaption(e.target.value);
                }}
                placeholder="Contexto breve opcional (ej. Mi primer bolo en sala, cima del Aneto...)"
                className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
              />
            </GothicFrame>
          </GothicPanel>

          {/* 3) Obra cultural favorita (desbloqueada tras Etapa 3) */}
          <GothicPanel
            fill="var(--bg-surface)"
            cornerRadius={10}
            contentClassName="p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Film className="w-4 h-4 text-[#00E5FF] shrink-0" />
              <div>
                <p className="text-xs font-bold text-white">
                  3. Obra cultural favorita
                </p>
                <p className="text-[11px] text-[#8B8B99]">
                  Canción, videojuego, película, serie o libro · Se desbloquea tras la Etapa 3
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {CULTURAL_WORK_CATEGORIES.map((category) => {
                const active = draftCulturalCategory === category;
                return (
                  <GothicButton
                    key={category}
                    type="button"
                    variant={active ? 'primary' : 'secondary'}
                    size="xs"
                    onClick={() => {
                      markProfileDirty();
                      setDraftCulturalCategory(category);
                    }}
                  >
                    {category}
                  </GothicButton>
                );
              })}
            </div>

            <GothicFrame
              variant="escociaPanel"
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              cornerRadius={8}
              className="gothic-field w-full"
              contentClassName="px-4 py-2.5"
            >
              <input
                type="text"
                maxLength={120}
                value={draftCulturalTitle}
                onChange={(e) => {
                  markProfileDirty();
                  setDraftCulturalTitle(e.target.value);
                }}
                placeholder="Título y autor/artista (ej. In Rainbows - Radiohead, Hollow Knight, Whiplash...)"
                className="w-full bg-transparent border-0 focus:outline-none text-sm text-white placeholder-[#8B8B99]"
              />
            </GothicFrame>

            <GothicFrame
              variant="escociaPanel"
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              cornerRadius={8}
              className="gothic-field w-full"
              contentClassName="px-4 py-2.5"
            >
              <input
                type="text"
                maxLength={160}
                value={draftCulturalNote}
                onChange={(e) => {
                  markProfileDirty();
                  setDraftCulturalNote(e.target.value);
                }}
                placeholder="Breve motivo opcional (ej. Me marcó muchísimo y siempre vuelvo a ella)"
                className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
              />
            </GothicFrame>
          </GothicPanel>

          {/* 4) Contacto externo (desbloqueado al completar la Etapa 5) */}
          <GothicPanel
            fill="var(--bg-surface)"
            cornerRadius={10}
            contentClassName="p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#FF007F] shrink-0" />
              <div>
                <p className="text-xs font-bold text-white">
                  4. Contacto externo (cierre del recorrido)
                </p>
                <p className="text-[11px] text-[#8B8B99]">
                  Solo se revela al completar la Etapa 5 para continuar fuera de la app
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#8B8B99] mb-1.5">
                  Instagram (@usuario o enlace)
                </label>
                <GothicFrame
                  variant="escociaPanel"
                  fill="var(--bg-primary)"
                  stroke="var(--border-subtle)"
                  cornerRadius={8}
                  className="gothic-field w-full"
                  contentClassName="px-4 py-2"
                >
                  <input
                    type="text"
                    maxLength={120}
                    value={draftContactInstagram}
                    onChange={(e) => {
                      markProfileDirty();
                      setDraftContactInstagram(e.target.value);
                    }}
                    placeholder="@tu_usuario"
                    className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
                  />
                </GothicFrame>
              </div>
              <div>
                <label className="block text-[11px] text-[#8B8B99] mb-1.5">
                  WhatsApp (teléfono con prefijo o enlace)
                </label>
                <GothicFrame
                  variant="escociaPanel"
                  fill="var(--bg-primary)"
                  stroke="var(--border-subtle)"
                  cornerRadius={8}
                  className="gothic-field w-full"
                  contentClassName="px-4 py-2"
                >
                  <input
                    type="text"
                    maxLength={60}
                    value={draftContactWhatsapp}
                    onChange={(e) => {
                      markProfileDirty();
                      setDraftContactWhatsapp(e.target.value);
                    }}
                    placeholder="+34 600 123 456"
                    className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
                  />
                </GothicFrame>
              </div>
              <div>
                <label className="block text-[11px] text-[#8B8B99] mb-1.5">
                  Telegram (@usuario o t.me/...)
                </label>
                <GothicFrame
                  variant="escociaPanel"
                  fill="var(--bg-primary)"
                  stroke="var(--border-subtle)"
                  cornerRadius={8}
                  className="gothic-field w-full"
                  contentClassName="px-4 py-2"
                >
                  <input
                    type="text"
                    maxLength={120}
                    value={draftContactTelegram}
                    onChange={(e) => {
                      markProfileDirty();
                      setDraftContactTelegram(e.target.value);
                    }}
                    placeholder="@tu_telegram"
                    className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
                  />
                </GothicFrame>
              </div>
              <div>
                <label className="block text-[11px] text-[#8B8B99] mb-1.5">
                  Otro medio (nombre y enlace/correo)
                </label>
                <div className="flex gap-2">
                  <GothicFrame
                    variant="escociaPanel"
                    fill="var(--bg-primary)"
                    stroke="var(--border-subtle)"
                    cornerRadius={8}
                    className="gothic-field w-1/3 min-w-[110px]"
                    contentClassName="px-4 py-2.5"
                  >
                    <input
                      type="text"
                      maxLength={48}
                      value={draftContactOtherLabel}
                      onChange={(e) => {
                        markProfileDirty();
                        setDraftContactOtherLabel(e.target.value);
                      }}
                      placeholder="Email / TikTok"
                      className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
                    />
                  </GothicFrame>
                  <GothicFrame
                    variant="escociaPanel"
                    fill="var(--bg-primary)"
                    stroke="var(--border-subtle)"
                    cornerRadius={8}
                    className="gothic-field flex-1 min-w-0"
                    contentClassName="px-4 py-2.5"
                  >
                    <input
                      type="text"
                      maxLength={180}
                      value={draftContactOtherValue}
                      onChange={(e) => {
                        markProfileDirty();
                        setDraftContactOtherValue(e.target.value);
                      }}
                      placeholder="tu@email.com o https://..."
                      className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder-[#8B8B99]"
                    />
                  </GothicFrame>
                </div>
              </div>
            </div>
          </GothicPanel>
        </GothicPanel>

        {/* Botón principal: Guardar perfil (+ Descartar cambios sin tocar archivos guardados) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {hasUnsavedProfileChanges && currentProfile && (
            <GothicButton
              type="button"
              variant="secondary"
              size="lg"
              disabled={savingProfile}
              onClick={handleDiscardProfileChanges}
              className="sm:w-auto"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Descartar cambios</span>
            </GothicButton>
          )}
          <GothicButton
            type="submit"
            variant="primary"
            size="lg"
            glow="cyan-strong"
            disabled={savingProfile}
            className="flex-1"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>{savingProfile ? 'Guardando...' : 'Guardar perfil'}</span>
          </GothicButton>
        </div>
      </GothicPanel>

      {/* Gestión de usuarios bloqueados (desbloqueo reversible por el propio usuario) */}
      {onUnblockUser && (
        <GothicPanel contentClassName="p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Ban className="w-4 h-4 text-[#FF007F] shrink-0" />
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Usuarios bloqueados ({blockedUsers.length})
                </h2>
                <p className="text-xs text-[#8B8B99]">
                  Los usuarios que bloqueaste no aparecen en Explorar ni en tus Straiks. Puedes desbloquearlos aquí cuando quieras.
                </p>
              </div>
            </div>
          </div>

          <GothicDivider />

          {loadingBlockedUsers ? (
            <div className="py-4 flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-[#00E5FF] animate-spin" />
            </div>
          ) : blockedUsers.length === 0 ? (
            <GothicPanel
              fill="var(--bg-primary)"
              cornerRadius={10}
              contentClassName="px-5 py-4 text-xs text-[#8B8B99]"
            >
              No tienes ningún usuario bloqueado.
            </GothicPanel>
          ) : (
            <div className="space-y-2.5">
              {blockedUsers.map((entry) => {
                const isUnblocking = unblockingUserId === entry.blocked_id;
                const formattedDate = entry.created_at
                  ? new Date(entry.created_at).toLocaleDateString('es-ES', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })
                  : null;
                return (
                  <GothicPanel
                    key={entry.blocked_id}
                    fill="var(--bg-primary)"
                    cornerRadius={10}
                    contentClassName="px-5 py-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">
                        {entry.full_name?.trim() || 'Usuario bloqueado'}
                      </p>
                      {formattedDate && (
                        <p className="text-[11px] text-[#8B8B99]">
                          Bloqueado el {formattedDate}
                        </p>
                      )}
                    </div>
                    <GothicButton
                      type="button"
                      variant="surface-cyan"
                      size="sm"
                      disabled={isUnblocking}
                      onClick={() => void onUnblockUser(entry.blocked_id)}
                      className="shrink-0"
                    >
                      {isUnblocking ? 'Desbloqueando...' : 'Desbloquear'}
                    </GothicButton>
                  </GothicPanel>
                );
              })}
              {hasMoreBlockedUsers && onLoadMoreBlockedUsers && (
                <div className="pt-2">
                  <GothicButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    fullWidth
                    disabled={loadingMoreBlockedUsers}
                    onClick={() => void onLoadMoreBlockedUsers()}
                  >
                    {loadingMoreBlockedUsers ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Cargando más bloqueados...</span>
                      </>
                    ) : (
                      <span>Cargar más bloqueados</span>
                    )}
                  </GothicButton>
                </div>
              )}
            </div>
          )}
        </GothicPanel>
      )}

      {/* Pie de página: Cerrar Sesión y Eliminar mi cuenta definitivamente (#DC2626 / #EF4444) */}
      <GothicPanel contentClassName="p-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        <GothicButton
          type="button"
          variant="secondary"
          size="md"
          onClick={onSignOut}
        >
          <LogOut className="w-4 h-4" />
          <span>Cerrar Sesión</span>
        </GothicButton>

        <GothicButton
          type="button"
          variant="danger"
          size="md"
          onClick={onOpenDeleteAccountModal}
        >
          <AlertTriangle className="w-4 h-4" />
          <span>Eliminar mi cuenta definitivamente</span>
        </GothicButton>
      </GothicPanel>
    </div>
  );
};
