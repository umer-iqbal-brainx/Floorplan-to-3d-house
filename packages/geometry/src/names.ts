/**
 * Node naming for the HA contract (docs/plan.md section 4, docs/spikes/floor3d-card.md rule 4).
 * Names are unique across the whole house, ASCII `[A-Za-z0-9_]`, and avoid substrings that
 * floor3d-card treats specially.
 */

/** Turns a free-text label into a PascalCase ASCII token, for example "living room" -> "LivingRoom". */
export function labelToken(label: string, fallback: string): string {
  const ascii = label.normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
  const words = ascii.split(/[^A-Za-z0-9]+/).filter((w) => w.length > 0);
  const token = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  return token.length > 0 ? token : fallback;
}

/**
 * Removes substrings floor3d-card reacts to: lowercase `room`, `lvl` + 3 digits, `_hole_`,
 * `transparent_slab`. Also forces the safe character set.
 */
export function cardSafe(name: string): string {
  return name
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/room/g, 'Room')
    .replace(/lvl(?=\d{3})/g, 'Lvl')
    .replace(/_hole_/g, '_Hole_')
    .replace(/transparent_slab/g, 'Transparent_Slab');
}

export const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Hands out unique names; a repeated base gets `_02`, `_03`... */
export class NameRegistry {
  private readonly used = new Set<string>();
  private readonly counters = new Map<string, number>();

  /** Returns `base` if free, else `base_02`, `base_03`... */
  unique(base: string): string {
    const safe = cardSafe(base);
    if (!this.used.has(safe)) {
      this.used.add(safe);
      return safe;
    }
    for (let i = 2; ; i++) {
      const candidate = `${safe}_${pad2(i)}`;
      if (!this.used.has(candidate)) {
        this.used.add(candidate);
        return candidate;
      }
    }
  }

  /** Numbered names: `prefix_01`, `prefix_02`... (counter per prefix, skips taken names). */
  next(prefix: string): string {
    const safe = cardSafe(prefix);
    for (;;) {
      const n = (this.counters.get(safe) ?? 0) + 1;
      this.counters.set(safe, n);
      const candidate = `${safe}_${pad2(n)}`;
      if (!this.used.has(candidate)) {
        this.used.add(candidate);
        return candidate;
      }
    }
  }
}
