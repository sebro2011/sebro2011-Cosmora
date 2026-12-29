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
 * Encode screen-space normals in red and green for feDisplacementMap.
 * Distances are measured in CSS pixels before downsampling, so the refraction
 * band has a constant thickness on a short pill and on a wide header. A flat
 * centre (128,128) keeps the view still. The curved rim samples inward.
 */
export function displacement(width: number, height: number, pill: boolean) {
  const w = Math.min(MAP_WIDTH, Math.max(1, Math.round(width)));
  const h = Math.min(MAP_HEIGHT, Math.max(1, Math.round(height)));
  const pixels = new Uint8ClampedArray(w * h * 4);
  const radius = pill ? Math.min(width, height) / 2 : 0;
  const band = Math.min(14, height * 0.25, width * 0.25);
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
      const bend = 127 * t * t * (3 - 2 * t);
      const index = (y * w + x) * 4;
      pixels[index] = 128 - Math.sign(px) * bend * (length ? nx / length : Number(dx > dy));
      pixels[index + 1] = 128 - Math.sign(py) * bend * (length ? ny / length : Number(dy >= dx));
      pixels[index + 3] = 255;
    }
  }
  return { w, h, pixels };
}
