import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  GothicFrameVariant,
  buildAdQuadratumPath,
  buildGothicEscociaPanelPath,
  buildNavetaPath,
  buildOgiveCardPath,
  buildVesicaPath,
} from '../lib/gothicGeometry';

export type GothicGlowVariant =
  | 'none'
  | 'cyan-soft'
  | 'cyan-strong'
  | 'pink-soft'
  | 'pink-strong';

export type GothicFrameElement =
  | 'div'
  | 'section'
  | 'article'
  | 'span'
  | 'header'
  | 'aside'
  | 'button'
  | 'form'
  | 'label';

export interface GothicFrameProps
  extends Omit<React.HTMLAttributes<HTMLElement>, 'children' | 'onSubmit'> {
  variant: GothicFrameVariant;
  as?: GothicFrameElement;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  inset?: number;
  /** Trazo interior secundario opcional (doble filete gótico calculado geométricamente) */
  innerInset?: number;
  innerStroke?: string;
  innerStrokeWidth?: number;
  innerStrokeOpacity?: number;
  /** Corchetes angulares marcados en las puntas para variante terciaria/ornamental */
  ornamentalBrackets?: boolean;
  bracketStroke?: string;
  glow?: GothicGlowVariant;
  /** Activa <clipPath> SVG en unidades reales de usuario para recortar imágenes o avatares */
  clipContent?: boolean;
  /** Parámetros opcionales específicos por variante */
  tip?: number;
  sagita?: number;
  cornerRadius?: number;
  sagitaX?: number;
  sagitaY?: number;
  maxArchH?: number;
  contentClassName?: string;
  /** Atributos opcionales de botón o formulario */
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
  children?: React.ReactNode;
}

interface MeasuredBox {
  width: number;
  height: number;
}

const GLOW_FILTER_CLASS: Record<GothicGlowVariant, string> = {
  none: '',
  'cyan-soft': 'drop-shadow-[0_0_10px_rgba(0,229,255,0.22)]',
  'cyan-strong': 'drop-shadow-[0_0_18px_rgba(0,229,255,0.62)]',
  'pink-soft': 'drop-shadow-[0_0_10px_rgba(255,0,127,0.24)]',
  'pink-strong': 'drop-shadow-[0_0_18px_rgba(255,0,127,0.55)]',
};

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function computeVariantGeometry(
  variant: GothicFrameVariant,
  width: number,
  height: number,
  options: {
    inset: number;
    tip?: number;
    sagita?: number;
    cornerRadius?: number;
    sagitaX?: number;
    sagitaY?: number;
    maxArchH?: number;
  }
): { d: string; offsetX: number; offsetY: number; tipUsed: number; sagitaUsed: number } {
  const { inset, tip, sagita, cornerRadius, sagitaX, sagitaY, maxArchH } = options;

  switch (variant) {
    case 'naveta': {
      const resolvedTip = tip ?? Math.max(8, Math.min(height * 0.44, width * 0.2));
      const resolvedSagita =
        sagita ?? Math.max(1.5, Math.min(3.5, height * 0.06));
      return {
        d: buildNavetaPath(width, height, resolvedTip, resolvedSagita, inset),
        offsetX: 0,
        offsetY: 0,
        tipUsed: resolvedTip,
        sagitaUsed: resolvedSagita,
      };
    }
    case 'adQuadratum': {
      const size = Math.min(width, height);
      return {
        d: buildAdQuadratumPath(size, inset),
        offsetX: (width - size) / 2,
        offsetY: (height - size) / 2,
        tipUsed: 0,
        sagitaUsed: 0,
      };
    }
    case 'vesica': {
      const size = Math.min(width, height);
      return {
        d: buildVesicaPath(size, inset),
        offsetX: (width - size) / 2,
        offsetY: (height - size) / 2,
        tipUsed: 0,
        sagitaUsed: 0,
      };
    }
    case 'escociaPanel': {
      return {
        d: buildGothicEscociaPanelPath(
          width,
          height,
          cornerRadius ?? 16,
          sagitaX ?? 3,
          sagitaY ?? 3,
          inset
        ),
        offsetX: 0,
        offsetY: 0,
        tipUsed: 0,
        sagitaUsed: 0,
      };
    }
    case 'ogiveCard': {
      return {
        d: buildOgiveCardPath(width, height, maxArchH ?? 40, cornerRadius ?? 14),
        offsetX: 0,
        offsetY: 0,
        tipUsed: 0,
        sagitaUsed: 0,
      };
    }
  }
}

