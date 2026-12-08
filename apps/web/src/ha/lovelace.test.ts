import { describe, expect, it } from 'vitest';
import { type LovelaceConfig, countOurCards, upsertFloor3dCard } from './lovelace';

const ID = '0b3f2c1e-1111-4222-8333-944444444444';
const card = (v: string, entities: unknown[] = []) => ({
  type: 'custom:floor3d-card',
  path: `/local/floorplan3d/${ID}/`,
  objfile: `home.glb?v=${v}`,
  entities,
});

describe('upsertFloor3dCard', () => {
  it('adds a panel view when the card is not there, then replaces it on re-push', () => {
    const empty: LovelaceConfig = { views: [{ path: 'home', cards: [{ type: 'markdown' }] }] };
    const first = upsertFloor3dCard(empty, ID, card('aaa'), { viewTitle: 'My house' });
    expect(first.action).toBe('added-view');
    expect(first.viewPath).toBe(`fp3d-${ID}`);
    expect(first.config.views).toHaveLength(2);
    expect(empty.views).toHaveLength(1); // input untouched

    const second = upsertFloor3dCard(first.config, ID, card('bbb', [{ entity: 'light.x' }]));
    expect(second.action).toBe('replaced');
    expect(second.config.views).toHaveLength(2);
    expect(countOurCards(second.config, ID)).toBe(1);
    expect(second.config.views![1]!.cards![0]).toMatchObject({
      objfile: 'home.glb?v=bbb',
      entities: [{ entity: 'light.x' }],
    });
  });

  it('replaces a card the user moved into a section or stack, and removes duplicates', () => {
    const config: LovelaceConfig = {
      views: [
        { path: 'a', sections: [{ cards: [{ type: 'vertical-stack', cards: [card('old')] }] }] },
        { path: 'b', cards: [card('dupe'), { type: 'markdown' }] },
      ],
    };
    const r = upsertFloor3dCard(config, ID, card('new'));
    expect(r.action).toBe('replaced');
    expect(r.removedDuplicates).toBe(1);
    expect(r.viewPath).toBe('a');
    expect(countOurCards(r.config, ID)).toBe(1);
    expect(r.config.views![1]!.cards).toEqual([{ type: 'markdown' }]);
  });

  it('links to a view with no path by its index', () => {
    const config: LovelaceConfig = {
      views: [
        { path: 'home', cards: [] },
        { title: 'House', cards: [card('old')] },
      ],
    };
    const r = upsertFloor3dCard(config, ID, card('new'));
    expect(r.action).toBe('replaced');
    expect(r.viewPath).toBe('1');
  });

  it('leaves other projects and other cards alone', () => {
    const other = { ...card('x'), path: '/local/floorplan3d/other/' };
    const r = upsertFloor3dCard({ views: [{ cards: [other] }] }, ID, card('y'));
    expect(r.config.views![0]!.cards).toEqual([other]);
    expect(r.action).toBe('added-view');
  });

  it('refuses strategy dashboards and bad folders', () => {
    expect(() =>
      upsertFloor3dCard({ strategy: { type: 'original-states' } }, ID, card('a')),
    ).toThrow(/automatically/);
    expect(() => upsertFloor3dCard({}, '../etc', card('a'))).toThrow(/folder/);
  });
});
