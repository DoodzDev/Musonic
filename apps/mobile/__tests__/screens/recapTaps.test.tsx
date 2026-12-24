/**
 * @file recapTaps.test.tsx
 * @description Recap cards: a tap on the right goes on and one on the left goes back, whatever
 *   the finger lands on (a cover, a title: `locationX` counts from that element).
 * @author DoodzProg
 */
import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';

jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
    FadeIn: {duration: () => undefined},
    Easing: {linear: undefined, cubic: undefined, out: () => undefined},
    cancelAnimation: () => {},
    runOnJS: (f: unknown) => f,
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: number) => require('react').useRef({value}).current,
    withTiming: (v: number) => v,
  };
});
jest.mock('react-native-gesture-handler', () => {
  const pan = {activeOffsetY: () => pan, onEnd: () => pan};
  return {Gesture: {Pan: () => pan}, GestureDetector: ({children}: {children: unknown}) => children};
});
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({goBack: () => {}}),
  useRoute: () => ({params: {period: '2026-11'}}),
}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../../src/components/ui/Button', () => () => null);
jest.mock('../../src/components/ui/Text', () => () => null);
jest.mock('../../src/components/ui/Toast', () => ({toast: {error: () => {}}}));
jest.mock('../../src/components/icons', () => ({CloseIcon: () => null, UploadArrowIcon: () => null}));
jest.mock('../../src/screens/Recap/cards', () => () => null);
jest.mock('../../src/services/shareImage', () => ({canShareImages: () => false}));
jest.mock('../../src/i18n', () => ({useLocale: () => 'en'}));
jest.mock('../../src/store/recapStore', () => ({
  useAccountRecaps: () => ({recaps: []}),
  useRecapStore: (pick: (s: object) => unknown) => pick({markSeen: () => {}}),
}));
jest.mock('../../src/api/endpoints/stats', () => ({
  getListeningStats: () => Promise.resolve({
    period: '2026-11', tz: 'UTC', from: 1, to: 2, soFar: false, historyStart: 1, firstTrack: null, previous: null,
    totals: {plays: 30, minutes: 90, tracks: 9, artists: 3, albums: 3, days: 4},
    topArtists: [{name: 'A', plays: 9, minutes: 30}], topTracks: [], topAlbums: [],
    topGenres: [{name: 'Rock', plays: 9, share: 1}], hours: Array(24).fill(1), decades: [], unknownYearShare: 1,
    discoveries: {count: 0, artists: []}, recordDay: null, topArtistCard: null,
  }),
}));

import RecapScreen from '../../src/screens/Recap';

it('moves by where the screen is tapped, not where the element is', async () => {
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<RecapScreen />); });
  const stage = () => r.root.find(n => n.props.accessibilityRole === 'adjustable' && !!n.props.onPress);
  const tap = (pageX: number, locationX: number) => act(() => stage().props.onPress({nativeEvent: {pageX, locationX}}));
  const shown = () => stage().props.accessibilityLabel;
  act(() => stage().props.onLayout({nativeEvent: {layout: {width: 400}}}));
  const first = shown();
  tap(300, 10); // on the right, at the start of a title
  const second = shown();
  expect(second).not.toBe(first);
  tap(300, 300);
  expect(shown()).not.toBe(second);
  tap(40, 200); // on the left, far into a wide element
  expect(shown()).toBe(second);
  act(() => r.unmount());
});
