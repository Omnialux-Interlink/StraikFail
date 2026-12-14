import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  buildAdQuadratumPath,
  buildNavetaPath,
  buildVesicaPath,
} from '../lib/gothicGeometry';
import { GothicFrame, GothicGlowVariant } from './GothicFrame';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

// ============================================================================
// 1. BOTÓN HORIZONTAL NAVETA (Primario / Secundario / Terciario / Pass / Peligro)
// ============================================================================
export type GothicButtonVariant =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'destructive'
  | 'danger'
  | 'surface-cyan'
  | 'surface-pink';

export interface GothicButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onSubmit'> {
  variant?: GothicButtonVariant;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  glow?: GothicGlowVariant;
  fullWidth?: boolean;
  contentClassName?: string;
}

const BUTTON_SIZE_CONFIG: Record<
  NonNullable<GothicButtonProps['size']>,
  { classes: string; tip: number; sagita: number }
> = {
  xs: { classes: 'min-h-[34px] px-[22px] py-1 text-[11px] font-bold', tip: 10, sagita: 1.75 },
  sm: { classes: 'min-h-[38px] px-[24px] py-1.5 text-xs font-bold', tip: 11, sagita: 2 },
  md: { classes: 'min-h-[44px] px-[26px] py-2.5 text-xs font-bold', tip: 13, sagita: 2.25 },
  lg: { classes: 'min-h-[48px] px-[28px] py-3 text-sm font-bold', tip: 15, sagita: 2.5 },
};

export const GothicButton: React.FC<GothicButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  glow,
  fullWidth = false,
  className = '',
  contentClassName = '',
  type = 'button',
  disabled = false,
  children,
  ...rest
}) => {
  const config = (() => {
    switch (variant) {
      case 'primary':
        return {
          fill: 'var(--accent-cyan)',
          stroke: 'var(--accent-cyan)',
          text: 'text-[#0F0F13]',
          hoverClass: 'gothic-btn-primary',
          defaultGlow: 'cyan-soft' as GothicGlowVariant,
          ornamental: false,
        };
      case 'secondary':
        return {
          fill: 'var(--bg-surface)',
          stroke: 'var(--border-subtle)',
          text: 'text-white',
          hoverClass: 'gothic-btn-secondary',
          defaultGlow: 'none' as GothicGlowVariant,
          ornamental: false,
        };
      case 'tertiary':
        return {
          fill: 'transparent',
          stroke: 'var(--border-subtle)',
          text: 'text-[#E5E5F0] hover:text-[#00E5FF]',
          hoverClass: 'gothic-btn-tertiary',
          defaultGlow: 'none' as GothicGlowVariant,
          ornamental: true,
        };
      case 'destructive':
        return {
          fill: 'var(--accent-pink)',
          stroke: 'var(--accent-pink)',
          text: 'text-white',
          hoverClass: 'gothic-btn-destructive',
          defaultGlow: 'pink-soft' as GothicGlowVariant,
          ornamental: false,
        };
      case 'danger':
        return {
          fill: 'var(--status-danger-bg)',
          stroke: 'var(--status-danger-border)',
          text: 'text-white',
          hoverClass: 'gothic-btn-danger',
          defaultGlow: 'none' as GothicGlowVariant,
          ornamental: false,
        };
      case 'surface-cyan':
        return {
          fill: 'var(--bg-primary)',
          stroke: 'var(--accent-cyan)',
          text: 'text-[#00E5FF] hover:text-[#00E5FF]',
          hoverClass: 'gothic-btn-secondary',
          defaultGlow: 'cyan-soft' as GothicGlowVariant,
          ornamental: false,
        };
      case 'surface-pink':
        return {
          fill: 'var(--bg-surface)',
          stroke: 'var(--accent-pink)',
          text: 'text-white hover:text-white',
          hoverClass: 'gothic-btn-destructive',
          defaultGlow: 'pink-soft' as GothicGlowVariant,
          ornamental: false,
        };
    }
  })();

  const sizeCfg = BUTTON_SIZE_CONFIG[size];

  return (
    <GothicFrame
      as="button"
      type={type}
      disabled={disabled}
      variant="naveta"
      tip={sizeCfg.tip}
      sagita={sizeCfg.sagita}
      fill={config.fill}
      stroke={config.stroke}
      strokeWidth={1.25}
      ornamentalBrackets={config.ornamental}
      bracketStroke="var(--accent-cyan)"
      glow={glow ?? config.defaultGlow}
      className={`gothic-interactive gothic-transition inline-flex items-center justify-center whitespace-nowrap select-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#00E5FF] focus-visible:outline-offset-2 ${
        fullWidth ? 'w-full' : ''
      } ${config.hoverClass} ${config.text} ${className}`.trim()}
      contentClassName={`flex items-center justify-center gap-2 w-full leading-none ${sizeCfg.classes} ${contentClassName}`.trim()}
      {...rest}
    >
      {children}
    </GothicFrame>
  );
};

