import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, waitFor } from '@testing-library/react';
import {
  StraikUnlockablesVault,
  getProgressiveUnlockStatuses,
} from '../components/StraikUnlockablesVault';
import { createInitialStraikExperience } from '../lib/straikExperienceUtils';
import {
  MatchPartner,
  UnlockedPartnerProfileRewards,
  UserProfile,
} from '../types/models';
import {
  StraikExperienceRow,
  StraikPlanProposal,
} from '../types/straikExperience';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const MATCH_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PARTNER_ID = '22222222-2222-4222-8222-222222222222';

const partner: MatchPartner = {
  id: PARTNER_ID,
  full_name: 'Nora',
  bio: 'Teclista y escaladora',
  level: 'Avanzado',
  city_id: 2,
  city_name: 'Barcelona',
  instruments: ['Piano'],
  genres: ['Rock'],
  media_urls: [],
  disciplines_profile: [
    {
      id: 'musica-piano',
      label: 'Piano',
      icon: '🎹',
      level: 'Avanzado/Profesional',
    },
    {
      id: 'musica-estilo-rock',
      label: 'Rock',
      icon: '🤘',
      level: null,
    },
  ],
};

const currentProfile: UserProfile = {
  id: USER_ID,
  full_name: 'Carlos',
  bio: 'Batería y amante del cine',
  level: 'Intermedio',
  city_id: 2,
  instruments: ['Batería'],
  genres: ['Rock'],
  media_urls: [],
  favorite_photo_url: 'https://cdn.straikfail.test/carlos-fav.jpg',
  proud_photo_url: 'https://cdn.straikfail.test/carlos-proud.jpg',
  proud_photo_caption: 'Primer directo en sala pequeña',
  favorite_cultural_work: {
    category: 'Película',
    title: 'Whiplash',
    note: 'Ritmo imparable de principio a fin',
  },
  external_contacts: {
    instagram: '@carlos_beats',
  },
};

const fullPartnerRewards: UnlockedPartnerProfileRewards = {
  partner_id: PARTNER_ID,
  favorite_photo_url: 'https://cdn.straikfail.test/nora-fav.jpg',
  proud_photo_url: 'https://cdn.straikfail.test/nora-proud.jpg',
  proud_photo_caption: 'Cima alcanzada en Pirineos al amanecer',
  favorite_cultural_work: {
    category: 'Libro',
    title: 'Tokio Blues',
    note: 'Una atmósfera inolvidable',
  },
  external_contacts: {
    instagram: '@nora_keys',
    whatsapp: '+34 612 345 678',
    telegram: '@nora_tg',
  },
};

const ownPlanProposal: StraikPlanProposal = {
  match_id: MATCH_ID,
  author_user_id: USER_ID,
  plan_text: 'Ensayo acústico y café de especialidad',
  is_revealed: true,
  updated_at: '2026-05-02T11:00:00.000Z',
};

const fullRevealedPlans: Record<string, StraikPlanProposal> = {
  [USER_ID]: ownPlanProposal,
  [PARTNER_ID]: {
    match_id: MATCH_ID,
    author_user_id: PARTNER_ID,
    plan_text: 'Tarde de rocódromo y charla musical',
    is_revealed: true,
    updated_at: '2026-05-02T11:05:00.000Z',
  },
};

