/**
 * @file network.test.ts
 * @description Unit tests for the phone network watch: the "network back"
 *   signal fires only when the phone goes from no network to a network
 *   (ISS-062), and stops after unsubscribing.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
type NetState = {type: string; isConnected: boolean | null};
let mockEmit: ((state: NetState) => void) | null = null;

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    addEventListener: (listener: (state: NetState) => void) => {
      mockEmit = listener;
      return () => {};
    },
  },
  NetInfoStateType: {unknown: 'unknown', none: 'none', wifi: 'wifi', cellular: 'cellular'},
}));

import {onPhoneNetworkBack, phoneHasNetwork} from '../../src/services/network';

function emit(state: NetState) {
  if (!mockEmit) throw new Error('network watch not started');
  mockEmit(state);
}

describe('onPhoneNetworkBack', () => {
  it('fires once when the phone gets a network back, never while it keeps one', () => {
    const listener = jest.fn();
    const unsubscribe = onPhoneNetworkBack(listener);

    emit({type: 'wifi', isConnected: true});
    expect(listener).not.toHaveBeenCalled();

    emit({type: 'none', isConnected: false});
    expect(phoneHasNetwork()).toBe(false);
    expect(listener).not.toHaveBeenCalled();

    emit({type: 'cellular', isConnected: true});
    expect(phoneHasNetwork()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    emit({type: 'wifi', isConnected: true});
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    emit({type: 'none', isConnected: false});
    emit({type: 'wifi', isConnected: true});
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
