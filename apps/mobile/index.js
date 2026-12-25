/**
 * @file index.js
 * @description Application entry point. Registers the React Native app and the
 *   RNTP headless playback service that keeps audio running in the background,
 *   and the task Android Auto uses to start the player while the app is closed.
 * @author DoodzProg
 * @version 1.2.1
 * @license CC-BY-NC-4.0
 */
// First: saved ids converted before any store loads them (ADR-026).
import './src/services/shortIds/launch';
// Then: Deezer items saved with OctoFiesta ids get the Musonic Server ones.
import './src/services/onlineIdsLaunch';
// Then: the lists of an account that left are dropped before a screen shows them.
import './src/store/accountCaches';
import {AppRegistry} from 'react-native';
import App from './App';
import {name as appName} from './app.json';
import TrackPlayer from './src/services/player';
import {PlaybackService} from './src/services/PlaybackService';
import {setupPlayer} from './src/services/setupPlayer';

AppRegistry.registerComponent(appName, () => App);
TrackPlayer.registerPlaybackService(() => PlaybackService);
// Android Auto connects while Musonic is closed: start the player without a screen (ADR-015).
AppRegistry.registerHeadlessTask('MusonicAutoStart', () => setupPlayer);
