import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import {
  GothicFrameVariant,
  buildAdQuadratumPath,
  buildGothicEscociaPanelPath,
  buildNavetaPath,
  buildOgiveCardPath,
  buildVesicaPath,
} from '../lib/gothicGeometry';
import { GothicFrame } from '../components/GothicFrame';
import { GothicSegmentedControl } from '../components/GothicPrimitives';

describe('Fase 1 — Sistema visual Gótico Digital × StraikFail', () => {
  describe('Estilos globales, paleta CSS y tipografía', () => {
    it('configura las fuentes Cormorant Garamond y Nunito en index.html y todas las variables CSS en src/index.css', () => {
      const rootDir = process.cwd();
      const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
      const indexCss = fs.readFileSync(
        path.join(rootDir, 'src/index.css'),
        'utf8'
      );

      expect(indexHtml).toContain('Cormorant+Garamond:wght@500;600;700');
      expect(indexHtml).toContain('Nunito:wght@400;600;700');

      const requiredTokens = [
        '--font-display',
        '--font-ui',
        '--bg-primary: #0F0F13',
        '--bg-surface: #1A1A24',
        '--bg-cell-inactive: #0B0B0F',
        '--bg-media: #14141C',
        '--bg-wildcard: #151824',
        '--bg-hover: #20202C',
        '--border-subtle: #2A2A35',
        '--accent-cyan: #00E5FF',
        '--accent-pink: #FF007F',
        '--accent-violet: #A78BFA',
        '--text-primary: #FFFFFF',
        '--text-secondary: #8B8B99',
        '--text-tertiary-1: #E5E5F0',
        '--text-tertiary-2: #D1D1DC',
        '--text-tertiary-3: #B8B8C7',
        '--status-online: #34D399',
        '--status-online-text: #6EE7B7',
        '--status-online-bg: rgba(16, 185, 129, 0.15)',
        '--status-online-glow: rgba(52, 211, 153, 0.85)',
        '--status-danger-bg: #DC2626',
        '--status-danger-border: #EF4444',
        '--status-danger-text: #F87171',
        '--glow-cyan-soft: 0 0 12px rgba(0, 229, 255, 0.20)',
        '--glow-cyan-strong: 0 0 22px rgba(0, 229, 255, 0.65)',
        '--glow-pink-soft: 0 0 12px rgba(255, 0, 127, 0.22)',
        '--glow-pink-strong: 0 0 22px rgba(255, 0, 127, 0.55)',
        '--modal-backdrop: rgba(15, 15, 19, 0.92)',
      ];

      for (const token of requiredTokens) {
        expect(indexCss).toContain(token);
      }
      expect(indexCss).toContain('background-image: none;');
    });
  });

  describe('Módulo matemático gothicGeometry.ts', () => {
    const assertValidSvgPath = (d: string) => {
      expect(d.startsWith('M ')).toBe(true);
      expect(d.endsWith(' Z')).toBe(true);
      expect(d).not.toContain('NaN');
      expect(d).not.toContain('Infinity');
    };

    it('genera trazados SVG válidos y exactos para las 5 primitivas geométricas', () => {
      assertValidSvgPath(buildNavetaPath(220, 48, 22, 3, 1));
      assertValidSvgPath(buildAdQuadratumPath(64, 1));
      assertValidSvgPath(buildVesicaPath(64, 1));
      assertValidSvgPath(buildGothicEscociaPanelPath(360, 240, 16, 3, 3, 1));
      assertValidSvgPath(buildOgiveCardPath(420, 560, 40, 14));
      assertValidSvgPath(buildOgiveCardPath(768, 520, 40, 14));
      assertValidSvgPath(buildOgiveCardPath(1280, 640, 40, 14));
    });

    it('calcula arcos geométricos correctos en buildVesicaPath y buildAdQuadratumPath', () => {
      const vesica = buildVesicaPath(100, 0);
      expect(vesica).toMatch(/^M 50\.00 0\.00 A \d+\.\d{2} \d+\.\d{2} 0 0 1 50\.00 100\.00 A /);

      const adq = buildAdQuadratumPath(100, 0);
      expect(adq).toMatch(/^M 50\.00 0\.00 A 70\.71 70\.71 0 0 1 100\.00 50\.00 /);
    });
  });

  describe('Componente vectorial GothicFrame', () => {
    let resizeCallbacks: Array<ResizeObserverCallback> = [];
    const OriginalResizeObserver = globalThis.ResizeObserver;

    beforeEach(() => {
      resizeCallbacks = [];
      class MockResizeObserver {
        callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
          resizeCallbacks.push(callback);
        }
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      }
      globalThis.ResizeObserver =
        MockResizeObserver as unknown as typeof ResizeObserver;
    });

    afterEach(() => {
      cleanup();
      globalThis.ResizeObserver = OriginalResizeObserver;
    });

    const triggerResize = (width: number, height: number) => {
      act(() => {
        for (const cb of resizeCallbacks) {
          cb(
            [
              {
                contentRect: {
                  width,
                  height,
                  top: 0,
                  left: 0,
                  right: width,
                  bottom: height,
                  x: 0,
                  y: 0,
                  toJSON: () => ({}),
                },
                borderBoxSize: [{ inlineSize: width, blockSize: height }],
              } as unknown as ResizeObserverEntry,
            ],
            {} as ResizeObserver
          );
        }
      });
    };

    const allVariants: GothicFrameVariant[] = [
      'naveta',
      'adQuadratum',
      'vesica',
      'escociaPanel',
      'ogiveCard',
    ];

    it.each(allVariants)(
      'mide el contenedor con ResizeObserver y renderiza la variante "%s" sin preserveAspectRatio="none" ni scale()',
      (variant) => {
        const { container } = render(
          <GothicFrame variant={variant} stroke="#00E5FF">
            <span>Contenido {variant}</span>
          </GothicFrame>
        );

        triggerResize(240, 120);

        const svg = container.querySelector('svg');
        expect(svg).not.toBeNull();
        expect(svg?.getAttribute('width')).toBe('240');
        expect(svg?.getAttribute('height')).toBe('120');
        expect(svg?.getAttribute('viewBox')).toBe('0 0 240 120');
        expect(svg?.getAttribute('preserveAspectRatio')).toBeNull();
        expect(svg?.className.baseVal).toContain('absolute');
        expect(svg?.className.baseVal).toContain('inset-0');
        expect(svg?.className.baseVal).toContain('pointer-events-none');

        const pathEl = svg?.querySelector('path');
        expect(pathEl).not.toBeNull();
        const d = pathEl?.getAttribute('d') ?? '';
        expect(d.startsWith('M ')).toBe(true);
        expect(d).not.toContain('NaN');
        expect(pathEl?.getAttribute('transform') ?? '').not.toContain('scale(');
      }
    );

    it('genera un <clipPath> SVG real cuando clipContent={true} para recortar imágenes o avatares', () => {
      const { container } = render(
        <GothicFrame variant="ogiveCard" clipContent stroke="#00E5FF">
          <img src="https://example.com/avatar.jpg" alt="Avatar" />
        </GothicFrame>
      );

      triggerResize(320, 440);

      const clipPath = container.querySelector('clipPath');
      expect(clipPath).not.toBeNull();
      const clipId = clipPath?.getAttribute('id');
      expect(clipId).toBeTruthy();

      const img = container.querySelector('img');
      expect(img?.parentElement?.style.clipPath).toMatch(
        new RegExp(`^url\\(["']?#${clipId}["']?\\)$`)
      );
    });
  });

  describe('Fase 2 — Auditoría global de migración y primitivas concéntricas', () => {
    const collectSourceFiles = (dir: string, acc: string[] = []): string[] => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          collectSourceFiles(full, acc);
        } else if (/\.(tsx|ts|css)$/.test(entry.name)) {
          acc.push(full);
        }
      }
      return acc;
    };

    it('elimina todas las clases rounded-* y border-radius en toda la aplicación', () => {
      const srcDir = path.join(process.cwd(), 'src');
      const files = collectSourceFiles(srcDir);
      const offenders: string[] = [];

      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        if (/\brounded(-|\b)/.test(content) || /\bborder-radius\s*:/.test(content)) {
          offenders.push(path.relative(process.cwd(), file));
        }
      }

      expect(offenders).toEqual([]);
    });

    it('mantiene los contrastes obligatorios sobre #00E5FF (#0F0F13), #FF007F (#FFFFFF) y el backdrop modal', () => {
      const rootDir = process.cwd();
      const primitives = fs.readFileSync(
        path.join(rootDir, 'src/components/GothicPrimitives.tsx'),
        'utf8'
      );
      const indexCss = fs.readFileSync(
        path.join(rootDir, 'src/index.css'),
        'utf8'
      );

      // Contraste botón primario (#00E5FF -> #0F0F13) y destructivo (#FF007F -> #FFFFFF)
      expect(primitives).toContain("fill: 'var(--accent-cyan)'");
      expect(primitives).toContain("text: 'text-[#0F0F13]'");
      expect(primitives).toContain("fill: 'var(--accent-pink)'");
      expect(primitives).toContain("text: 'text-white'");

      // Acoplamiento concéntrico (p=3.5px en segmentados y p=3px en switches)
      expect(primitives).toContain('insetPadding = 3.5');
      expect(primitives).toContain('const p = 3;');
      expect(primitives).toContain('buildAdQuadratumPath(size, 4)');
      expect(primitives).toContain('buildVesicaPath(size, 4)');
      expect(primitives).toContain('buildAdQuadratumPath(8, 0.6)');

      // Superposición de modales y curva seca 180ms
      expect(indexCss).toContain('.gothic-modal-backdrop');
      expect(indexCss).toContain('backdrop-filter: blur(4px)');
      expect(indexCss).toContain('180ms cubic-bezier(0.22, 1, 0.36, 1)');
    });
  });

  describe('Fase 3 — Estabilización de geometría, zonas seguras y controles concéntricos', () => {
    it('protege las 5 primitivas matemáticas frente a dimensiones nulas, negativas o no finitas sin emitir NaN', () => {
      const invalidCases: Array<[number, number]> = [
        [0, 0],
        [-20, 48],
        [200, 0],
        [Number.NaN, 64],
        [Number.POSITIVE_INFINITY, 64],
      ];

      for (const [w, h] of invalidCases) {
        expect(buildNavetaPath(w, h, 14, 2, 1)).toBe('');
        expect(buildGothicEscociaPanelPath(w, h, 12, 2, 2, 1)).toBe('');
        expect(buildOgiveCardPath(w, h, 40, 14)).toBe('');
      }

      for (const size of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(buildAdQuadratumPath(size, 1)).toBe('');
        expect(buildVesicaPath(size, 1)).toBe('');
      }

      // Dimensiones mínimas / inset superior a la mitad del tamaño devuelven cadena vacía segura
      expect(buildNavetaPath(10, 10, 4, 1, 6)).toBe('');
      expect(buildAdQuadratumPath(10, 6)).toBe('');
      expect(buildVesicaPath(10, 6)).toBe('');
      expect(buildGothicEscociaPanelPath(12, 12, 4, 1, 1, 7)).toBe('');
      expect(buildOgiveCardPath(4, 4, 40, 14)).toBe('');
    });

    it('acota la altura del arco ojival a <= 40px en escritorio y tablet y aplica pt-[56px] en GothicFrame ogiveCard', () => {
      for (const [w, h] of [
        [768, 540],
        [1024, 620],
        [1280, 260],
      ]) {
        const d = buildOgiveCardPath(w, h, 40, 14);
        const match = d.match(
          /^M \d+\.\d{2} 1 A \d+\.\d{2} \d+\.\d{2} 0 0 1 (\d+\.\d{2}) (\d+\.\d{2}) /
        );
        expect(match).not.toBeNull();
        const springY = Number(match?.[2]);
        expect(springY).toBeLessThanOrEqual(41);
      }

      const { container } = render(
        <GothicFrame variant="ogiveCard" contentClassName="p-6">
          <h2>Cabecera segura</h2>
        </GothicFrame>
      );

      const inner = container.firstElementChild?.querySelector('div');
      expect(inner?.className).toContain('pt-[56px]');
      cleanup();
    });

    it('usa un contenedor interno <span> válido y min-w-0 cuando GothicFrame se renderiza como as="span"', () => {
      const { container } = render(
        <GothicFrame as="span" variant="naveta" tip={7} stroke="#00E5FF">
          Etiqueta segura
        </GothicFrame>
      );

      const outerSpan = container.firstElementChild;
      expect(outerSpan?.tagName).toBe('SPAN');
      expect(outerSpan?.querySelector('div')).toBeNull();

      const innerSpan = outerSpan?.querySelector('span');
      expect(innerSpan).not.toBeNull();
      expect(innerSpan?.className).toContain('min-w-0');
      expect(innerSpan?.className).toContain('z-10');
    });

    it('alinea la pastilla concéntrica de GothicSegmentedControl según el ancho y offset real de cada opción', () => {
      const OriginalResizeObserver = globalThis.ResizeObserver;
      let observerCb: ResizeObserverCallback | null = null;
      class MockResizeObserver {
        constructor(cb: ResizeObserverCallback) {
          observerCb = cb;
        }
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      }
      globalThis.ResizeObserver =
        MockResizeObserver as unknown as typeof ResizeObserver;

      try {
        const { container } = render(
          <GothicSegmentedControl
            value="all"
            onChange={() => {}}
            ariaLabel="Modo de descubrimiento"
            options={[
              { value: 'matching', label: 'Según mis intereses' },
              { value: 'all', label: 'Ver a todo el mundo' },
            ]}
          />
        );

        const buttons = Array.from(container.querySelectorAll('button'));
        expect(buttons).toHaveLength(2);

        // Simulamos anchos distintos reales de cada etiqueta
        Object.defineProperty(buttons[0], 'offsetLeft', { value: 4, configurable: true });
        Object.defineProperty(buttons[0], 'offsetWidth', { value: 160, configurable: true });
        Object.defineProperty(buttons[1], 'offsetLeft', { value: 164, configurable: true });
        Object.defineProperty(buttons[1], 'offsetWidth', { value: 196, configurable: true });

        const root = container.firstElementChild as HTMLElement;
        vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
          width: 364,
          height: 44,
          top: 0,
          left: 0,
          right: 364,
          bottom: 44,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect);

        act(() => {
          observerCb?.([], {} as ResizeObserver);
        });

        const svgs = Array.from(container.querySelectorAll('svg'));
        expect(svgs).toHaveLength(2);
        const sliderSvg = svgs[1];
        // offsetLeft (164) - insetPadding (3.5) = 160.5px; width = 196 + 7 = 203
        expect(sliderSvg.getAttribute('width')).toBe('203');
        expect(sliderSvg.style.transform).toBe('translateX(160.5px)');
      } finally {
        cleanup();
        globalThis.ResizeObserver = OriginalResizeObserver;
      }
    });

    it('unifica centralizadamente todos los campos de formulario, placeholders, estados y autofill en modo oscuro', () => {
      const rootDir = process.cwd();
      const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
      const indexCss = fs.readFileSync(
        path.join(rootDir, 'src/index.css'),
        'utf8'
      );

      expect(indexHtml).toContain('<meta name="color-scheme" content="dark" />');
      expect(indexCss).toContain('color-scheme: dark;');
      expect(indexCss).toContain('--bg-field: #0F0F13;');
      expect(indexCss).toContain('--placeholder-field: #8B8B99;');
      expect(indexCss).toContain('.gothic-field > .gothic-frame-svg > .gothic-frame-path');
      expect(indexCss).toContain('input:-webkit-autofill');
      expect(indexCss).toContain('input:autofill');
      expect(indexCss).toContain('box-shadow: 0 0 0 1000px var(--bg-field) inset !important;');
      expect(indexCss).toContain('-webkit-text-fill-color: var(--text-field) !important;');
    });
  });
});


