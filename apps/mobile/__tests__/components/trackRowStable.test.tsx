/**
 * @file trackRowStable.test.tsx
 * @description AUD-018b C2: list rows get functions that never change, which still call
 *   the screen's latest ones, and are drawn again only when what they show changes.
 * @author DoodzProg
 */
import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';
import {sameShown, useStableHandlers} from '../../src/components/ui/rowMemo';

type P = {title: string; onPress?: () => void; onLike?: () => void; badges?: string[]};

describe('useStableHandlers', () => {
  it('keeps the same functions, calling the latest ones', () => {
    const seen: Array<Partial<P>> = [];
    function Probe(props: P) {
      seen.push(useStableHandlers(props, ['onPress', 'onLike'] as const));
      return null;
    }
    const first = jest.fn();
    const second = jest.fn();
    let r!: TestRenderer.ReactTestRenderer;
    act(() => { r = TestRenderer.create(<Probe title="A" onPress={first} />); });
    act(() => { r.update(<Probe title="A" onPress={second} />); });
    expect(seen[1].onPress).toBe(seen[0].onPress);
    expect(seen[1].onLike).toBeUndefined();
    seen[1].onPress!();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});

describe('sameShown', () => {
  it('compares values, and arrays by content', () => {
    const f = () => {};
    expect(sameShown<P>({title: 'A', badges: ['online'], onPress: f}, {title: 'A', badges: ['online'], onPress: f})).toBe(true);
    expect(sameShown<P>({title: 'A', badges: ['online']}, {title: 'A'})).toBe(false);
    expect(sameShown<P>({title: 'A'}, {title: 'B'})).toBe(false);
  });
});
