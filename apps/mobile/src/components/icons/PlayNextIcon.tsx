/**
 * @file PlayNextIcon.tsx
 * @description Play next: the queue's lines with a play mark at the top (the song goes first),
 *   companion of QueueAddIcon (the song goes last).
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React from 'react';
import Svg, {Path} from 'react-native-svg';

type Props = {size?: number; color?: string};

export default function PlayNextIcon({size = 24, color = '#B3B3B3'}: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M15 2.5 L21 6 L15 9.5 Z" fill={color} />
      <Path d="M3 6 H11" stroke={color} strokeWidth={2} strokeLinecap="round" />
      <Path d="M3 12.5 H18" stroke={color} strokeWidth={2} strokeLinecap="round" />
      <Path d="M3 19 H18" stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}
