import type { Floor, Project } from '@floorplan/plan-schema';

/** "Smith House (v2)" -> "smith-house-v2"; ASCII only, never empty. */
export function fileBaseName(projectName: string): string {
  const slug = projectName
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug || 'house';
}

/** Saves a blob through a temporary object URL and a synthetic link click. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before the URL goes away.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Meter ticks: one per whole MB up to the budget. */
export function budgetTicks(budgetBytes: number): number[] {
  const mb = Math.max(1, Math.round(budgetBytes / (1024 * 1024)));
  return Array.from({ length: mb - 1 }, (_, i) => (i + 1) / mb);
}

/**
 * The project as JSON without the fields saves bump (`version`, `updatedAt`, image URL), so a
 * save that changes nothing in the model gives the same key and does not trigger a rebuild.
 */
export function geometryKey(project: Project): string {
  const { floors, ...rest } = project as Project & { version?: unknown; updatedAt?: unknown };
  delete rest.version;
  delete rest.updatedAt;
  return JSON.stringify({
    ...rest,
    floors: floors.map((f) => {
      const floor = { ...f } as Partial<Floor> & { version?: unknown; imageUrl?: unknown };
      delete floor.version;
      delete floor.imageUrl;
      return floor;
    }),
  });
}
