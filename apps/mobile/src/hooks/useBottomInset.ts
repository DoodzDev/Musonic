/**
 * @file useBottomInset.ts
 * @description Room the screens leave for the system bar at the bottom. None while the offline
 *   banner shows: it sits under the screens and covers that bar's place itself.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useNetworkStore} from '../store/networkStore';
import {useSettingsStore} from '../store/settingsStore';

export function useOfflineBannerVisible(): boolean {
  const unreachable = useNetworkStore(s => s.isOffline || !s.serverReachable);
  const isOfflineMode = useSettingsStore(s => s.isOfflineMode);
  return isOfflineMode || unreachable;
}

export function useBottomInset(): number {
  const {bottom} = useSafeAreaInsets();
  return useOfflineBannerVisible() ? 0 : bottom;
}
