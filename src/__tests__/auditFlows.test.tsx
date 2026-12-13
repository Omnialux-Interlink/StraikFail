import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  isSafeHttpUrl,
  normalizeUserProfile,
  sanitizeSafeHttpUrl,
} from '../lib/profileUtils';
import { LoginView } from '../components/views/LoginView';
import { ExploreView } from '../components/views/ExploreView';
import { ProfileEditorView } from '../components/views/ProfileEditorView';
import { useProfileEditor } from '../hooks/useProfileEditor';
import { DiscoveryFeedItem, UserProfile } from '../types/models';

type ProfileEditorReturn = ReturnType<typeof useProfileEditor>;

afterEach(() => {
  cleanup();
});

describe('Validación segura de URLs y normalización de perfil', () => {
  it('acepta únicamente esquemas http/https y rechaza javascript:/data:/malformadas', () => {
    expect(isSafeHttpUrl('https://cdn.straikfail.es/foto.jpg')).toBe(true);
    expect(isSafeHttpUrl('http://localhost:3000/foto.png')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('ftp://files.example.com/a.jpg')).toBe(false);
    expect(isSafeHttpUrl('not-a-url')).toBe(false);

    expect(sanitizeSafeHttpUrl('  https://example.com/ok.webp  ')).toBe(
      'https://example.com/ok.webp'
    );
    expect(sanitizeSafeHttpUrl('javascript:void(0)')).toBeNull();
    expect(sanitizeSafeHttpUrl('')).toBeNull();
  });

  it('elimina URLs inseguras de fotos desbloqueables en normalizeUserProfile', () => {
    const normalized = normalizeUserProfile({
      id: 'user-1',
      full_name: 'Nora',
      bio: 'Guitarrista',
      level: 'Intermedio',
      city_id: 1,
      instruments: ['Guitarra'],
      genres: ['Rock'],
      media_urls: [],
      favorite_photo_url: 'javascript:alert(1)',
      proud_photo_url: 'https://cdn.example.com/proud.jpg',
    });

    expect(normalized.favorite_photo_url).toBeNull();
    expect(normalized.proud_photo_url).toBe('https://cdn.example.com/proud.jpg');
  });
});

