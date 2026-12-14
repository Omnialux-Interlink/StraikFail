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

export interface ProfileEditorViewProps {
  editor: ProfileEditorController;
  currentProfile: UserProfile | null;
  blockedUsers?: BlockedUserSummary[];
  loadingBlockedUsers?: boolean;
  unblockingUserId?: string | null;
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
  unblockingUserId = null,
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
      {/* Botón superior destacado: Ver vista previa del perfil */}
      <div className="bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-white">Editar Perfil</h1>
          <p className="text-xs text-[#8B8B99]">
            Configura tu municipio, tu &ldquo;Mi perfil&rdquo; y tu &ldquo;Qué busco&rdquo; en Música, Deportes y Cultura y expresión para activar el descubrimiento bidireccional.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPreview}
          className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#0F0F13] border border-[#00E5FF] text-[#00E5FF] font-bold text-xs flex items-center justify-center gap-2 hover:bg-[#00E5FF] hover:text-[#0F0F13] transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-[0_0_16px_rgba(0,229,255,0.2)]"
        >
          <Eye className="w-4 h-4" />
          <span>Ver vista previa del perfil</span>
        </button>
      </div>

      <form
        onSubmit={handleSaveProfile}
        className="bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-6 md:p-8 space-y-8"
      >
        {/* Gestor de archivos multimedia (Bucket profile-media, máx 15 MB) */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">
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
            <button
              type="button"
              disabled={uploadingMedia}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] px-4 py-2 rounded-full bg-[#0F0F13] border border-[#00E5FF] text-[#00E5FF] font-semibold text-xs flex items-center gap-2 hover:bg-[#00E5FF] hover:text-[#0F0F13] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              <span>{uploadingMedia ? 'Subiendo...' : 'Subir archivos'}</span>
            </button>
          </div>

          {draftMedia.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#0F0F13] border border-[#2A2A35] text-center text-xs text-[#8B8B99]">
              No has subido archivos multimedia todavía.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {draftMedia.map((item, idx) => (
                <div
                  key={`${item.url}-${idx}`}
                  className="p-3 rounded-xl bg-[#0F0F13] border border-[#2A2A35] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white truncate">
                      {item.name || item.title || `Archivo ${idx + 1}`}
                    </p>
                    <p className="font-mono text-[11px] text-[#00E5FF]">
                      {item.type.toUpperCase()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveMediaItem(item)}
                    className="min-w-[38px] min-h-[38px] rounded-full bg-[#1A1A24] text-[#FF007F] hover:bg-[#FF007F] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                    aria-label="Eliminar archivo multimedia"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Nombre y Biografía (UnderlineInputBorder en #00E5FF) */}
        <div className="grid grid-cols-1 gap-6">
          <div>
            <label className="block text-xs font-medium text-[#8B8B99] mb-1">
              Nombre
            </label>
            <input
              type="text"
              required
              value={draftName}
              onChange={(e) => {
                markProfileDirty();
                setDraftName(e.target.value);
              }}
              placeholder="Tu nombre o alias"
              className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 text-sm text-white transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8B8B99] mb-1">
              Biografía
            </label>
            <textarea
              rows={3}
              value={draftBio}
              onChange={(e) => {
                markProfileDirty();
                setDraftBio(e.target.value);
              }}
              placeholder="Cuéntanos tus intereses, disciplinas, proyectos o qué tipo de planes buscas..."
              className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 text-sm text-white transition-colors resize-y"
            />
          </div>
        </div>

        {/* Buscador predictivo manual de Ciudad (Autocomplete escalable sobre cities_spain sin GPS) */}
        <div ref={cityDropdownContainerRef} className="space-y-2 relative">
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

          <div className="relative">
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
              className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2.5 pr-9 text-sm text-white transition-colors"
            />
            {searchingCities ? (
              <Loader2 className="w-4 h-4 text-[#00E5FF] animate-spin absolute right-2 top-3 pointer-events-none" />
            ) : (
              <Search className="w-4 h-4 text-[#00E5FF] absolute right-2 top-3 pointer-events-none" />
            )}
          </div>

          {showCityDropdown && (
            <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-xl max-h-60 overflow-y-auto divide-y divide-[#2A2A35] shadow-2xl">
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
                        className={`w-full text-left px-4 py-2.5 text-xs flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-[#00E5FF] text-[#0F0F13] font-bold'
                            : 'text-white hover:bg-[#1A1A24]'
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
                    className="w-full text-left px-4 py-2.5 text-xs text-[#00E5FF] hover:bg-[#1A1A24] flex items-center gap-1.5 font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Añadir otro municipio de España</span>
                  </button>
                </>
              )}
            </div>
          )}

          {showCustomCityForm && (
            <div className="rounded-xl bg-[#0F0F13] border border-[#00E5FF]/40 p-4 space-y-3">
              <p className="text-xs font-semibold text-white">
                Registrar otro municipio de España
              </p>
              <p className="text-[11px] text-[#8B8B99]">
                Añade tu localidad indicando su provincia para poder buscar y calcular distancias aproximadas.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  maxLength={100}
                  value={customCityName}
                  onChange={(e) => setCustomCityName(e.target.value)}
                  placeholder="Nombre del municipio (ej. Alcañiz, Astorga...)"
                  className="w-full bg-[#1A1A24] border border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none rounded-lg px-3 py-2 text-xs text-white"
                />
                <select
                  value={customCityProvince}
                  onChange={(e) => setCustomCityProvince(e.target.value)}
                  className="w-full bg-[#1A1A24] border border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none rounded-lg px-3 py-2 text-xs text-white"
                  aria-label="Provincia española"
                >
                  {SPAIN_PROVINCES.map((prov) => (
                    <option key={prov.name} value={prov.name}>
                      {prov.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={registeringCustomCity}
                  onClick={() => setShowCustomCityForm(false)}
                  className="min-h-[34px] px-3.5 py-1.5 rounded-full bg-[#1A1A24] border border-[#2A2A35] text-xs text-[#8B8B99] hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={registeringCustomCity}
                  onClick={handleRegisterCustomMunicipality}
                  className="min-h-[34px] px-4 py-1.5 rounded-full bg-[#00E5FF] text-[#0F0F13] text-xs font-bold hover:opacity-90 cursor-pointer disabled:opacity-50"
                >
                  {registeringCustomCity
                    ? 'Añadiendo...'
                    : 'Añadir y seleccionar'}
                </button>
              </div>
            </div>
          )}
        </div>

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

        {/* Sección permanente: Recompensas desbloqueables en tus Straiks (Etapas 1, 2 y 3) */}
        <div className="rounded-2xl bg-[#0F0F13] border border-[#2A2A35] p-5 space-y-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#00E5FF] shrink-0" />
              <h2 className="text-sm font-bold text-white">
                Recompensas permanentes para tus Straiks
              </h2>
            </div>
            <p className="text-xs text-[#8B8B99] leading-relaxed">
              Se guardan una sola vez en tu perfil y se desbloquean progresivamente tras las Etapas 1, 2 y 3 con cada nuevo Straik (no aparecen en tu tarjeta pública de Explorar).
            </p>
          </div>

          {/* 1) Foto favorita (desbloqueada tras Etapa 1) */}
          <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-4 space-y-3">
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
                <button
                  type="button"
                  disabled={uploadingUnlockableSlot !== null}
                  onClick={() => favoritePhotoInputRef.current?.click()}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#0F0F13] border border-[#00E5FF] text-[#00E5FF] hover:bg-[#00E5FF] hover:text-[#0F0F13] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {uploadingUnlockableSlot === 'favorite'
                      ? 'Subiendo...'
                      : 'Subir foto'}
                  </span>
                </button>
                {draftFavoritePhotoUrl && (
                  <button
                    type="button"
                    onClick={() => handleClearUnlockablePhoto('favorite')}
                    className="min-h-[36px] px-3 py-1.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] text-[#FF007F] hover:border-[#FF007F] text-xs font-semibold cursor-pointer"
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>

            {draftFavoritePhotoUrl && (
              <div className="w-full h-44 rounded-xl overflow-hidden border border-[#2A2A35] bg-[#0F0F13]">
                <img
                  src={draftFavoritePhotoUrl}
                  alt="Vista previa de tu foto favorita"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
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
                        <button
                          key={`fav-pick-${img.url}-${idx}`}
                          type="button"
                          onClick={() => {
                            markProfileDirty();
                            setDraftFavoritePhotoUrl(img.url);
                          }}
                          className={`w-12 h-12 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                            selected
                              ? 'border-[#00E5FF] scale-105'
                              : 'border-[#2A2A35] opacity-75 hover:opacity-100'
                          }`}
                          title={img.name || `Imagen ${idx + 1}`}
                        >
                          <img
                            src={img.url}
                            alt={img.name || `Imagen ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <input
              type="url"
              value={draftFavoritePhotoUrl}
              onChange={(e) => {
                markProfileDirty();
                setDraftFavoritePhotoUrl(e.target.value);
              }}
              placeholder="O pega aquí la URL directa de tu foto favorita"
              className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
            />
          </div>

          {/* 2) Foto de orgullo / logro personal (desbloqueada tras Etapa 2) */}
          <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-4 space-y-3">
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
                <button
                  type="button"
                  disabled={uploadingUnlockableSlot !== null}
                  onClick={() => proudPhotoInputRef.current?.click()}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#0F0F13] border border-[#FF007F] text-[#FF007F] hover:bg-[#FF007F] hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {uploadingUnlockableSlot === 'proud'
                      ? 'Subiendo...'
                      : 'Subir foto'}
                  </span>
                </button>
                {draftProudPhotoUrl && (
                  <button
                    type="button"
                    onClick={() => handleClearUnlockablePhoto('proud')}
                    className="min-h-[36px] px-3 py-1.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] text-[#FF007F] hover:border-[#FF007F] text-xs font-semibold cursor-pointer"
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>

            {draftProudPhotoUrl && (
              <div className="w-full h-44 rounded-xl overflow-hidden border border-[#2A2A35] bg-[#0F0F13]">
                <img
                  src={draftProudPhotoUrl}
                  alt="Vista previa de tu foto de orgullo o logro personal"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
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
                        <button
                          key={`proud-pick-${img.url}-${idx}`}
                          type="button"
                          onClick={() => {
                            markProfileDirty();
                            setDraftProudPhotoUrl(img.url);
                          }}
                          className={`w-12 h-12 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                            selected
                              ? 'border-[#FF007F] scale-105'
                              : 'border-[#2A2A35] opacity-75 hover:opacity-100'
                          }`}
                          title={img.name || `Imagen ${idx + 1}`}
                        >
                          <img
                            src={img.url}
                            alt={img.name || `Imagen ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <input
              type="url"
              value={draftProudPhotoUrl}
              onChange={(e) => {
                markProfileDirty();
                setDraftProudPhotoUrl(e.target.value);
              }}
              placeholder="O pega aquí la URL directa de tu foto de logro o experiencia"
              className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
            />

            <input
              type="text"
              maxLength={120}
              value={draftProudPhotoCaption}
              onChange={(e) => {
                markProfileDirty();
                setDraftProudPhotoCaption(e.target.value);
              }}
              placeholder="Contexto breve opcional (ej. Mi primer bolo en sala, cima del Aneto...)"
              className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
            />
          </div>

          {/* 3) Obra cultural favorita (desbloqueada tras Etapa 3) */}
          <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-4 space-y-3">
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

            <div className="flex flex-wrap gap-1.5">
              {CULTURAL_WORK_CATEGORIES.map((category) => {
                const active = draftCulturalCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => {
                      markProfileDirty();
                      setDraftCulturalCategory(category);
                    }}
                    className={`min-h-[32px] px-3 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF]'
                        : 'bg-[#0F0F13] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              maxLength={120}
              value={draftCulturalTitle}
              onChange={(e) => {
                markProfileDirty();
                setDraftCulturalTitle(e.target.value);
              }}
              placeholder="Título y autor/artista (ej. In Rainbows - Radiohead, Hollow Knight, Whiplash...)"
              className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-2 text-sm text-white transition-colors"
            />

            <input
              type="text"
              maxLength={160}
              value={draftCulturalNote}
              onChange={(e) => {
                markProfileDirty();
                setDraftCulturalNote(e.target.value);
              }}
              placeholder="Breve motivo opcional (ej. Me marcó muchísimo y siempre vuelvo a ella)"
              className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
            />
          </div>

          {/* 4) Contacto externo (desbloqueado al completar la Etapa 5) */}
          <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-4 space-y-3">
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
                <label className="block text-[11px] text-[#8B8B99] mb-1">
                  Instagram (@usuario o enlace)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={draftContactInstagram}
                  onChange={(e) => {
                    markProfileDirty();
                    setDraftContactInstagram(e.target.value);
                  }}
                  placeholder="@tu_usuario"
                  className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8B8B99] mb-1">
                  WhatsApp (teléfono con prefijo o enlace)
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={draftContactWhatsapp}
                  onChange={(e) => {
                    markProfileDirty();
                    setDraftContactWhatsapp(e.target.value);
                  }}
                  placeholder="+34 600 123 456"
                  className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8B8B99] mb-1">
                  Telegram (@usuario o t.me/...)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={draftContactTelegram}
                  onChange={(e) => {
                    markProfileDirty();
                    setDraftContactTelegram(e.target.value);
                  }}
                  placeholder="@tu_telegram"
                  className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8B8B99] mb-1">
                  Otro medio (nombre y enlace/correo)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={48}
                    value={draftContactOtherLabel}
                    onChange={(e) => {
                      markProfileDirty();
                      setDraftContactOtherLabel(e.target.value);
                    }}
                    placeholder="Email / TikTok"
                    className="w-1/3 bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                  />
                  <input
                    type="text"
                    maxLength={180}
                    value={draftContactOtherValue}
                    onChange={(e) => {
                      markProfileDirty();
                      setDraftContactOtherValue(e.target.value);
                    }}
                    placeholder="tu@email.com o https://..."
                    className="flex-1 bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-xs text-white transition-colors"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Botón principal: Guardar perfil (+ Descartar cambios sin tocar archivos guardados) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {hasUnsavedProfileChanges && currentProfile && (
            <button
              type="button"
              disabled={savingProfile}
              onClick={handleDiscardProfileChanges}
              className="sm:w-auto min-h-[48px] px-6 rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-[#FF007F] text-[#8B8B99] hover:text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Descartar cambios</span>
            </button>
          )}
          <button
            type="submit"
            disabled={savingProfile}
            className="flex-1 min-h-[48px] rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_20px_rgba(0,229,255,0.35)] disabled:opacity-50"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>{savingProfile ? 'Guardando...' : 'Guardar perfil'}</span>
          </button>
        </div>
      </form>

      {/* Gestión de usuarios bloqueados (desbloqueo reversible por el propio usuario) */}
      {onUnblockUser && (
        <div className="bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Ban className="w-4 h-4 text-[#FF007F] shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-white">
                  Usuarios bloqueados ({blockedUsers.length})
                </h2>
                <p className="text-xs text-[#8B8B99]">
                  Los usuarios que bloqueaste no aparecen en Explorar ni en tus Straiks. Puedes desbloquearlos aquí cuando quieras.
                </p>
              </div>
            </div>
          </div>

          {loadingBlockedUsers ? (
            <div className="py-4 flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-[#00E5FF] animate-spin" />
            </div>
          ) : blockedUsers.length === 0 ? (
            <div className="rounded-xl bg-[#0F0F13] border border-[#2A2A35] px-4 py-3 text-xs text-[#8B8B99]">
              No tienes ningún usuario bloqueado.
            </div>
          ) : (
            <div className="space-y-2">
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
                  <div
                    key={entry.blocked_id}
                    className="rounded-xl bg-[#0F0F13] border border-[#2A2A35] px-4 py-3 flex items-center justify-between gap-3"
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
                    <button
                      type="button"
                      disabled={isUnblocking}
                      onClick={() => void onUnblockUser(entry.blocked_id)}
                      className="min-h-[36px] px-4 py-1.5 rounded-full bg-[#1A1A24] border border-[#00E5FF] text-[#00E5FF] hover:bg-[#00E5FF] hover:text-[#0F0F13] text-xs font-bold transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {isUnblocking ? 'Desbloqueando...' : 'Desbloquear'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Pie de página: Cerrar Sesión y Eliminar mi cuenta definitivamente (#FF007F) */}
      <div className="bg-[#1A1A24] border border-[#2A2A35] rounded-[16px] p-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        <button
          type="button"
          onClick={onSignOut}
          className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-white text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Cerrar Sesión</span>
        </button>

        <button
          type="button"
          onClick={onOpenDeleteAccountModal}
          className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#FF007F] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(255,0,127,0.35)] hover:opacity-90 transition-opacity cursor-pointer"
        >
          <AlertTriangle className="w-4 h-4" />
          <span>Eliminar mi cuenta definitivamente</span>
        </button>
      </div>
    </div>
  );
};
