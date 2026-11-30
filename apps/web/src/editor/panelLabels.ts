import type { OpeningKind } from '@floorplan/plan-schema';

export const KIND_LABEL: Record<OpeningKind, string> = {
  door: 'Door',
  sliding_door: 'Sliding door',
  double_door: 'Double door',
  garage_door: 'Garage door',
  window: 'Window',
  opening: 'Opening (no leaf)',
};

export const fmt = (v: number, d = 2): string => v.toFixed(d);
