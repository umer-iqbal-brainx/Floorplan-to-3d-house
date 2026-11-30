/**
 * Roof generation on any building outline: flat, hip and gable. See docs/roof.md.
 *
 * buildRoof never throws: anything that cannot be built degrades (gable -> hip -> flat, or an
 * empty group for an unusable outline) and is reported in `warnings`.
 */
import * as THREE from 'three';
import type { Point } from '@floorplan/plan-schema';
import {
  CEILING_COLOR,
  GABLE_COLOR,
  ROOF_COLOR,
  SLAB_COLOR,
  mesh,
  prismGeometry,
  slopedGeometry,
} from './mesh.js';
import { OutlineError, cleanOutline, offsetOutline, type CleanOutline } from './outline.js';
import { SkeletonError, straightSkeleton, type Skeleton } from './skeleton.js';
import type { P2, RoofResult, RoofSettings, RoofWarning } from './types.js';

export type { P2, RoofResult, RoofSettings, RoofWarning, RoofWarningCode } from './types.js';
export {
  OutlineError,
  cleanOutline,
  offsetOutline,
  type CleanOutline,
  type OffsetOutline,
} from './outline.js';
export { SkeletonError, straightSkeleton, type Skeleton, type SkeletonFace } from './skeleton.js';

export const DEFAULT_FLAT_THICKNESS_M = 0.2;
export const PARAPET_THICKNESS_M = 0.15;
/** The sloped ceiling sits this far below the roof planes so the two never z-fight. */
export const CEILING_GAP_M = 0.05;
/** Pitches below this are built as a flat roof. */
export const MIN_PITCH_DEG = 1;

export function buildRoof(
  outline: readonly Point[],
  settings: RoofSettings,
  topElevationM: number,
): RoofResult {
  const warnings: RoofWarning[] = [];
  const roof = new THREE.Group();
  roof.name = 'Roof';
  try {
    const result = build(outline, settings, topElevationM, roof, warnings);
    return { ...result, warnings: dedupe(result.warnings) };
  } catch (err) {
    // Last-resort guard: an unexpected error must never reach the viewer.
    disposeChildren(roof);
    warnings.push({
      code: 'skeleton-failed',
      message: `The roof could not be built (${errorText(err)}).`,
    });
    return { roof, warnings: dedupe(warnings) };
  }
}

