/**
 * @file deezerCover.test.ts
 * @description Deezer albums without a cover (`cover_medium: null`) must not crash the home screen (#38).
 * @author DoodzProg
 * @license CC-BY-NC-4.0
 */
jest.mock('../../src/api/deezer', () => ({}));
jest.mock('../../src/api/endpoints/library', () => ({}));
jest.mock('../../src/store/settingsStore', () => ({useSettingsStore: () => false}));

import {largeDeezerCover} from '../../src/hooks/useOnlineRecommendations';

it('asks for the large version of a cover', () => {
  expect(largeDeezerCover('https://cdn/images/cover/abc/250x250-000000-80-0-0.jpg')).toBe(
    'https://cdn/images/cover/abc/1000x1000-000000-80-0-0.jpg',
  );
});

it('has no cover to show when Deezer sends none', () => {
  expect(largeDeezerCover(null)).toBeUndefined();
  expect(largeDeezerCover(undefined)).toBeUndefined();
  expect(largeDeezerCover('')).toBeUndefined();
});
