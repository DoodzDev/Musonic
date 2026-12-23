/**
 * @file PlayerBackground.tsx
 * @description Full player background (Design v2): the cover itself, extremely
 *   blurred and slightly darkened, kept square (never stretched) and centred
 *   on the cover. It is enlarged past the screen width in portrait, past the
 *   screen height in landscape, and its edges fade out into a plain colour
 *   taken from the cover, which fills the rest of the screen. Cheap: the
 *   blurred square is a `BlurredCover` (tiny bitmap scaled up). A new
 *   cover fades in over the previous one. The darkening adapts to the
 *   brightness of the cover's main colours: light covers are darkened more so
 *   white text stays readable. Without a cover, a radial wash of the cover
 *   colour is drawn instead.
 * @author DoodzProg
 * @version 3.2.0
 * @license CC-BY-NC-4.0
 */
import React, {useEffect, useRef, useState} from 'react';
import {Animated, StyleSheet, View} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {getCoverArtUrl} from '../../api/client';
import {coverTone} from '../../services/coverTone';
import {hexToRgba} from '../../utils/colorUtils';
import BlurredCover, {BLURRED_COVER_SOURCE_SIZE} from '../ui/BlurredCover';

const BASE = '#0A0A0B';
const FADE_MS = 450;
/** Side of the blurred square, relative to the screen width (portrait) or height (landscape). */
const EXTEND = 1.3;
/** Share of the square's half-side that stays fully opaque before fading into the fill colour. */
const SOLID_UNTIL = 0.5;

export type Point = {x: number; y: number};

type Layer = {
  key: string;
  uri: string;
  /** Plain colour of the cover (its average), around the blurred square. */
  fill: string;
  dim: number;
  opacity: Animated.Value;
};

/**
 * Edges of the square fading into the fill colour (a soft disc): the colour drawn over the cover
 * gives the same pixels as a mask on the cover. Drawn by the GPU: the mask kept three pictures of
 * 1400 px a side in memory for as long as the player was built, that is for the whole session.
 */
function SoftEdge({side, fill}: {side: number; fill: string}) {
  const clear = hexToRgba(fill, 0);
  const image = `radial-gradient(circle ${side / 2}px at center, ${clear} 0%, ${clear} ${SOLID_UNTIL * 100}%, ${hexToRgba(fill, 1)} 100%)`;
  return <View style={[StyleSheet.absoluteFill, {experimental_backgroundImage: image}]} />;
}

function CoverLayer({layer, width, height, center, onLoad}: {
  layer: Layer;
  width: number;
  height: number;
  center: Point;
  onLoad: () => void;
}) {
  // Square, never stretched: as wide as the screen in portrait, as tall in landscape, plus a margin.
  const side = (width > height ? height : width) * EXTEND;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, {backgroundColor: layer.fill, opacity: layer.opacity}]}>
      <View style={[styles.square, {width: side, height: side, left: center.x - side / 2, top: center.y - side / 2}]}>
        <BlurredCover uri={layer.uri} side={side} onLoad={onLoad} />
        <SoftEdge side={side} fill={layer.fill} />
      </View>
      <View style={[StyleSheet.absoluteFill, styles.dim, {opacity: layer.dim}]} />
    </Animated.View>
  );
}

function TintFallback({tint, width, height}: {tint: string; width: number; height: number}) {
  const image = `radial-gradient(ellipse ${width * 1.4}px ${height * 0.85}px at 50% 0%, ${tint} 0%, ${hexToRgba(tint, 0.35)} 50%, ${hexToRgba(tint, 0)} 100%)`;
  return <View style={[StyleSheet.absoluteFill, {experimental_backgroundImage: image}]} />;
}

type Props = {
  coverArtId?: string;
  /** Cover colour, used when the track has no cover. */
  tint: string;
  /** Centre of the cover in the player, so the blurred square sits right behind it. */
  center?: Point;
};

function PlayerBackground({coverArtId, tint, center}: Props) {
  // Sized from its own layout, so it follows rotations.
  const [size, setSize] = useState({w: 0, h: 0});
  const [layers, setLayers] = useState<Layer[]>([]);
  const counter = useRef(0);

  useEffect(() => {
    if (!coverArtId) { setLayers([]); return; }
    let uri: string;
    try { uri = getCoverArtUrl(coverArtId, BLURRED_COVER_SOURCE_SIZE); } catch { return; }
    counter.current += 1;
    const key = `${coverArtId}-${counter.current}`;
    let cancelled = false;
    // Colours first (cached), so the fill colour and the darkening come with the cover.
    coverTone(uri).then(({fill, dim}) => {
      if (cancelled) return;
      setLayers(prev => [...prev.slice(-1), {key, uri, fill, dim, opacity: new Animated.Value(0)}]);
    });
    return () => { cancelled = true; };
  }, [coverArtId]);

  const onLayerLoad = (layer: Layer) => {
    Animated.timing(layer.opacity, {toValue: 1, duration: FADE_MS, useNativeDriver: true}).start(() => {
      // Once the new cover is fully shown, the ones underneath can go.
      setLayers(prev => (prev[prev.length - 1] === layer ? [layer] : prev));
    });
  };

  const at = center ?? {x: size.w / 2, y: size.h * 0.35};

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.base]}
      pointerEvents="none"
      onLayout={e => setSize({w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height})}>
      {size.w > 0 && (
        <>
          {/* Under the covers: shown while the first cover loads, or if it cannot. */}
          <TintFallback tint={tint} width={size.w} height={size.h} />
          {layers.map(layer => (
            <CoverLayer
              key={layer.key}
              layer={layer}
              width={size.w}
              height={size.h}
              center={at}
              onLoad={() => onLayerLoad(layer)}
            />
          ))}
          {/* Darker towards the controls so white text stays readable. */}
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.5)']}
            locations={[0.35, 1]}
            style={StyleSheet.absoluteFill}
          />
        </>
      )}
    </View>
  );
}

export default React.memo(PlayerBackground);

const styles = StyleSheet.create({
  base: {backgroundColor: BASE},
  square: {position: 'absolute'},
  dim: {backgroundColor: '#000'},
});
