/**
 * @file rowMemo.ts
 * @description What lets a list row skip drawing (AUD-018b C2), without React Native
 *   so it is tested alone: `useStableHandlers` gives functions that never change but
 *   call the latest ones received, and `sameShown` compares two rows' props, arrays
 *   (badges) by content.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {useRef} from 'react';

type Fn = () => void;

/**
 * For each named handler: a function that never changes and calls the latest one given,
 * or undefined while none is given (the row hides what it would trigger).
 */
export function useStableHandlers<P extends object, K extends keyof P>(props: P, names: readonly K[]): Pick<P, K> {
  const latest = useRef(props);
  latest.current = props;
  const stable = useRef<Map<K, Fn>>(new Map());
  const out = {} as Pick<P, K>;
  for (const name of names) {
    if (!props[name]) continue;
    let fn = stable.current.get(name);
    if (!fn) {
      fn = () => (latest.current[name] as Fn | undefined)?.();
      stable.current.set(name, fn);
    }
    (out as Record<K, unknown>)[name] = fn;
  }
  return out;
}

/** Same as shown: every prop equal, arrays compared by content. */
export function sameShown<P extends object>(a: P, b: P): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof P>;
  for (const k of keys) {
    const x = a[k];
    const y = b[k];
    if (Array.isArray(x) || Array.isArray(y)) {
      if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
    } else if (x !== y) return false;
  }
  return true;
}