export const GothicFrame: React.FC<GothicFrameProps> = ({
  variant,
  as = 'div',
  fill,
  stroke = 'var(--border-subtle)',
  strokeWidth = 1.25,
  inset = 1,
  innerInset,
  innerStroke,
  innerStrokeWidth = 0.75,
  innerStrokeOpacity = 0.45,
  ornamentalBrackets = false,
  bracketStroke = 'var(--accent-cyan)',
  glow = 'none',
  clipContent = false,
  tip,
  sagita,
  cornerRadius,
  sagitaX,
  sagitaY,
  maxArchH,
  className = '',
  contentClassName = '',
  children,
  ...rest
}) => {
  const containerRef = useRef<HTMLElement | null>(null);
  const [box, setBox] = useState<MeasuredBox>({ width: 0, height: 0 });
  const rawId = useId();
  const clipPathId = `gothic-clip-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  useIsomorphicLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    const updateSize = (nextW: number, nextH: number) => {
      if (cancelled || !Number.isFinite(nextW) || !Number.isFinite(nextH)) return;
      const width = Math.max(0, Math.round(nextW * 2) / 2);
      const height = Math.max(0, Math.round(nextH * 2) / 2);
      setBox((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { width, height }
      );
    };

    const measureNow = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        updateSize(rect.width, rect.height);
      }
    };

    measureNow();

    let rafId: number | null = null;
    if (typeof requestAnimationFrame !== 'undefined') {
      rafId = requestAnimationFrame(() => {
        if (!cancelled) measureNow();
      });
    }

    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (fonts?.ready && typeof fonts.ready.then === 'function') {
      fonts.ready.then(() => {
        if (!cancelled) measureNow();
      });
    }

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const borderBox = Array.isArray(entry.borderBoxSize)
          ? entry.borderBoxSize[0]
          : entry.borderBoxSize;
        if (borderBox && borderBox.inlineSize > 0 && borderBox.blockSize > 0) {
          updateSize(borderBox.inlineSize, borderBox.blockSize);
        } else {
          updateSize(entry.contentRect.width, entry.contentRect.height);
        }
      });

      observer.observe(el);
    }

    return () => {
      cancelled = true;
      if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
      observer?.disconnect();
    };
  }, []);

  const hasValidSize = box.width > 2 && box.height > 2;

  const primaryGeometry = useMemo(() => {
    if (!hasValidSize) return null;
    return computeVariantGeometry(variant, box.width, box.height, {
      inset,
      tip,
      sagita,
      cornerRadius,
      sagitaX,
      sagitaY,
      maxArchH,
    });
  }, [
    hasValidSize,
    variant,
    box.width,
    box.height,
    inset,
    tip,
    sagita,
    cornerRadius,
    sagitaX,
    sagitaY,
    maxArchH,
  ]);

  const innerGeometry = useMemo(() => {
    if (!hasValidSize || !innerInset || innerInset <= 0) return null;
    if (variant === 'ogiveCard') return null;
    const totalInset = inset + innerInset;
    if (box.width <= totalInset * 2 + 4 || box.height <= totalInset * 2 + 4) {
      return null;
    }
    return computeVariantGeometry(variant, box.width, box.height, {
      inset: totalInset,
      tip,
      sagita,
      cornerRadius:
        cornerRadius !== undefined
          ? Math.max(4, cornerRadius - innerInset * 0.6)
          : undefined,
      sagitaX,
      sagitaY,
      maxArchH,
    });
  }, [
    hasValidSize,
    variant,
    box.width,
    box.height,
    inset,
    innerInset,
    tip,
    sagita,
    cornerRadius,
    sagitaX,
    sagitaY,
    maxArchH,
  ]);

  const bracketsPath = useMemo(() => {
    if (!ornamentalBrackets || !hasValidSize || !primaryGeometry || variant !== 'naveta') {
      return null;
    }
    const yMid = box.height / 2;
    const x0 = inset;
    const x1 = box.width - inset;
    const bLen = Math.min(10, Math.max(6, primaryGeometry.tipUsed * 0.65));
    const yTop = Math.max(inset + 2, yMid - box.height * 0.34);
    const yBot = Math.min(box.height - inset - 2, yMid + box.height * 0.34);

    return [
      `M ${(x0 + bLen).toFixed(2)} ${yTop.toFixed(2)} L ${x0.toFixed(2)} ${yMid.toFixed(2)} L ${(x0 + bLen).toFixed(2)} ${yBot.toFixed(2)}`,
      `M ${(x1 - bLen).toFixed(2)} ${yTop.toFixed(2)} L ${x1.toFixed(2)} ${yMid.toFixed(2)} L ${(x1 - bLen).toFixed(2)} ${yBot.toFixed(2)}`,
    ].join(' ');
  }, [ornamentalBrackets, hasValidSize, primaryGeometry, variant, box.width, box.height, inset]);

  const resolvedFill = fill ?? (clipContent ? 'none' : 'var(--bg-surface)');
  const resolvedInnerStroke = innerStroke ?? stroke;
  const glowClass = GLOW_FILTER_CLASS[glow];

  const translateAttr =
    primaryGeometry &&
    (primaryGeometry.offsetX !== 0 || primaryGeometry.offsetY !== 0)
      ? `translate(${primaryGeometry.offsetX.toFixed(2)}, ${primaryGeometry.offsetY.toFixed(2)})`
      : undefined;

  const innerTranslateAttr =
    innerGeometry &&
    (innerGeometry.offsetX !== 0 || innerGeometry.offsetY !== 0)
      ? `translate(${innerGeometry.offsetX.toFixed(2)}, ${innerGeometry.offsetY.toFixed(2)})`
      : undefined;

  const hasDrawablePath = Boolean(hasValidSize && primaryGeometry && primaryGeometry.d.length > 0);
  const hasInnerPath = Boolean(innerGeometry && innerGeometry.d.length > 0);

  const svgOverlay = hasDrawablePath && primaryGeometry && (
    <svg
      width={box.width}
      height={box.height}
      viewBox={`0 0 ${box.width} ${box.height}`}
      aria-hidden="true"
      className={`gothic-frame-svg absolute inset-0 pointer-events-none overflow-visible ${
        clipContent ? 'z-20' : 'z-0'
      } ${glowClass}`}
    >
      {clipContent && (
        <defs>
          <clipPath id={clipPathId} clipPathUnits="userSpaceOnUse">
            <path d={primaryGeometry.d} transform={translateAttr} />
          </clipPath>
        </defs>
      )}
      <path
        d={primaryGeometry.d}
        transform={translateAttr}
        fill={clipContent ? 'none' : resolvedFill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        className="gothic-frame-path"
      />
      {hasInnerPath && innerGeometry && (
        <path
          d={innerGeometry.d}
          transform={innerTranslateAttr}
          fill="none"
          stroke={resolvedInnerStroke}
          strokeWidth={innerStrokeWidth}
          strokeOpacity={innerStrokeOpacity}
          strokeLinejoin="round"
        />
      )}
      {bracketsPath && (
        <path
          d={bracketsPath}
          fill="none"
          stroke={bracketStroke}
          strokeWidth={1.75}
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      )}
    </svg>
  );

  const Tag = as as React.ElementType;
  const InnerTag = (as === 'span' ? 'span' : 'div') as React.ElementType;
  const hasExplicitSafeOgiveTopPadding =
    /\bpt-(?:1[4-9]|[2-9]\d|\[(?:5[6-9]|[6-9]\d|\d{3,})px\])\b/.test(
      contentClassName
    );
  const ogiveSafeTopClass =
    variant === 'ogiveCard' && !clipContent && !hasExplicitSafeOgiveTopPadding
      ? 'pt-[56px]'
      : '';

  return (
    <Tag
      ref={containerRef}
      className={`relative ${className}`.trim()}
      {...rest}
    >
      {!clipContent && svgOverlay}
      <InnerTag
        className={`relative min-w-0 ${clipContent ? 'z-10 w-full h-full' : 'z-10'} ${contentClassName} ${ogiveSafeTopClass}`.trim()}
        style={
          clipContent && hasDrawablePath
            ? { clipPath: `url(#${clipPathId})` }
            : undefined
        }
      >
        {children}
      </InnerTag>
      {clipContent && svgOverlay}
    </Tag>
  );
};