/** The same warning can be raised twice (gable attempt, then hip retry); show it once. */
function dedupe(warnings: RoofWarning[]): RoofWarning[] {
  const seen = new Set<string>();
  return warnings.filter((w) => {
    const key = `${w.code}|${w.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function disposeChildren(group: THREE.Group): void {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => m.dispose());
    }
  });
  group.clear();
}

function build(
  outline: readonly Point[],
  settings: RoofSettings,
  topY: number,
  roof: THREE.Group,
  warnings: RoofWarning[],
): RoofResult {
  let clean: CleanOutline;
  try {
    clean = cleanOutline(outline);
  } catch (err) {
    if (!(err instanceof OutlineError)) throw err;
    warnings.push({ code: 'invalid-outline', message: `No roof: ${err.message}` });
    return { roof, warnings };
  }
  const top = Number.isFinite(topY) ? topY : 0;
  const overhang = finiteOr(settings.overhangM, 0, 0);
  const pitchDeg = finiteOr(settings.pitchDeg, 0, 0);

  if (settings.type === 'flat') {
    addFlat(roof, clean.points, overhang, top, settings, warnings);
    return { roof, warnings };
  }
  if (pitchDeg < MIN_PITCH_DEG || pitchDeg >= 89) {
    warnings.push({
      code: 'pitch-out-of-range',
      message: `A ${settings.type} roof needs a pitch between ${MIN_PITCH_DEG} and 89 degrees; built a flat roof.`,
    });
    addFlat(roof, clean.points, overhang, top, settings, warnings);
    return { roof, warnings };
  }
  const tanP = Math.tan((pitchDeg * Math.PI) / 180);
  const hipWeights = clean.points.map(() => 1);

  let weights = hipWeights;
  if (settings.type === 'gable') {
    const g = gableWeights(clean, outline.length, settings.gableEdges, warnings);
    if (g) weights = g;
  }

  let sloped = trySloped(clean.points, weights, overhang, warnings);
  if (!sloped && weights !== hipWeights) {
    warnings.push({
      code: 'gable-failed',
      message: 'The gable roof could not be built on this outline; built a hip roof instead.',
    });
    weights = hipWeights;
    sloped = trySloped(clean.points, weights, overhang, warnings);
  }
  if (!sloped) {
    warnings.push({
      code: 'skeleton-failed',
      message: `The ${settings.type} roof could not be built on this outline; built a flat roof instead.`,
    });
    addFlat(roof, clean.points, overhang, top, settings, warnings);
    return { roof, warnings };
  }

  const geo = slopedGeometry(sloped.skeleton, {
    baseH: top - sloped.overhang * tanP,
    tanPitch: tanP,
    weights: sloped.weights,
    outline: sloped.outline,
    gableMinH: top,
  });
  roof.add(mesh('Roof_Surface', geo.surface, ROOF_COLOR, THREE.DoubleSide));
  // DoubleSide so the gable triangles also close the attic when seen from inside the top floor.
  if (geo.gables) roof.add(mesh('Roof_Gables', geo.gables, GABLE_COLOR, THREE.DoubleSide));

  // Sloped ceiling: the same planes over the wall outline, shifted down a little.
  let ceiling: THREE.Group | undefined;
  try {
    const sk = straightSkeleton(clean.points, weights);
    {
      const cg = slopedGeometry(sk, {
        baseH: top - CEILING_GAP_M,
        tanPitch: tanP,
        weights,
        outline: clean.points,
        flip: true,
      });
      cg.gables?.dispose();
      ceiling = new THREE.Group();
      ceiling.name = 'Ceiling_Roof';
      ceiling.add(mesh('Ceiling_Roof_01', cg.surface, CEILING_COLOR));
    }
  } catch (err) {
    if (!(err instanceof SkeletonError)) throw err;
    warnings.push({
      code: 'ceiling-skipped',
      message: 'The sloped ceiling could not be built; the top floor keeps a flat ceiling.',
    });
  }
  return ceiling ? { roof, ceiling, warnings } : { roof, warnings };
}

interface SlopedBuild {
  skeleton: Skeleton;
  outline: P2[];
  /** Edge weights of `outline` (it may have extra bevel edges). */
  weights: number[];
  overhang: number;
}

/** Skeleton on the overhang outline; retries without overhang. Null if the skeleton fails. */
function trySloped(
  points: P2[],
  weights: number[],
  overhang: number,
  warnings: RoofWarning[],
): SlopedBuild | null {
  let outline = points;
  let outWeights = weights;
  let used = 0;
  if (overhang > 0) {
    try {
      const off = offsetOutline(
        points,
        weights.map((w) => (w > 0 ? overhang : 0)),
      );
      outline = off.points;
      outWeights = off.source.map((s) => (s < 0 ? 1 : weights[s]!));
      used = overhang;
    } catch (err) {
      if (!(err instanceof OutlineError)) throw err;
      warnings.push({ code: 'overhang-ignored', message: `Roof overhang ignored: ${err.message}` });
    }
  }
  try {
    return {
      skeleton: straightSkeleton(outline, outWeights),
      outline,
      weights: outWeights,
      overhang: used,
    };
  } catch (err) {
    if (!(err instanceof SkeletonError)) throw err;
    if (used > 0) {
      // The overhang may have created the problem; try once on the wall outline.
      try {
        const skeleton = straightSkeleton(points, weights);
        warnings.push({
          code: 'overhang-ignored',
          message: 'Roof overhang ignored: the roof could only be built without it.',
        });
        return { skeleton, outline: points, weights, overhang: 0 };
      } catch (err2) {
        if (!(err2 instanceof SkeletonError)) throw err2;
      }
    }
    return null;
  }
}

/**
 * Edge weights for a gable roof: 0 for gable ends, 1 for sloped eaves. Uses the requested input
 * edges if any are valid, otherwise picks the triangular ends of the hip roof (shortest first,
 * never two adjacent). Returns null (build hip) when no gable end can be found.
 */
function gableWeights(
  clean: CleanOutline,
  inputEdges: number,
  requested: readonly number[] | undefined,
  warnings: RoofWarning[],
): number[] | null {
  const n = clean.points.length;
  if (requested && requested.length > 0) {
    const want = new Set(requested.filter((i) => Number.isInteger(i) && i >= 0 && i < inputEdges));
    const weights = clean.sourceEdges.map((src) => (src.some((i) => want.has(i)) ? 0 : 1));
    const gables = weights.filter((w) => w === 0).length;
    if (gables > 0 && gables < n) {
      if (want.size !== new Set(requested).size) {
        warnings.push({
          code: 'gable-edges-ignored',
          message: 'Some gable edge numbers were invalid and were ignored.',
        });
      }
      return weights;
    }
    warnings.push({
      code: 'gable-edges-ignored',
      message:
        'The chosen gable edges do not match the outline; gable ends were picked automatically.',
    });
  }
  let hip: Skeleton;
  try {
    hip = straightSkeleton(clean.points);
  } catch (err) {
    if (!(err instanceof SkeletonError)) throw err;
    return null;
  }
  const edgeLen = (i: number) => {
    const a = clean.points[i]!;
    const b = clean.points[(i + 1) % n]!;
    return Math.hypot(b.x - a.x, b.y - a.y);
  };
  const candidates = hip.faces
    .filter((f) => f.loop.length === 3)
    .map((f) => f.edge)
    .sort((a, b) => edgeLen(a) - edgeLen(b) || a - b);
  const weights = clean.points.map(() => 1);
  for (const e of candidates) {
    if (weights[(e - 1 + n) % n] === 0 || weights[(e + 1) % n] === 0) continue;
    weights[e] = 0;
  }
  if (!weights.includes(0)) {
    warnings.push({
      code: 'gable-failed',
      message: 'No gable ends found on this outline; built a hip roof instead.',
    });
    return null;
  }
  return weights;
}

function addFlat(
  roof: THREE.Group,
  points: P2[],
  overhang: number,
  top: number,
  settings: RoofSettings,
  warnings: RoofWarning[],
): void {
  let outline = points;
  if (overhang > 0) {
    try {
      outline = offsetOutline(
        points,
        points.map(() => overhang),
      ).points;
    } catch (err) {
      if (!(err instanceof OutlineError)) throw err;
      warnings.push({ code: 'overhang-ignored', message: `Roof overhang ignored: ${err.message}` });
    }
  }
  const thickness = finiteOr(settings.flatThicknessM, DEFAULT_FLAT_THICKNESS_M, 0.01);
  roof.add(mesh('Roof_Surface', prismGeometry(outline, top, top + thickness), SLAB_COLOR));
  const parapet = finiteOr(settings.parapetHeightM, 0, 0);
  if (parapet > 0) {
    try {
      const inner = offsetOutline(
        outline,
        outline.map(() => -PARAPET_THICKNESS_M),
      ).points;
      roof.add(
        mesh(
          'Roof_Parapet',
          prismGeometry(outline, top + thickness, top + thickness + parapet, inner),
          SLAB_COLOR,
        ),
      );
    } catch (err) {
      if (!(err instanceof OutlineError)) throw err;
      warnings.push({
        code: 'parapet-skipped',
        message: 'The parapet was skipped: the outline is too narrow in places.',
      });
    }
  }
}

function finiteOr(v: number | undefined, fallback: number, min: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(v, min) : fallback;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
