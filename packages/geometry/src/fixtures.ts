import type { Opening, Point, Project, Room, Wall } from '@floorplan/plan-schema';
import { PLAN_DOC_VERSION } from '@floorplan/plan-schema';

/**
 * Hand-written two-floor house used by the golden tests and the viewer demo. Walls are split at
 * every T junction, as the editor and the AI post-processing deliver them.
 *
 * Floor 0 (10 x 8 m): Living room (x 0-6), Kitchen (6-10, y 0-4), Hall (6-10, 4-8) with the stairs.
 * Floor 1 (same outline, 2.6 m high): Bedroom (x 0-5), Bedroom (5-10, y 0-5), Landing (5-10, 5-8).
 */

const P = (x: number, y: number): Point => ({ x, y });
const ext = (id: string, a: Point, b: Point): Wall => ({
  id,
  a,
  b,
  thicknessM: 0.3,
  exterior: true,
  source: 'user',
});
const int = (id: string, a: Point, b: Point): Wall => ({
  id,
  a,
  b,
  thicknessM: 0.12,
  exterior: false,
  source: 'user',
});
const door = (
  id: string,
  wallId: string,
  t: number,
  hinge: Opening['hinge'],
  swing: Opening['swing'],
  kind: Opening['kind'] = 'door',
  widthM = 0.9,
): Opening => ({ id, wallId, kind, t, widthM, heightM: 2.1, sillM: 0, hinge, swing });
const win = (id: string, wallId: string, t: number, widthM = 1.2): Opening => ({
  id,
  wallId,
  kind: 'window',
  t,
  widthM,
  heightM: 1.2,
  sillM: 0.9,
  hinge: 'start',
  swing: 'left',
});
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  P(x0, y0),
  P(x1, y0),
  P(x1, y1),
  P(x0, y1),
];
const room = (id: string, label: string, polygon: Point[]): Room => ({ id, label, polygon });

const stair = {
  id: 's1',
  polygon: rect(6.2, 6.9, 9.2, 7.8),
  treads: 14,
  direction: 'up' as const,
  fromFloorId: 'f0',
  toFloorId: 'f1',
};

export function twoFloorFixture(): Project {
  return {
    id: 'fixture-two-floor',
    name: 'Two floor fixture',
    roof: { type: 'gable', pitchDeg: 30, overhangM: 0.4 },
    floors: [
      {
        id: 'f0',
        index: 0,
        name: 'Ground',
        elevationM: 0,
        heightM: 2.8,
        imageKey: '',
        scale: { mPerPx: 0.01 },
        offset: P(0, 0),
        plan: {
          version: PLAN_DOC_VERSION,
          walls: [
            ext('g-s1', P(0, 0), P(6, 0)),
            ext('g-s2', P(6, 0), P(10, 0)),
            ext('g-e1', P(10, 0), P(10, 4)),
            ext('g-e2', P(10, 4), P(10, 8)),
            ext('g-n1', P(10, 8), P(6, 8)),
            ext('g-n2', P(6, 8), P(0, 8)),
            ext('g-w', P(0, 8), P(0, 0)),
            int('g-i1', P(6, 0), P(6, 4)),
            int('g-i2', P(6, 4), P(6, 8)),
            int('g-i3', P(6, 4), P(10, 4)),
          ],
          openings: [
            door('o-front', 'g-s1', 0.5, 'start', 'left'),
            win('o-w-living', 'g-w', 0.5),
            door('o-kitchen', 'g-i1', 0.5, 'end', 'right'),
            win('o-w-kitchen', 'g-e1', 0.5),
            door('o-hall', 'g-i2', 0.5, 'start', 'right', 'double_door', 1.4),
            win('o-w-hall', 'g-n1', 0.5, 0.8),
          ],
          stairs: [stair],
          rooms: [
            room('r-living', 'Living room', rect(0, 0, 6, 8)),
            room('r-kitchen', 'Kitchen', rect(6, 0, 10, 4)),
            room('r-hall', 'Hall', rect(6, 4, 10, 8)),
          ],
          devices: [
            {
              id: 'd-living',
              kind: 'light',
              position: P(3, 4),
              roomId: 'r-living',
              entityId: 'light.living_room',
            },
            {
              id: 'd-front',
              kind: 'door',
              position: P(3, 0),
              roomId: 'r-living',
              entityId: 'binary_sensor.front_door',
              openingId: 'o-front',
            },
          ],
        },
      },
      {
        id: 'f1',
        index: 1,
        name: 'First',
        elevationM: 2.8,
        heightM: 2.6,
        imageKey: '',
        scale: { mPerPx: 0.01 },
        offset: P(0, 0),
        plan: {
          version: PLAN_DOC_VERSION,
          walls: [
            ext('u-s1', P(0, 0), P(5, 0)),
            ext('u-s2', P(5, 0), P(10, 0)),
            ext('u-e1', P(10, 0), P(10, 5)),
            ext('u-e2', P(10, 5), P(10, 8)),
            ext('u-n1', P(10, 8), P(5, 8)),
            ext('u-n2', P(5, 8), P(0, 8)),
            ext('u-w', P(0, 8), P(0, 0)),
            int('u-i1', P(5, 0), P(5, 5)),
            int('u-i2', P(5, 5), P(5, 8)),
            int('u-i3', P(5, 5), P(10, 5)),
          ],
          openings: [
            door('o-bed1', 'u-i2', 0.5, 'start', 'left'),
            door('o-bed2', 'u-i3', 0.3, 'end', 'right'),
            win('o-w-bed1', 'u-s1', 0.5),
            win('o-w-bed2', 'u-s2', 0.5),
          ],
          // Same stair as floor 0 (the API lets either floor carry it); built once.
          stairs: [stair],
          rooms: [
            room('r-bed1', 'Bedroom', rect(0, 0, 5, 8)),
            room('r-bed2', 'Bedroom', rect(5, 0, 10, 5)),
            room('r-landing', 'Landing', rect(5, 5, 10, 8)),
          ],
          devices: [],
        },
      },
    ],
  };
}

/**
 * The two-floor fixture with open areas on the ground floor: a covered porch at the front door
 * (against the south wall), a garden along the west wall and an open space south of the kitchen,
 * each with a device (porch light, garden light, gate sensor).
 */
export function openAreasFixture(): Project {
  const project = twoFloorFixture();
  project.id = 'fixture-open-areas';
  project.name = 'Open areas fixture';
  const plan = project.floors[0]!.plan;
  plan.rooms.push(
    {
      id: 'a-porch',
      label: 'Porch',
      polygon: rect(1.5, -2, 4.5, 0),
      openKind: 'porch',
      covered: true,
    },
    { id: 'a-garden', label: 'Garden', polygon: rect(-5, 0, 0, 8), openKind: 'garden' },
    { id: 'a-open', label: 'Open space', polygon: rect(6, -3, 10, 0), openKind: 'open_space' },
  );
  plan.devices.push(
    {
      id: 'd-porch',
      kind: 'light',
      position: P(3, -1),
      roomId: 'a-porch',
      entityId: 'light.porch',
    },
    { id: 'd-garden', kind: 'light', position: P(-2.5, 4), roomId: 'a-garden', entityId: null },
    {
      id: 'd-gate',
      kind: 'sensor',
      mount: 'ceiling',
      position: P(8, -2.5),
      roomId: 'a-open',
      entityId: 'binary_sensor.gate',
    },
  );
  return project;
}
