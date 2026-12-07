import { describe, expect, it } from 'vitest';
import { parseRoute, projectHref } from './useHashRoute';

describe('parseRoute', () => {
  const id = '3f2b8c1e-0000-4000-8000-000000000001';
  it('opens a project by uuid', () => {
    expect(parseRoute(projectHref(id))).toEqual({ page: 'project', projectId: id });
  });
  it('falls back to the list', () => {
    for (const h of ['', '#/', '#/projects/abc', `#/projects/${id}/x`]) {
      expect(parseRoute(h)).toEqual({ page: 'list' });
    }
  });
});

describe('parseRoute: Home Assistant', () => {
  it('opens the connection page', () => {
    expect(parseRoute('#/ha')).toEqual({ page: 'ha' });
    expect(parseRoute('#/ha/x')).toEqual({ page: 'list' });
  });
});