// ============================================================================
// 2. BOTÓN DE ICONO 1:1 (AD QUADRATUM)
// ============================================================================
export interface GothicIconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onSubmit'> {
  tone?: 'default' | 'cyan' | 'pink' | 'danger' | 'primary';
  size?: 'sm' | 'md' | 'lg';
}

const ICON_BTN_SIZES: Record<NonNullable<GothicIconButtonProps['size']>, string> = {
  sm: 'w-9 h-9',
  md: 'w-10 h-10',
  lg: 'w-12 h-12',
};

export const GothicIconButton: React.FC<GothicIconButtonProps> = ({
  tone = 'default',
  size = 'md',
  className = '',
  type = 'button',
  disabled = false,
  children,
  ...rest
}) => {
  const toneConfig = (() => {
    switch (tone) {
      case 'primary':
        return {
          fill: 'var(--accent-cyan)',
          stroke: 'var(--accent-cyan)',
          text: 'text-[#0F0F13]',
          hoverClass: 'gothic-btn-primary',
        };
      case 'cyan':
        return {
          fill: 'var(--bg-primary)',
          stroke: 'var(--accent-cyan)',
          text: 'text-[#00E5FF]',
          hoverClass: 'gothic-btn-secondary',
        };
      case 'pink':
        return {
          fill: 'var(--bg-primary)',
          stroke: 'var(--accent-pink)',
          text: 'text-[#FF007F]',
          hoverClass: 'gothic-btn-destructive',
        };
      case 'danger':
        return {
          fill: 'var(--status-danger-bg)',
          stroke: 'var(--status-danger-border)',
          text: 'text-white',
          hoverClass: 'gothic-btn-danger',
        };
      default:
        return {
          fill: 'var(--bg-primary)',
          stroke: 'var(--border-subtle)',
          text: 'text-[#8B8B99] hover:text-white',
          hoverClass: 'gothic-btn-secondary',
        };
    }
  })();

  return (
    <GothicFrame
      as="button"
      type={type}
      disabled={disabled}
      variant="adQuadratum"
      fill={toneConfig.fill}
      stroke={toneConfig.stroke}
      strokeWidth={1.25}
      className={`gothic-interactive gothic-transition inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#00E5FF] ${ICON_BTN_SIZES[size]} ${toneConfig.hoverClass} ${toneConfig.text} ${className}`.trim()}
      contentClassName="flex items-center justify-center w-full h-full p-[18%] leading-none"
      {...rest}
    >
      {children}
    </GothicFrame>
  );
};

// ============================================================================
// 3. SELECTOR SEGMENTADO CONCÉNTRICO (NAVETA EXTERIOR inset=0 + PÍLDORA inset=3.5)
// ============================================================================
export interface GothicSegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  accent?: 'cyan' | 'pink';
}

export interface GothicSegmentedControlProps<T extends string> {
  options: readonly GothicSegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
  insetPadding?: number;
  isTablist?: boolean;
}

