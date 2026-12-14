/**
 * @file PlayerCover.tsx
 * @description Big cover of the full player. On a track change the previous cover stays
 *   on screen until the new one is decoded, then the new one fades in over it: the image
 *   view emptied itself first, and a grey square showed at each skip, then a hard cut
 *   (AUD-022). The fade is one opacity on the UI thread. Each cover keeps its own image
 *   view (keyed by address), so the one shown is never reloaded.
 * @author DoodzProg
 * @version 1.2.0
 * @license CC-BY-NC-4.0
 */
import React, {useCallback, useEffect, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import FastImage from '@d11/react-native-fast-image';
import Reanimated, {runOnJS, useAnimatedStyle, useSharedValue, withTiming} from 'react-native-reanimated';
import {getCoverArtUrl} from '../../api/client';
import {darkTheme} from '../../theme';

/** Length of the fade from one cover to the next. */
const FADE_MS = 160;

type Props = {
  id?: string;
  /** Side in dp. */
  size: number;
  borderRadius: number;
};

/** `loaded`: decoded, fading in or shown. `ready`: fully shown, the layers under it can go. */
type Layer = {uri: string; loaded: boolean; ready: boolean; fade: boolean};

/** One cover; fades in once decoded when it replaces another, then reports itself ready. */
function CoverLayer({layer, borderRadius, onLoaded, onReady}: {
  layer: Layer;
  borderRadius: number;
  onLoaded: (uri: string) => void;
  onReady: (uri: string) => void;
}) {
  const opacity = useSharedValue(layer.fade ? 0 : 1);
  const style = useAnimatedStyle(() => ({opacity: opacity.value}));
  const loaded = useCallback(() => {
    onLoaded(layer.uri);
    if (!layer.fade) {
      onReady(layer.uri);
      return;
    }
    opacity.value = withTiming(1, {duration: FADE_MS}, finished => {
      if (finished) runOnJS(onReady)(layer.uri);
    });
  }, [layer.fade, layer.uri, onLoaded, onReady, opacity]);
  return (
    <Reanimated.View style={[StyleSheet.absoluteFill, style]}>
      <FastImage
        style={[StyleSheet.absoluteFill, {borderRadius}]}
        source={{uri: layer.uri, priority: FastImage.priority.high}}
        resizeMode={FastImage.resizeMode.cover}
        // An error counts as loaded: the grey square, rather than an old cover for good.
        onLoadEnd={loaded}
      />
    </Reanimated.View>
  );
}

function PlayerCover({id, size, borderRadius}: Props) {
  let uri: string | null = null;
  try {
    // Same size as CoverArt asks, so the preloaded image is the one used.
    uri = id ? getCoverArtUrl(id, size * 2) : null;
  } catch {
    uri = null; // no server yet
  }
  const [layers, setLayers] = useState<Layer[]>([]);

  useEffect(() => {
    setLayers(prev => {
      if (!uri) return [];
      if (prev[prev.length - 1]?.uri === uri) return prev;
      // Everything from the last fully shown cover up stays under the new one until it has faded
      // in, a cover still fading included: skipping fast no longer drops a half-shown cover. Covers
      // skipped before they even loaded go.
      const from = Math.max(0, prev.map(l => l.ready).lastIndexOf(true));
      const kept = prev.slice(from).filter((l, i) => (i === 0 || l.loaded) && l.uri !== uri);
      // Nothing to fade from (first cover): it shows at once.
      const fade = kept.some(l => l.loaded);
      return [...kept, {uri, loaded: false, ready: false, fade}];
    });
  }, [uri]);

  const onLoaded = useCallback((loaded: string) => {
    setLayers(prev => prev.map(l => (l.uri === loaded && !l.loaded ? {...l, loaded: true} : l)));
  }, []);

  const onReady = useCallback((ready: string) => {
    setLayers(prev => {
      const index = prev.findIndex(l => l.uri === ready);
      if (index < 0) return prev;
      // Fully shown: everything under it can go.
      return [{...prev[index], loaded: true, ready: true}, ...prev.slice(index + 1)];
    });
  }, []);

  return (
    <View style={[styles.placeholder, {width: size, height: size, borderRadius}]}>
      {layers.map(layer => (
        <CoverLayer key={layer.uri} layer={layer} borderRadius={borderRadius} onLoaded={onLoaded} onReady={onReady} />
      ))}
    </View>
  );
}

export default React.memo(PlayerCover);

const styles = StyleSheet.create({
  placeholder: {
    backgroundColor: darkTheme.surfaceAlt,
    overflow: 'hidden',
  },
});
