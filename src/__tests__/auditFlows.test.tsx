import fs from 'node:fs';
import path from 'node:path';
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
import { MatchCelebrationModal } from '../components/MatchCelebrationModal';
import { STRAIK_STAGES } from '../lib/straikExperienceUtils';
import { SHARED_CHOICE_GAMES } from '../lib/sharedChoiceEngine';
import { useProfileEditor } from '../hooks/useProfileEditor';
import { DiscoveryFeedItem, MatchRecord, UserProfile } from '../types/models';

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
    const onChangeBrowseAllUsers = vi.fn();

    const baseProps = {
      hasDiscoveryDisciplines: false,
      missingOwnDisciplines: true,
      missingSeekingDisciplines: true,
      hasProfileCity: false,
      isAllSpain: false,
      browseAllUsers: false,
      radiusKm: 200,
      committedRadiusKm: 200,
      filterDisciplines: [],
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
      onChangeBrowseAllUsers,
      onSetMobileFiltersOpen: vi.fn(),
      onChangeFilterDisciplines: vi.fn(),
      onClearDiscoveryFilters: vi.fn(),
      onApplyProfileSeekingFilters: vi.fn(),
      onRefreshFeed: vi.fn(),
      onSwipe,
    };

    const { rerender } = render(<ExploreView {...baseProps} />);
    expect(
      screen.getByText(/configura al menos una disciplina en "Mi perfil" y otra en "Qué busco"/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Solo quedar/i)).not.toBeInTheDocument();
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
    expect(
      screen.queryByText(/Géneros e instrumentos musicales/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Nivel general/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Categorías y disciplinas/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Toda España/i }));
    expect(onToggleAllSpain).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /^Pass$/i }));
    expect(onSwipe).toHaveBeenCalledWith(candidate, 'pass');

    fireEvent.click(screen.getByRole('button', { name: /^Like$/i }));
    expect(onSwipe).toHaveBeenCalledWith(candidate, 'like');
  });

  it('ExploreView permite activar "Ver a todo el mundo" sin configurar disciplinas, muestra la pila de tarjetas y diferencia el estado vacío', () => {
    const onChangeBrowseAllUsers = vi.fn();
    const candidate: DiscoveryFeedItem = {
      id: 'cand-open-1',
      full_name: 'Valeria',
      bio: 'Amante del cine y los paseos',
      level: null,
      city_id: 1,
      city_name: 'Madrid',
      province: 'Madrid',
      instruments: [],
      genres: [],
      media_urls: [],
      disciplines_profile: [],
      distance_km: 3,
    };

    const baseProps = {
      hasDiscoveryDisciplines: false,
      missingOwnDisciplines: true,
      missingSeekingDisciplines: true,
      hasProfileCity: true,
      isAllSpain: false,
      browseAllUsers: false,
      radiusKm: 200,
      committedRadiusKm: 200,
      filterDisciplines: [],
      activeDiscoveryFilterCount: 0,
      profileSeekingCount: 0,
      mobileFiltersOpen: false,
      loadingFeed: false,
      discoveryFeed: [candidate],
      onOpenProfileEditor: vi.fn(),
      onRadiusChange: vi.fn(),
      onCommitRadius: vi.fn(),
      onToggleAllSpain: vi.fn(),
      onEnableAllSpain: vi.fn(),
      onChangeBrowseAllUsers,
      onSetMobileFiltersOpen: vi.fn(),
      onChangeFilterDisciplines: vi.fn(),
      onClearDiscoveryFilters: vi.fn(),
      onApplyProfileSeekingFilters: vi.fn(),
      onRefreshFeed: vi.fn(),
      onSwipe: vi.fn(),
    };

    const { rerender } = render(<ExploreView {...baseProps} />);
    const browseAllBtn = screen.getByRole('button', {
      name: /Ver a todo el mundo/i,
    });
    expect(browseAllBtn).toBeInTheDocument();
    fireEvent.click(browseAllBtn);
    expect(onChangeBrowseAllUsers).toHaveBeenCalledWith(true);

    // Al activar browseAllUsers: true sin disciplinas, se muestra la pila de tarjetas y el selector de modo
    rerender(<ExploreView {...baseProps} browseAllUsers={true} />);

    expect(screen.getByText('Valeria')).toBeInTheDocument();
    expect(
      screen.getByText(/Modo activo: Ver a todo el mundo/i)
    ).toBeInTheDocument();
    const compatibleToggle = screen.getByRole('button', {
      name: /Compatibles/i,
    });
    const allUsersToggle = screen.getByRole('button', {
      name: /Todo el mundo/i,
    });
    expect(compatibleToggle).toHaveAttribute('aria-pressed', 'false');
    expect(allUsersToggle).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(compatibleToggle);
    expect(onChangeBrowseAllUsers).toHaveBeenCalledWith(false);

    // Estado vacío en modo abierto usa copia diferenciada
    rerender(
      <ExploreView {...baseProps} browseAllUsers={true} discoveryFeed={[]} />
    );
    expect(
      screen.getByText(
        /No hay más perfiles disponibles en un radio de 200 km/i
      )
    ).toBeInTheDocument();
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

  it('MatchCelebrationModal muestra "Jugad, colaborad y conoceos." y el primer juego se llama "Piezas y palabras"', () => {
    const match: MatchRecord = {
      id: 'match-1',
      user1_id: 'u-1',
      user2_id: 'u-2',
      created_at: new Date().toISOString(),
      partner: {
        id: 'u-2',
        full_name: 'Sofía',
        bio: 'Violinista',
        level: 'Avanzado',
        city_id: 10,
        city_name: 'Madrid',
        instruments: ['Otro'],
        genres: [],
        media_urls: [],
        disciplines_profile: [
          {
            id: 'musica-violin',
            label: 'Violín',
            icon: '🎻',
            level: 'Avanzado/Profesional',
          },
        ],
        distance_km: 3,
      },
    };

    render(
      <MatchCelebrationModal
        match={match}
        currentProfile={{
          id: 'u-1',
          full_name: 'Marta',
          bio: '',
          level: null,
          city_id: 10,
          instruments: [],
          genres: [],
          media_urls: [],
        }}
        onStartExperience={vi.fn()}
        onKeepExploring={vi.fn()}
      />
    );

    expect(
      screen.getByText('Jugad, colaborad y conoceos.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/habéis conectado en StraikFail/i)).not.toBeInTheDocument();

    expect(STRAIK_STAGES[0].title).toBe('Piezas y palabras');
    expect(STRAIK_STAGES[0].shortTitle).toBe('Piezas y palabras');
    expect(STRAIK_STAGES[0].privacyRule).toBe(
      'Tus nombres secretos permanecerán ocultos hasta que completéis esta etapa.'
    );
    expect(SHARED_CHOICE_GAMES[0].title).toBe('Piezas y palabras');
    expect(SHARED_CHOICE_GAMES[0].shortTitle).toBe('Piezas y palabras');

    // Ninguna mención técnica a AES-256 ni al nombre antiguo Tetris privado en la interfaz visible
    const uiFilesToAudit = [
      'src/components/MatchCelebrationModal.tsx',
      'src/components/StraikExperienceContainer.tsx',
      'src/components/games/PrivateWordTetrisGame.tsx',
      'src/components/games/ImageWordAssociationGame.tsx',
      'src/components/games/ImpostorGame.tsx',
      'src/components/games/SharedChoiceStage.tsx',
      'src/lib/straikExperienceUtils.ts',
      'src/lib/sharedChoiceEngine.ts',
    ];
    for (const relPath of uiFilesToAudit) {
      const content = fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
      expect(content).not.toMatch(/AES-256/i);
      expect(content).not.toMatch(/Tetris privado|Tetris de palabras privadas/i);
    }
  });

  it('LoginView soporta el flujo completo de recuperación de contraseña y retorno a inicio de sesión', () => {
    const onRequestPasswordReset = vi.fn().mockResolvedValue(true);

    render(
      <LoginView
        authSubmitting={false}
        showCookieBanner={false}
        snackbar={null}
        onEmailSignIn={vi.fn().mockResolvedValue(undefined)}
        onEmailSignUp={vi.fn().mockResolvedValue(undefined)}
        onRequestPasswordReset={onRequestPasswordReset}
        onOAuthLogin={vi.fn().mockResolvedValue(undefined)}
        onCookieDecision={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: /¿Has olvidado tu contraseña\?/i })
    );
    expect(
      screen.getByRole('button', { name: /Enviar enlace de recuperación/i })
    ).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('tu@correo.com'), {
      target: { value: 'recuperar@example.com' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Enviar enlace de recuperación/i })
    );
    expect(onRequestPasswordReset).toHaveBeenCalledWith('recuperar@example.com');

    fireEvent.click(
      screen.getByRole('button', { name: /Volver a iniciar sesión/i })
    );
    expect(
      screen.getByRole('button', { name: /¿Has olvidado tu contraseña\?/i })
    ).toBeInTheDocument();
  });

  it('ProfileEditorView muestra usuarios bloqueados y permite desbloquear con estado de carga', () => {
    const onUnblockUser = vi.fn();

    const mockEditor = {
      draftName: 'Marta',
      setDraftName: vi.fn(),
      draftBio: 'Productora musical',
      setDraftBio: vi.fn(),
      draftCityId: 10,
      setDraftCityId: vi.fn(),
      citySearchQuery: 'Madrid (Madrid)',
      setCitySearchQuery: vi.fn(),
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
      markProfileDirty: vi.fn(),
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

    const { rerender } = render(
      <ProfileEditorView
        editor={mockEditor}
        currentProfile={currentProfile}
        blockedUsers={[]}
        loadingBlockedUsers={false}
        unblockingUserId={null}
        onUnblockUser={onUnblockUser}
        onOpenPreview={vi.fn()}
        onSignOut={vi.fn()}
        onOpenDeleteAccountModal={vi.fn()}
      />
    );

    expect(
      screen.getByText(/No tienes ningún usuario bloqueado/i)
    ).toBeInTheDocument();

    rerender(
      <ProfileEditorView
        editor={mockEditor}
        currentProfile={currentProfile}
        blockedUsers={[
          {
            blocked_id: 'blocked-1',
            full_name: 'Diego',
            created_at: new Date().toISOString(),
          },
        ]}
        loadingBlockedUsers={false}
        unblockingUserId={null}
        onUnblockUser={onUnblockUser}
        onOpenPreview={vi.fn()}
        onSignOut={vi.fn()}
        onOpenDeleteAccountModal={vi.fn()}
      />
    );

    expect(screen.getByText('Diego')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Desbloquear$/i }));
    expect(onUnblockUser).toHaveBeenCalledWith('blocked-1');
  });
});