export function GothicSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  insetPadding = 3.5,
  isTablist = false,
}: GothicSegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [activeRect, setActiveRect] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = Math.max(1, options.length);
  const p = insetPadding;

  useIsomorphicLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;

    const measure = () => {
      if (cancelled) return;
      const rect = el.getBoundingClientRect();
      const nextW = Math.max(0, Math.round(rect.width * 2) / 2);
      const nextH = Math.max(0, Math.round(rect.height * 2) / 2);
      if (nextW > 0 || nextH > 0) {
        setBox((prev) =>
          prev.width === nextW && prev.height === nextH
            ? prev
            : { width: nextW, height: nextH }
        );
      }

      const activeBtn = optionRefs.current[activeIndex];
      if (activeBtn) {
        const btnLeft = activeBtn.offsetLeft;
        const btnWidth = activeBtn.offsetWidth;
        if (btnWidth > 0) {
          const roundedLeft = Math.round(btnLeft * 2) / 2;
          const roundedWidth = Math.round(btnWidth * 2) / 2;
          setActiveRect((prev) =>
            prev.left === roundedLeft && prev.width === roundedWidth
              ? prev
              : { left: roundedLeft, width: roundedWidth }
          );
          return;
        }
      }

      if (nextW > p * 2 + 8) {
        const fallbackSlotW = (nextW - 2 * p) / count;
        const fallbackLeft = p + activeIndex * fallbackSlotW;
        setActiveRect((prev) =>
          prev.left === fallbackLeft && prev.width === fallbackSlotW
            ? prev
            : { left: fallbackLeft, width: fallbackSlotW }
        );
      }
    };

    measure();

    let rafId: number | null = null;
    if (typeof requestAnimationFrame !== 'undefined') {
      rafId = requestAnimationFrame(measure);
    }

    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (fonts?.ready && typeof fonts.ready.then === 'function') {
      fonts.ready.then(measure);
    }

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(el);
      optionRefs.current.forEach((btn) => {
        if (btn) observer?.observe(btn);
      });
    }

    return () => {
      cancelled = true;
      if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
      observer?.disconnect();
    };
  }, [activeIndex, count, p, options]);

  const activeAccent = options[activeIndex]?.accent ?? 'cyan';
  const hasSize = box.width > p * 2 + 8 && box.height > p * 2 + 8;

  const geometry = useMemo(() => {
    if (!hasSize) return null;
    const tip = 10;
    const sagita = Math.max(1.5, Math.min(2.5, box.height * 0.06));
    const outerD = buildNavetaPath(box.width, box.height, tip, sagita, 0);
    const fallbackSlotW = (box.width - 2 * p) / count;
    const measuredW = activeRect.width > 0 ? activeRect.width : fallbackSlotW;
    const measuredLeft = activeRect.width > 0 ? activeRect.left : p + activeIndex * fallbackSlotW;
    const sliderBoxW = Math.min(box.width, measuredW + 2 * p);
    const sliderTranslateX = Math.max(0, Math.min(box.width - sliderBoxW, measuredLeft - p));
    const innerD = buildNavetaPath(sliderBoxW, box.height, tip, sagita, p);
    if (!outerD || !innerD) return null;
    return { outerD, innerD, sliderBoxW, sliderTranslateX };
  }, [hasSize, box.width, box.height, p, count, activeIndex, activeRect.left, activeRect.width]);

  const sliderFill =
    activeAccent === 'pink' ? 'var(--accent-pink)' : 'var(--accent-cyan)';
  const sliderGlow =
    activeAccent === 'pink'
      ? 'drop-shadow-[0_0_12px_rgba(255,0,127,0.45)]'
      : 'drop-shadow-[0_0_12px_rgba(0,229,255,0.45)]';

  return (
    <div
      ref={containerRef}
      role={isTablist ? 'tablist' : 'group'}
      aria-label={ariaLabel}
      className={`relative inline-flex items-stretch select-none min-h-[42px] max-w-full ${className}`.trim()}
      style={{ padding: `${p}px` }}
    >
      {hasSize && geometry && (
        <>
          {/* Pista exterior con buildNavetaPath(..., 0) */}
          <svg
            width={box.width}
            height={box.height}
            viewBox={`0 0 ${box.width} ${box.height}`}
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none z-0 overflow-visible"
          >
            <path
              d={geometry.outerD}
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              strokeWidth={1.25}
              strokeLinejoin="round"
            />
          </svg>

          {/* Deslizador concéntrico interior sincronizado con offsetLeft/offsetWidth reales */}
          <svg
            width={geometry.sliderBoxW}
            height={box.height}
            viewBox={`0 0 ${geometry.sliderBoxW} ${box.height}`}
            aria-hidden="true"
            className={`absolute top-0 left-0 pointer-events-none z-[1] overflow-visible ${sliderGlow}`}
            style={{
              transform: `translateX(${geometry.sliderTranslateX.toFixed(2)}px)`,
              transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <path
              d={geometry.innerD}
              fill={sliderFill}
              stroke={sliderFill}
              strokeWidth={1}
              strokeLinejoin="round"
            />
          </svg>
        </>
      )}

      {options.map((opt, idx) => {
        const isActive = opt.value === value;
        const optAccent = opt.accent ?? 'cyan';
        const activeTextClass =
          optAccent === 'pink' ? 'text-white' : 'text-[#0F0F13]';
        return (
          <button
            key={opt.value}
            ref={(node) => {
              optionRefs.current[idx] = node;
            }}
            type="button"
            role={isTablist ? 'tab' : undefined}
            aria-selected={isTablist ? isActive : undefined}
            aria-pressed={!isTablist ? isActive : undefined}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 flex-auto min-h-[34px] px-[22px] py-1 text-xs font-bold leading-none whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer gothic-transition transition-colors focus-visible:outline-2 focus-visible:outline-[#00E5FF] ${
              isActive ? activeTextClass : 'text-[#8B8B99] hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// ============================================================================
// 4. INTERRUPTOR CONCÉNTRICO (NAVETA EXTERIOR inset=0 + PULGAR inset=3)
// ============================================================================
export interface GothicSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

export const GothicSwitch: React.FC<GothicSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
  className = '',
}) => {
  const width = 54;
  const height = 28;
  const p = 3;
  const tip = 10;
  const sagita = 2;
  const slotW = (width - 2 * p) / 2;
  const thumbBoxW = slotW + 2 * p;

  const outerD = useMemo(
    () => buildNavetaPath(width, height, tip, sagita, 0),
    []
  );
  const thumbD = useMemo(
    () => buildNavetaPath(thumbBoxW, height, tip, sagita, p),
    [thumbBoxW]
  );

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex items-center justify-center leading-none align-middle shrink-0 cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#00E5FF] ${className}`.trim()}
      style={{ width, height }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none overflow-visible"
      >
        <path
          d={outerD}
          fill={checked ? 'rgba(0, 229, 255, 0.16)' : 'var(--bg-primary)'}
          stroke={checked ? 'var(--accent-cyan)' : 'var(--border-subtle)'}
          strokeWidth={1.25}
        />
      </svg>
      <svg
        width={thumbBoxW}
        height={height}
        viewBox={`0 0 ${thumbBoxW} ${height}`}
        aria-hidden="true"
        className="absolute top-0 left-0 pointer-events-none overflow-visible"
        style={{
          transform: `translateX(${checked ? slotW : 0}px)`,
          transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <path
          d={thumbD}
          fill={checked ? 'var(--accent-cyan)' : 'var(--text-secondary)'}
        />
      </svg>
    </button>
  );
};

// ============================================================================
// 5. CHECKBOX (AD QUADRATUM) Y RADIO (VESICA) CON CURVA CONCÉNTRICA inset=4px
// ============================================================================
export interface GothicCheckboxProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  size?: number;
  ariaLabel?: string;
  decorative?: boolean;
  className?: string;
}

export const GothicCheckbox: React.FC<GothicCheckboxProps> = ({
  checked,
  onChange,
  size = 20,
  ariaLabel,
  decorative = false,
  className = '',
}) => {
  const outerD = useMemo(() => buildAdQuadratumPath(size, 1), [size]);
  const innerD = useMemo(() => buildAdQuadratumPath(size, 4), [size]);

  const svg = (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="shrink-0 overflow-visible"
    >
      <path
        d={outerD}
        fill={checked ? 'rgba(0, 229, 255, 0.12)' : 'var(--bg-primary)'}
        stroke={checked ? 'var(--accent-cyan)' : 'var(--border-subtle)'}
        strokeWidth={1.25}
      />
      {checked && (
        <path
          d={innerD}
          fill="var(--accent-cyan)"
          stroke="var(--accent-cyan)"
          strokeWidth={0.75}
        />
      )}
    </svg>
  );

  if (decorative || !onChange) {
    return (
      <span
        className={`inline-flex items-center justify-center leading-none align-middle shrink-0 ${className}`.trim()}
      >
        {svg}
      </span>
    );
  }

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`inline-flex items-center justify-center leading-none align-middle cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00E5FF] ${className}`.trim()}
    >
      {svg}
    </button>
  );
};

export interface GothicRadioProps {
  checked: boolean;
  onChange?: () => void;
  size?: number;
  ariaLabel?: string;
  decorative?: boolean;
  className?: string;
}

export const GothicRadio: React.FC<GothicRadioProps> = ({
  checked,
  onChange,
  size = 22,
  ariaLabel,
  decorative = false,
  className = '',
}) => {
  const outerD = useMemo(() => buildVesicaPath(size, 1), [size]);
  const innerD = useMemo(() => buildVesicaPath(size, 4), [size]);

  const svg = (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="shrink-0 overflow-visible"
    >
      <path
        d={outerD}
        fill={checked ? 'rgba(0, 229, 255, 0.12)' : 'var(--bg-primary)'}
        stroke={checked ? 'var(--accent-cyan)' : 'var(--border-subtle)'}
        strokeWidth={1.25}
      />
      {checked && (
        <path
          d={innerD}
          fill="var(--accent-cyan)"
          stroke="var(--accent-cyan)"
          strokeWidth={0.75}
        />
      )}
    </svg>
  );

  if (decorative || !onChange) {
    return (
      <span
        className={`inline-flex items-center justify-center leading-none align-middle shrink-0 ${className}`.trim()}
      >
        {svg}
      </span>
    );
  }

  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onChange}
      className={`inline-flex items-center justify-center leading-none align-middle cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00E5FF] ${className}`.trim()}
    >
      {svg}
    </button>
  );
};

// ============================================================================
// 6. PANEL ESCOCIA (padding >= cornerRadius + 8px), INPUTS / TEXTAREAS / BADGES / DIVISOR
// ============================================================================
export interface GothicPanelProps
  extends Omit<React.HTMLAttributes<HTMLElement>, 'onSubmit'> {
  as?: 'div' | 'section' | 'article' | 'aside' | 'form';
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  cornerRadius?: number;
  glow?: GothicGlowVariant;
  contentClassName?: string;
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
  children?: React.ReactNode;
}

export const GothicPanel: React.FC<GothicPanelProps> = ({
  as = 'div',
  fill = 'var(--bg-surface)',
  stroke = 'var(--border-subtle)',
  strokeWidth = 1.25,
  cornerRadius = 14,
  glow = 'none',
  className = '',
  contentClassName = 'p-6',
  children,
  ...rest
}) => (
  <GothicFrame
    as={as}
    variant="escociaPanel"
    fill={fill}
    stroke={stroke}
    strokeWidth={strokeWidth}
    cornerRadius={cornerRadius}
    glow={glow}
    className={className}
    contentClassName={contentClassName}
    {...rest}
  >
    {children}
  </GothicFrame>
);

export interface GothicBadgeProps {
  tone?: 'surface' | 'cyan' | 'cyan-solid' | 'pink' | 'pink-solid' | 'violet' | 'online' | 'danger';
  className?: string;
  children: React.ReactNode;
}

export const GothicBadge: React.FC<GothicBadgeProps> = ({
  tone = 'surface',
  className = '',
  children,
}) => {
  const palette = (() => {
    switch (tone) {
      case 'cyan-solid':
        return {
          fill: 'var(--accent-cyan)',
          stroke: 'var(--accent-cyan)',
          text: 'text-[#0F0F13]',
        };
      case 'cyan':
        return {
          fill: 'rgba(0, 229, 255, 0.12)',
          stroke: 'rgba(0, 229, 255, 0.5)',
          text: 'text-[#00E5FF]',
        };
      case 'pink-solid':
        return {
          fill: 'var(--accent-pink)',
          stroke: 'var(--accent-pink)',
          text: 'text-white',
        };
      case 'pink':
        return {
          fill: 'rgba(255, 0, 127, 0.14)',
          stroke: 'rgba(255, 0, 127, 0.5)',
          text: 'text-[#FF007F]',
        };
      case 'violet':
        return {
          fill: 'rgba(167, 139, 250, 0.14)',
          stroke: 'rgba(167, 139, 250, 0.5)',
          text: 'text-[#A78BFA]',
        };
      case 'online':
        return {
          fill: 'var(--status-online-bg)',
          stroke: 'rgba(52, 211, 153, 0.55)',
          text: 'text-[#6EE7B7]',
        };
      case 'danger':
        return {
          fill: 'var(--status-danger-bg)',
          stroke: 'var(--status-danger-border)',
          text: 'text-white',
        };
      default:
        return {
          fill: 'var(--bg-primary)',
          stroke: 'var(--border-subtle)',
          text: 'text-[#E5E5F0]',
        };
    }
  })();

  return (
    <GothicFrame
      as="span"
      variant="naveta"
      fill={palette.fill}
      stroke={palette.stroke}
      strokeWidth={1}
      tip={7}
      sagita={1.5}
      className={`inline-flex items-center whitespace-nowrap ${palette.text} ${className}`.trim()}
      contentClassName="inline-flex items-center gap-1.5 px-[18px] py-1 text-[11px] font-semibold leading-none"
    >
      {children}
    </GothicFrame>
  );
};

export const GothicDivider: React.FC<{
  className?: string;
  accent?: boolean;
}> = ({ className = '', accent = false }) => {
  const diamondPath = useMemo(() => buildAdQuadratumPath(8, 0.6), []);
  const color = accent ? 'var(--accent-cyan)' : 'var(--border-subtle)';

  return (
    <div
      role="separator"
      aria-hidden="true"
      className={`w-full flex items-center gap-2 ${className}`.trim()}
    >
      <span className="flex-1 h-px bg-[#2A2A35]" />
      <svg
        width={8}
        height={8}
        viewBox="0 0 8 8"
        className="shrink-0 overflow-visible"
      >
        <path
          d={diamondPath}
          fill={accent ? 'var(--accent-cyan)' : 'var(--bg-surface)'}
          stroke={color}
          strokeWidth={1}
        />
      </svg>
      <span className="flex-1 h-px bg-[#2A2A35]" />
    </div>
  );
};

export const GothicOnlineDot: React.FC<{
  online?: boolean;
  size?: number;
  className?: string;
}> = ({ online = true, size = 10, className = '' }) => {
  const d = useMemo(() => buildAdQuadratumPath(size, 0.75), [size]);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className={`shrink-0 overflow-visible ${
        online ? 'drop-shadow-[0_0_6px_rgba(52,211,153,0.85)]' : ''
      } ${className}`.trim()}
    >
      <path
        d={d}
        fill={online ? 'var(--status-online)' : 'var(--text-secondary)'}
        stroke={online ? 'var(--status-online-text)' : 'var(--border-subtle)'}
        strokeWidth={0.75}
      />
    </svg>
  );
};