describe('Flujos interactivos de LoginView, ExploreView y ProfileEditorView', () => {
  it('LoginView permite cambiar entre login y registro, enviar credenciales, usar Google y gestionar cookies', () => {
    const onEmailSignIn = vi.fn().mockResolvedValue(undefined);
    const onEmailSignUp = vi.fn().mockResolvedValue(undefined);
    const onOAuthLogin = vi.fn().mockResolvedValue(undefined);
    const onCookieDecision = vi.fn();

    render(
      <LoginView
        authSubmitting={false}
        showCookieBanner={true}
        snackbar={null}
        onEmailSignIn={onEmailSignIn}
        onEmailSignUp={onEmailSignUp}
        onOAuthLogin={onOAuthLogin}
        onCookieDecision={onCookieDecision}
      />
    );

    // Iniciar sesión
    fireEvent.change(screen.getByPlaceholderText('tu@correo.com'), {
      target: { value: 'ana@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), {
      target: { value: 'secreto123' },
    });
    const signInButtons = screen.getAllByRole('button', {
      name: 'Iniciar sesión',
    });
    fireEvent.click(signInButtons[signInButtons.length - 1]);
    expect(onEmailSignIn).toHaveBeenCalledWith('ana@example.com', 'secreto123');

    // Cambiar a Crear cuenta y registrar
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    fireEvent.change(screen.getByPlaceholderText('Tu nombre o alias'), {
      target: { value: 'Ana Ruiz' },
    });
    fireEvent.change(screen.getByPlaceholderText('tu@correo.com'), {
      target: { value: 'ana@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Mínimo 6 caracteres'), {
      target: { value: 'secreto123' },
    });
    const signUpButtons = screen.getAllByRole('button', {
      name: 'Crear cuenta',
    });
    fireEvent.click(signUpButtons[signUpButtons.length - 1]);
    expect(onEmailSignUp).toHaveBeenCalledWith(
      'Ana Ruiz',
      'ana@example.com',
      'secreto123'
    );

    // OAuth Google
    fireEvent.click(
      screen.getByRole('button', { name: /Continuar con Google/i })
    );
    expect(onOAuthLogin).toHaveBeenCalledWith('google');

    // Banner de cookies
    fireEvent.click(screen.getByRole('button', { name: 'Aceptar' }));
    expect(onCookieDecision).toHaveBeenCalledWith('accepted');
  });

  it('ExploreView guía al editor si faltan disciplinas y permite hacer swipe cuando hay candidatos', () => {
    const onOpenProfileEditor = vi.fn();
    const onSwipe = vi.fn();
    const onToggleAllSpain = vi.fn();

    const baseProps = {
      hasDiscoveryDisciplines: false,
      hasProfileCity: false,
      isAllSpain: false,
      radiusKm: 200,
      committedRadiusKm: 200,
      filterDisciplines: [],
      filterLevel: null,
      filterInstruments: [],
      filterGenres: [],
      activeDiscoveryFilterCount: 0,
      profileSeekingCount: 0,
      mobileFiltersOpen: false,
      loadingFeed: false,
      discoveryFeed: [] as DiscoveryFeedItem[],
      onOpenProfileEditor,
      onRadiusChange: vi.fn(),
      onCommitRadius: vi.fn(),
      onToggleAllSpain,
      onEnableAllSpain: vi.fn(),
      onSetMobileFiltersOpen: vi.fn(),
      onChangeFilterDisciplines: vi.fn(),
      onChangeFilterLevel: vi.fn(),
      onToggleFilterInstrument: vi.fn(),
      onToggleFilterGenre: vi.fn(),
      onClearDiscoveryFilters: vi.fn(),
      onApplyProfileSeekingFilters: vi.fn(),
      onRefreshFeed: vi.fn(),
      onSwipe,
    };

    const { rerender } = render(<ExploreView {...baseProps} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Configurar mi perfil' })
    );
    expect(onOpenProfileEditor).toHaveBeenCalledTimes(1);

    const candidate: DiscoveryFeedItem = {
      id: 'cand-1',
      full_name: 'Carlos',
      bio: 'Baterista de indie rock',
      level: 'Avanzado',
      city_id: 1,
      city_name: 'Madrid',
      province: 'Madrid',
      instruments: ['Batería'],
      genres: ['Rock'],
      media_urls: [],
      disciplines_profile: [],
      distance_km: 5,
    };

    rerender(
      <ExploreView
        {...baseProps}
        hasDiscoveryDisciplines={true}
        hasProfileCity={true}
        discoveryFeed={[candidate]}
      />
    );

    expect(screen.getByText('Carlos')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Toda España/i }));
    expect(onToggleAllSpain).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /^Pass$/i }));
    expect(onSwipe).toHaveBeenCalledWith(candidate, 'pass');

    fireEvent.click(screen.getByRole('button', { name: /^Like$/i }));
    expect(onSwipe).toHaveBeenCalledWith(candidate, 'like');
  });

  it('ProfileEditorView limpia draftCityId cuando el usuario vacía el campo de ciudad', () => {
    const setDraftCityId = vi.fn();
    const setCitySearchQuery = vi.fn();
    const markProfileDirty = vi.fn();

    const mockEditor = {
      draftName: 'Marta',
      setDraftName: vi.fn(),
      draftBio: 'Productora musical',
      setDraftBio: vi.fn(),
      draftCityId: 10,
      setDraftCityId,
      citySearchQuery: 'Madrid (Madrid)',
      setCitySearchQuery,
      showCityDropdown: false,
      setShowCityDropdown: vi.fn(),
      searchingCities: false,
      filteredCities: [],
      showCustomCityForm: false,
      setShowCustomCityForm: vi.fn(),
      customCityName: '',
      setCustomCityName: vi.fn(),
      customCityProvince: 'Madrid',
      setCustomCityProvince: vi.fn(),
      creatingCustomCity: false,
      draftOwnDisciplines: [],
      setDraftOwnDisciplines: vi.fn(),
      draftSeekingDisciplines: [],
      setDraftSeekingDisciplines: vi.fn(),
      draftGenres: [],
      draftMedia: [],
      draftFavoritePhotoUrl: '',
      setDraftFavoritePhotoUrl: vi.fn(),
      draftProudPhotoUrl: '',
      setDraftProudPhotoUrl: vi.fn(),
      draftProudPhotoCaption: '',
      setDraftProudPhotoCaption: vi.fn(),
      draftCulturalCategory: 'Música',
      setDraftCulturalCategory: vi.fn(),
      draftCulturalTitle: '',
      setDraftCulturalTitle: vi.fn(),
      draftCulturalNote: '',
      setDraftCulturalNote: vi.fn(),
      draftContactInstagram: '',
      setDraftContactInstagram: vi.fn(),
      draftContactWhatsapp: '',
      setDraftContactWhatsapp: vi.fn(),
      draftContactTelegram: '',
      setDraftContactTelegram: vi.fn(),
      draftContactOtherLabel: '',
      setDraftContactOtherLabel: vi.fn(),
      draftContactOtherValue: '',
      setDraftContactOtherValue: vi.fn(),
      uploadingFavoritePhoto: false,
      uploadingProudPhoto: false,
      uploadingMedia: false,
      savingProfile: false,
      hasSelectedOwnMusic: false,
      previewProfileItem: {
        id: 'u-1',
        full_name: 'Marta',
        bio: '',
        level: null,
        city_id: 10,
        city_name: 'Madrid',
        instruments: [],
        genres: [],
        media_urls: [],
        disciplines_profile: [],
        distance_km: 0,
      },
      markProfileDirty,
      toggleDraftGenre: vi.fn(),
      handleFileUpload: vi.fn(),
      handleUnlockablePhotoUpload: vi.fn(),
      handleClearUnlockablePhoto: vi.fn(),
      handleRemoveMedia: vi.fn(),
      handleCreateCustomCity: vi.fn(),
      handleSaveProfile: vi.fn((e: React.FormEvent<HTMLFormElement>) =>
        e.preventDefault()
      ),
      handleDiscardDraftChanges: vi.fn(),
      resetDraftState: vi.fn(),
    } as unknown as ProfileEditorReturn;

    const currentProfile: UserProfile = {
      id: 'u-1',
      full_name: 'Marta',
      bio: 'Productora musical',
      level: null,
      city_id: 10,
      instruments: [],
      genres: [],
      media_urls: [],
    };

    render(
      <ProfileEditorView
        editor={mockEditor}
        currentProfile={currentProfile}
        onOpenPreview={vi.fn()}
        onSignOut={vi.fn()}
        onOpenDeleteAccountModal={vi.fn()}
      />
    );

    const cityInput = screen.getByDisplayValue('Madrid (Madrid)');
    fireEvent.change(cityInput, { target: { value: '' } });

    expect(markProfileDirty).toHaveBeenCalled();
    expect(setCitySearchQuery).toHaveBeenCalledWith('');
    expect(setDraftCityId).toHaveBeenCalledWith(null);
  });
});