describe('StraikUnlockablesVault y getProgressiveUnlockStatuses', () => {
  it('1. bloquea estrictamente las 5 etapas antes de revelarlas aunque se pasen recompensas y planes en props, y devuelve null en onlyStage={1}', () => {
    const lockedExperience = createInitialStraikExperience(MATCH_ID);

    const statuses = getProgressiveUnlockStatuses(lockedExperience);
    expect(statuses).toHaveLength(5);
    expect(statuses.every((s) => s.unlocked === false)).toBe(true);

    const { queryByText, queryByAltText, queryByRole } = render(
      <StraikUnlockablesVault
        experience={lockedExperience}
        currentUserId={USER_ID}
        currentProfile={currentProfile}
        partner={partner}
        ownPlanProposal={ownPlanProposal}
        revealedPlans={fullRevealedPlans}
        partnerUnlockedRewards={fullPartnerRewards}
        onOpenProfileEditor={vi.fn()}
      />
    );

    expect(
      queryByText(/Desbloqueos progresivos de este Straik \(0\/5\)/i)
    ).toBeInTheDocument();

    // Ningún dato sensible ni desbloqueable debe renderizarse antes de completar su etapa
    expect(queryByAltText('Foto favorita de Nora')).not.toBeInTheDocument();
    expect(queryByAltText('Foto de logro personal de Nora')).not.toBeInTheDocument();
    expect(
      queryByText('Cima alcanzada en Pirineos al amanecer')
    ).not.toBeInTheDocument();
    expect(queryByText('Tokio Blues')).not.toBeInTheDocument();
    expect(
      queryByText(/Tarde de rocódromo y charla musical/i)
    ).not.toBeInTheDocument();
    expect(queryByText('@nora_keys')).not.toBeInTheDocument();
    expect(queryByText('+34 612 345 678')).not.toBeInTheDocument();
    expect(queryByRole('link', { name: /Abrir/i })).not.toBeInTheDocument();

    // Modo onlyStage={1} sin Etapa 1 revelada debe devolver null
    const { container: inlineContainer } = render(
      <StraikUnlockablesVault
        experience={lockedExperience}
        currentUserId={USER_ID}
        currentProfile={currentProfile}
        partner={partner}
        ownPlanProposal={ownPlanProposal}
        revealedPlans={fullRevealedPlans}
        partnerUnlockedRewards={fullPartnerRewards}
        onlyStage={1}
        onOpenProfileEditor={vi.fn()}
      />
    );

    expect(inlineContainer.firstChild).toBeNull();
  });

  it('2. desbloquea progresivamente Etapas 1 a 4 manteniendo bloqueada Etapa 5, y revela contactos externos con enlaces seguros y copiado al completar Etapa 5', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const stages1to4UnlockedExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 5,
      status: 'active',
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true },
        '2': { ...baseExp.stage_results['2'], outcome: 'won', revealed: true },
        '3': { ...baseExp.stage_results['3'], outcome: 'lost', revealed: true },
        '4': { ...baseExp.stage_results['4'], outcome: 'won', revealed: true },
        '5': { ...baseExp.stage_results['5'], outcome: 'pending', revealed: false },
      },
    };

    const statuses1to4 = getProgressiveUnlockStatuses(stages1to4UnlockedExp);
    expect(statuses1to4.map((s) => s.unlocked)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });
    const onShowSnackbar = vi.fn();

    const { getByText, getByAltText, queryByText, getAllByRole, getByLabelText, rerender } =
      render(
        <StraikUnlockablesVault
          experience={stages1to4UnlockedExp}
          currentUserId={USER_ID}
          currentProfile={currentProfile}
          partner={partner}
          ownPlanProposal={ownPlanProposal}
          revealedPlans={fullRevealedPlans}
          partnerUnlockedRewards={fullPartnerRewards}
          onOpenProfileEditor={vi.fn()}
          onShowSnackbar={onShowSnackbar}
        />
      );

    expect(
      getByText(/Desbloqueos progresivos de este Straik \(4\/5\)/i)
    ).toBeInTheDocument();

    // Etapas 1..4 visibles
    const favImg = getByAltText('Foto favorita de Nora') as HTMLImageElement;
    expect(favImg.src).toBe(fullPartnerRewards.favorite_photo_url);

    const proudImg = getByAltText(
      'Foto de logro personal de Nora'
    ) as HTMLImageElement;
    expect(proudImg.src).toBe(fullPartnerRewards.proud_photo_url);
    expect(
      getByText('Cima alcanzada en Pirineos al amanecer')
    ).toBeInTheDocument();

    expect(getByText('Tokio Blues')).toBeInTheDocument();
    expect(getByText(/Una atmósfera inolvidable/i)).toBeInTheDocument();

    expect(
      getByText('"Tarde de rocódromo y charla musical"')
    ).toBeInTheDocument();
    expect(
      getByText('"Ensayo acústico y café de especialidad"')
    ).toBeInTheDocument();

    // Etapa 5 sigue bloqueada
    expect(
      getByText(/Bloqueado hasta completar Etapa 5/i)
    ).toBeInTheDocument();
    expect(queryByText('@nora_keys')).not.toBeInTheDocument();
    expect(queryByText('+34 612 345 678')).not.toBeInTheDocument();

    // Ahora con status = 'completed' y Etapa 5 revelada
    const completedExp: StraikExperienceRow = {
      ...stages1to4UnlockedExp,
      status: 'completed',
      stage_results: {
        ...stages1to4UnlockedExp.stage_results,
        '5': { ...stages1to4UnlockedExp.stage_results['5'], outcome: 'won', revealed: true },
      },
    };

    expect(
      getProgressiveUnlockStatuses(completedExp).every((s) => s.unlocked)
    ).toBe(true);

    rerender(
      <StraikUnlockablesVault
        experience={completedExp}
        currentUserId={USER_ID}
        currentProfile={currentProfile}
        partner={partner}
        ownPlanProposal={ownPlanProposal}
        revealedPlans={fullRevealedPlans}
        partnerUnlockedRewards={fullPartnerRewards}
        onOpenProfileEditor={vi.fn()}
        onShowSnackbar={onShowSnackbar}
      />
    );

    expect(
      getByText(/Desbloqueos progresivos de este Straik \(5\/5\)/i)
    ).toBeInTheDocument();
    expect(getByText('@nora_keys')).toBeInTheDocument();
    expect(getByText('+34 612 345 678')).toBeInTheDocument();
    expect(getByText('@nora_tg')).toBeInTheDocument();

    // Enlaces seguros con rel="noopener noreferrer" y target="_blank"
    const openLinks = getAllByRole('link', { name: /Abrir/i }) as HTMLAnchorElement[];
    const hrefs = openLinks.map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('https://instagram.com/nora_keys');
    expect(hrefs).toContain('https://wa.me/34612345678');
    expect(hrefs).toContain('https://t.me/nora_tg');
    for (const link of openLinks) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }

    // Botones de copiado funcionales
    const copyWhatsAppBtn = getByLabelText('Copiar WhatsApp');
    fireEvent.click(copyWhatsAppBtn);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith('+34 612 345 678');
      expect(onShowSnackbar).toHaveBeenCalledWith(
        'Contacto copiado al portapapeles.'
      );
    });
  });
});
