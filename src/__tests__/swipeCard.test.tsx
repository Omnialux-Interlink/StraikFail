import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { SwipeCard } from '../components/SwipeCard';
import { DiscoveryFeedItem } from '../types/models';

afterEach(() => {
  cleanup();
});

const baseProfile: DiscoveryFeedItem = {
  id: '33333333-3333-3333-3333-333333333333',
  full_name: 'Lucía',
  bio: 'Guitarrista y amante de la montaña',
  level: 'Avanzado',
  city_id: 1,
  city_name: 'Zaragoza',
  province: 'Zaragoza',
  instruments: ['Guitarra'],
  genres: ['Indie'],
  media_urls: [],
  disciplines_profile: [
    {
      id: 'musica-guitarra',
      label: 'Guitarra',
      icon: '🎸',
      level: 'Avanzado/Profesional',
    },
  ],
  seeking_disciplines: [
    {
      id: 'musica-percusion',
      label: 'Percusión',
      icon: '🥁',
      level: 'Cualquiera',
    },
  ],
  distance_km: 12.4,
};

describe('SwipeCard interacción y privacidad', () => {
  it('dispara onSwipe("like") al soltar pointerup superando el umbral derecho', () => {
    const onSwipe = vi.fn();
    const { container } = render(
      <SwipeCard profile={baseProfile} onSwipe={onSwipe} />
    );

    const card = container.firstElementChild as HTMLElement;
    expect(card).toBeTruthy();
    expect(card.className).toContain('touch-pan-y');

    fireEvent.pointerDown(card, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 260, pointerId: 1 });
    fireEvent.pointerUp(card, { clientX: 260, pointerId: 1 });

    expect(onSwipe).toHaveBeenCalledTimes(1);
    expect(onSwipe).toHaveBeenCalledWith('like');
  });

  it('NUNCA dispara onSwipe ante pointercancel aunque el arrastre supere el umbral y restablece el estado', () => {
    const onSwipe = vi.fn();
    const { container } = render(
      <SwipeCard profile={baseProfile} onSwipe={onSwipe} />
    );

    const card = container.firstElementChild as HTMLElement;
    expect(card).toBeTruthy();

    fireEvent.pointerDown(card, { clientX: 100, pointerId: 2 });
    fireEvent.pointerMove(card, { clientX: 300, pointerId: 2 });
    fireEvent.pointerCancel(card, { clientX: 300, pointerId: 2 });

    expect(onSwipe).not.toHaveBeenCalled();
    expect(card.style.transform).toContain('translate3d(0px');
  });

  it('oculta seeking_disciplines en modo Explorar (isPreview=false) y los muestra solo en vista previa propia', () => {
    const { queryByText, rerender } = render(
      <SwipeCard profile={baseProfile} isPreview={false} />
    );

    expect(queryByText(/Qué busca/i)).not.toBeInTheDocument();

    rerender(<SwipeCard profile={baseProfile} isPreview={true} />);
    expect(queryByText(/Qué busca/i)).toBeInTheDocument();
  });

  it('muestra "España" cuando distance_km es null (perfil sin coordenadas en modo Toda España)', () => {
    const profileNoCity: DiscoveryFeedItem = {
      ...baseProfile,
      city_id: null,
      city_name: null,
      province: null,
      distance_km: null,
    };

    const { getByText } = render(<SwipeCard profile={profileNoCity} />);
    expect(getByText('España')).toBeInTheDocument();
  });

  it('no duplica la sección legacy "Géneros musicales" cuando existen disciplines_profile estructuradas', () => {
    const { queryByText, getByText } = render(
      <SwipeCard profile={baseProfile} />
    );

    expect(getByText('Guitarra')).toBeInTheDocument();
    expect(queryByText('Géneros musicales')).not.toBeInTheDocument();
  });
});
