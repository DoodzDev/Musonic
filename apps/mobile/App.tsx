/**
 * @file App.tsx
 * @description Root application component. Bootstraps the navigation container,
 *   global providers (SafeArea, GestureHandler), the audio player setup, and
 *   app-wide overlays (OfflineBanner, LikeRetryManager, UpdateBubble).
 * @author DoodzProg
 * @version 1.0.3
 * @license MIT
 */

import React, {useEffect} from 'react';
import {StatusBar, StyleSheet, View} from 'react-native';
import {DarkTheme, NavigationContainer, type Theme} from '@react-navigation/native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ErrorBoundary, {AppBoundary} from './src/components/ErrorBoundary';
import RootNavigator from './src/navigation/RootNavigator';
import {darkTheme} from './src/theme';
import {useSetupPlayer} from './src/hooks/useSetupPlayer';
import OfflineBanner from './src/components/OfflineBanner';
import ImportBanner from './src/components/ImportBanner';
import LikeRetryManager from './src/components/LikeRetryManager';
import PlaylistCacheManager from './src/components/PlaylistCacheManager';
import {announceIfUpdated, checkForUpdateSilent} from './src/services/updateChecker';
import UpdateBubble from './src/components/UpdateBubble';

// The navigators paint no background of their own (AUD-022): every screen paints its own, and
// each extra full-screen layer was drawn again on every frame (4+ layers everywhere, measured
// with the GPU overdraw view), a heavy cost for modest phones.
const NAV_THEME: Theme = {
  ...DarkTheme,
  colors: {...DarkTheme.colors, background: 'transparent'},
};

export default function App() {
  useSetupPlayer();

  useEffect(() => {
    // Just updated: say so at once (and no need to look for another version now).
    if (announceIfUpdated()) return;
    const timer = setTimeout(() => { checkForUpdateSilent(); }, 3000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar
          barStyle="light-content"
          backgroundColor={darkTheme.background}
        />
        <View style={styles.root}>
          <AppBoundary>
            <NavigationContainer theme={NAV_THEME}>
              <RootNavigator />
            </NavigationContainer>
          </AppBoundary>
          <ErrorBoundary><OfflineBanner /></ErrorBoundary>
          <ErrorBoundary><ImportBanner /></ErrorBoundary>
          <ErrorBoundary><LikeRetryManager /></ErrorBoundary>
          <ErrorBoundary><PlaylistCacheManager /></ErrorBoundary>
          <ErrorBoundary><UpdateBubble /></ErrorBoundary>
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
});
