/**
 * Motor geométrico vectorial "Gótico Digital × StraikFail".
 * Calcula trazados SVG exactos en píxeles reales sin distorsión de escala.
 */

const SQRT3 = Math.sqrt(3);

export type GothicFrameVariant =
  | 'naveta'
  | 'adQuadratum'
  | 'vesica'
  | 'escociaPanel'
  | 'ogiveCard';

function isPositiveFinite(n: number): boolean {
  return Number.isFinite(n) && n > 0;
}

export function buildNavetaPath(
  w: number,
  h: number,
  tip: number,
  sagita: number,
  inset = 0
): string {
  if (
    !isPositiveFinite(w) ||
    !isPositiveFinite(h) ||
    !Number.isFinite(tip) ||
    !Number.isFinite(sagita) ||
    !Number.isFinite(inset)
  ) {
    return '';
  }

  const innerW = w - inset * 2;
  const innerH = h - inset * 2;
  if (innerW <= 2 || innerH <= 2) {
    return '';
  }

  const safeSagita = Math.max(0.5, Math.min(sagita, innerH * 0.35));
  const x0 = inset;
  const x1 = w - inset;
  const yMid = h / 2;
  const yTop = inset + safeSagita;
  const yBot = h - inset - safeSagita;
  const t = Math.max(2, Math.min(tip - inset * 0.65, innerW * 0.45));
  const lx = x0 + t;
  const rx = x1 - t;
  const chord = Math.max(1, rx - lx);
  const R_outer = (chord * chord) / (8 * safeSagita) + safeSagita / 2;
  const R = Math.max(chord / 2 + 1, R_outer - inset);
  const rSide = Math.max(innerH * 0.65, h - inset);

  return [
    `M ${x0.toFixed(2)} ${yMid.toFixed(2)}`,
    `A ${rSide.toFixed(2)} ${rSide.toFixed(2)} 0 0 1 ${lx.toFixed(2)} ${yTop.toFixed(2)}`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${rx.toFixed(2)} ${yTop.toFixed(2)}`,
    `A ${rSide.toFixed(2)} ${rSide.toFixed(2)} 0 0 1 ${x1.toFixed(2)} ${yMid.toFixed(2)}`,
    `A ${rSide.toFixed(2)} ${rSide.toFixed(2)} 0 0 1 ${rx.toFixed(2)} ${yBot.toFixed(2)}`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${lx.toFixed(2)} ${yBot.toFixed(2)}`,
    `A ${rSide.toFixed(2)} ${rSide.toFixed(2)} 0 0 1 ${x0.toFixed(2)} ${yMid.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function buildAdQuadratumPath(size: number, inset = 0): string {
  if (!isPositiveFinite(size) || !Number.isFinite(inset) || size <= inset * 2 + 1) {
    return '';
  }

  const c = size / 2;
  const s = c - inset;
  const R = Math.SQRT2 * s;
  const top = `${c.toFixed(2)} ${inset.toFixed(2)}`;
  const right = `${(size - inset).toFixed(2)} ${c.toFixed(2)}`;
  const bottom = `${c.toFixed(2)} ${(size - inset).toFixed(2)}`;
  const left = `${inset.toFixed(2)} ${c.toFixed(2)}`;

  return [
    `M ${top}`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${right}`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${bottom}`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${left}`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${top}`,
    'Z',
  ].join(' ');
}

export function buildVesicaPath(size: number, inset = 0): string {
  if (!isPositiveFinite(size) || !Number.isFinite(inset) || size <= inset * 2 + 1) {
    return '';
  }

  const c = size / 2;
  const halfH = c - inset;
  const halfW = halfH / SQRT3;
  const R = (halfW * halfW + halfH * halfH) / (2 * halfW);
  const top = `${c.toFixed(2)} ${(c - halfH).toFixed(2)}`;
  const bottom = `${c.toFixed(2)} ${(c + halfH).toFixed(2)}`;

  return [
    `M ${top}`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${bottom}`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${top}`,
    'Z',
  ].join(' ');
}

export function buildGothicEscociaPanelPath(
  w: number,
  h: number,
  cornerRadius = 16,
  sagitaX = 3,
  sagitaY = 3,
  inset = 0
): string {
  if (
    !isPositiveFinite(w) ||
    !isPositiveFinite(h) ||
    !Number.isFinite(cornerRadius) ||
    !Number.isFinite(sagitaX) ||
    !Number.isFinite(sagitaY) ||
    !Number.isFinite(inset)
  ) {
    return '';
  }

  const x0 = inset;
  const x1 = w - inset;
  const y0 = inset;
  const y1 = h - inset;
  const innerW = x1 - x0;
  const innerH = y1 - y0;
  if (innerW <= 2 || innerH <= 2) {
    return '';
  }

  const safeSagitaX = Math.max(0.5, sagitaX);
  const safeSagitaY = Math.max(0.5, sagitaY);
  const cr = Math.max(0, Math.min(cornerRadius, innerW * 0.25, innerH * 0.25));
  const tlX = x0 + cr;
  const trX = x1 - cr;
  const rtY = y0 + cr;
  const rbY = y1 - cr;
  const chordH = Math.max(1, trX - tlX);
  const chordV = Math.max(1, rbY - rtY);
  const Rh = (chordH * chordH) / (8 * safeSagitaY) + safeSagitaY / 2;
  const Rv = (chordV * chordV) / (8 * safeSagitaX) + safeSagitaX / 2;
  const Rcorner = Math.max(0.5, cr * Math.SQRT2);

  return [
    `M ${tlX.toFixed(2)} ${y0.toFixed(2)}`,
    `A ${Rh.toFixed(2)} ${Rh.toFixed(2)} 0 0 1 ${trX.toFixed(2)} ${y0.toFixed(2)}`,
    `A ${Rcorner.toFixed(2)} ${Rcorner.toFixed(2)} 0 0 0 ${x1.toFixed(2)} ${rtY.toFixed(2)}`,
    `A ${Rv.toFixed(2)} ${Rv.toFixed(2)} 0 0 1 ${x1.toFixed(2)} ${rbY.toFixed(2)}`,
    `A ${Rcorner.toFixed(2)} ${Rcorner.toFixed(2)} 0 0 0 ${trX.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${Rh.toFixed(2)} ${Rh.toFixed(2)} 0 0 1 ${tlX.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${Rcorner.toFixed(2)} ${Rcorner.toFixed(2)} 0 0 0 ${x0.toFixed(2)} ${rbY.toFixed(2)}`,
    `A ${Rv.toFixed(2)} ${Rv.toFixed(2)} 0 0 1 ${x0.toFixed(2)} ${rtY.toFixed(2)}`,
    `A ${Rcorner.toFixed(2)} ${Rcorner.toFixed(2)} 0 0 0 ${tlX.toFixed(2)} ${y0.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function buildOgiveCardPath(
  w: number,
  h: number,
  maxArchH = 40,
  cornerRadius = 14
): string {
  if (!isPositiveFinite(w) || !isPositiveFinite(h) || w <= 4 || h <= 4) {
    return '';
  }

  const safeMaxArchH = Number.isFinite(maxArchH) && maxArchH > 0 ? maxArchH : 40;
  const safeCornerRadius =
    Number.isFinite(cornerRadius) && cornerRadius >= 0 ? cornerRadius : 14;
  const halfW = (w - 2) / 2;
  // Limita la altura del arco para que nunca invada el contenido en escritorio o tablet
  const archH = Math.max(0.5, Math.min(safeMaxArchH, h * 0.12, halfW * 0.45));
  const springY = 1 + archH;

  // Radio circular exacto que une (w/2, 1) con (w-1, springY) formando una ojiva suave y amplia
  const chord = Math.hypot(halfW, archH);
  const R = Math.max(
    chord * 1.15,
    (halfW * halfW + archH * archH) / (2 * archH)
  );

  const cr = Math.min(safeCornerRadius, w * 0.12, h * 0.12);
  const Rcorner = Math.max(0.5, cr * Math.SQRT2);

  return [
    `M ${(w / 2).toFixed(2)} 1`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${(w - 1).toFixed(2)} ${springY.toFixed(2)}`,
    `L ${(w - 1).toFixed(2)} ${(h - 1 - cr).toFixed(2)}`,
    `A ${Rcorner.toFixed(2)} ${Rcorner.toFixed(2)} 0 0 0 ${(w - 1 - cr).toFixed(2)} ${(h - 1).toFixed(2)}`,
    `L ${(1 + cr).toFixed(2)} ${(h - 1).toFixed(2)}`,
    `A ${Rcorner.toFixed(2)} ${Rcorner.toFixed(2)} 0 0 0 1 ${(h - 1 - cr).toFixed(2)}`,
    `L 1 ${springY.toFixed(2)}`,
    `A ${R.toFixed(2)} ${R.toFixed(2)} 0 0 1 ${(w / 2).toFixed(2)} 1`,
    'Z',
  ].join(' ');
}
