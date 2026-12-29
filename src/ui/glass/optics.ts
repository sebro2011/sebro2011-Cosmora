/** Desktop enhancement policy. Ultra is an upgrade from a working SVG lens
 * after a real interaction and a tier-3 GPU check, never a startup probe. */
export interface LensHints {
  opaque: boolean;
  reducedMotion: boolean;
  constrained: boolean;
  svgBackdrop: boolean;
  cores: number;
  memoryGB?: number;
}

export function baseQuality(hints: LensHints) {
  if (hints.opaque) return 'solid';
  if (hints.reducedMotion || hints.constrained || !hints.svgBackdrop ||
      hints.cores <= 2 || (hints.memoryGB ?? Infinity) <= 2) return 'lite';
  return 'balanced';
}

/** Count contention only while the pointer is active. Idle time between
 * events isn't a missed frame. A single expensive load can't demote the UI. */
export function frameBudget() {
  let debt = 0;
  return (waitMs: number) => {
    debt = Math.max(0, debt + (waitMs > 34 ? 2 : -1));
    return debt >= 10;
  };
}

export const MAP_WIDTH = 768;
export const MAP_HEIGHT = 48;

/**
 * Optical constants shared by the SVG lens and the WebGL2 glint.
 *
 * `GLASS_IOR` is the index of refraction both renderers bend light with
 * (1.46, fused silica / display cover glass), so the two passes agree on how
 * far the backdrop moves at the rim. `DISPERSION_SHARE` is how much of that
 * bend the colour channels disagree by at the rim — chromatic aberration is
 * strongest exactly where the surface curves, and zero in the flat centre.
 */
export const GLASS_IOR = 1.46;
export const DISPERSION_SHARE = 0.22;

/** Schlick's Fresnel reflectance for a ray meeting a surface whose
 * screen-space normal tilts away from the viewer (`normalZ` = 1 head-on).
 * At normal incidence glass reflects only F0 (≈3.5% at IOR 1.46); at grazing
 * angles it approaches a mirror. */
export function fresnel(normalZ: number, ior: number = GLASS_IOR) {
  const f0 = ((ior - 1) / (ior + 1)) ** 2;
  const clamped = Math.min(1, Math.max(0, normalZ));
  return f0 + (1 - f0) * (1 - clamped) ** 5;
}

/**
 * Refraction character per glass material.
 *
 * `liquid` adapts a user-supplied Liquid Glass Studio preset (exported
 * 2026-12-29) to this site instead of copying it: the preset's refraction
 * factor (3.76) and dispersion (10.8) are far too strong for text-bearing
 * surfaces, and its band (19.5) is much thinner than its earlier export
 * (42). What survives the adaptation is its *character* — a thin rim band
 * that bends hard, with a visible but controlled colour split — mapped to:
 * a 0.72× band, a 2.15× strength (capped at 34px, not the preset's open
 * scale), and a 0.38 dispersion share. `hybrid` keeps the original house
 * tuning exactly; `frosted` bends softly over a wider band.
 */
export interface RefractionProfile {
  /** Rim-band thickness relative to the house band. */
  band: number;
  /** Displacement strength: surface-size band × this factor. */
  strength: number;
  /** Share of the bend the colour channels disagree by at the rim. */
  dispersion: number;
  /** Flat share of the band before the bend begins (0–1). */
  edge: number;
  /** Strongest displacement this profile may ever apply, in CSS px. */
  maxScale: number;
}

export const REFRACTION_PROFILES = {
  hybrid: { band: 1, strength: 1.55, dispersion: DISPERSION_SHARE, edge: 0.15, maxScale: 26 },
  liquid: { band: 0.72, strength: 2.15, dispersion: 0.38, edge: 0.3, maxScale: 34 },
  frosted: { band: 1.15, strength: 1.15, dispersion: 0.1, edge: 0.05, maxScale: 20 },
} as const satisfies Record<string, RefractionProfile>;

export type RefractionMaterial = keyof typeof REFRACTION_PROFILES;

/** How far, in CSS pixels, the displacement pass may move the backdrop for a
 * surface of this size. A thin control refracts less than a tall header, so
 * the scale follows the same rim band `displacement` encodes instead of one
 * constant for every surface, clamped so a small button never looks melted
 * and a large panel never looks warped. */
export function refractionScale(width: number, height: number, profile: RefractionProfile = REFRACTION_PROFILES.hybrid) {
  const band = Math.min(14, height * 0.25, width * 0.25);
  return Math.min(profile.maxScale, Math.max(8, band * profile.strength));
}

/** Chromatic split, in CSS pixels, for a surface bending by `scale`:
 * the red/blue sampling offset a real lens shows at its curved rim. */
export function dispersionFor(scale: number, profile: RefractionProfile = REFRACTION_PROFILES.hybrid) {
  return scale * profile.dispersion;
}

/**
 * Encode screen-space normals in red and green for feDisplacementMap, and the
 * local bend strength in blue (unused by feDisplacementMap, which selects
 * R/G, but it makes the map self-describing for the WebGL pass and tests).
 * Distances are measured in CSS pixels before downsampling, so the refraction
 * band has a constant thickness on a short pill and on a wide header. A flat
 * centre (128,128,128) keeps the view still. The curved rim samples inward.
 *
 * The bend profile is a spherical-cap slope, not a linear ramp: a real
 * lens surface is flat through the inner part of its rim band, then turns
 * quickly at the edge (a smoothstep over the outer 85% of the band), so
 * refraction stays invisible in the middle and concentrates at the rim —
 * where the Fresnel reflection (see `fresnel`) also peaks.
 */
export function displacement(width: number, height: number, pill: boolean, profile: RefractionProfile = REFRACTION_PROFILES.hybrid) {
  const w = Math.min(MAP_WIDTH, Math.max(1, Math.round(width)));
  const h = Math.min(MAP_HEIGHT, Math.max(1, Math.round(height)));
  const pixels = new Uint8ClampedArray(w * h * 4);
  const radius = pill ? Math.min(width, height) / 2 : 0;
  const band = Math.min(14, height * 0.25, width * 0.25) * profile.band;
  for (let y = 0; y < h; y++) {
    const py = (y + 0.5) * height / h - height / 2;
    const dy = Math.abs(py) - height / 2 + radius;
    for (let x = 0; x < w; x++) {
      const px = (x + 0.5) * width / w - width / 2;
      const dx = Math.abs(px) - width / 2 + radius;
      const nx = Math.max(dx, 0);
      const ny = Math.max(dy, 0);
      const length = Math.sqrt(nx * nx + ny * ny);
      const depth = radius - length - Math.min(Math.max(dx, dy), 0);
      const t = Math.min(1, Math.max(0, 1 - depth / band));
      const cap = Math.min(1, Math.max(0, (t - profile.edge) / (1 - profile.edge)));
      const bend = 127 * cap * cap * (3 - 2 * cap);
      const index = (y * w + x) * 4;
      pixels[index] = 128 - Math.sign(px) * bend * (length ? nx / length : Number(dx > dy));
      pixels[index + 1] = 128 - Math.sign(py) * bend * (length ? ny / length : Number(dy >= dx));
      pixels[index + 2] = 128 + bend;
      pixels[index + 3] = 255;
    }
  }
  return { w, h, pixels };
}
