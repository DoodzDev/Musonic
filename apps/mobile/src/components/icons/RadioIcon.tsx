/**
 * @file RadioIcon.tsx
 * @description A point sending waves on both sides. Used for "Start radio" actions.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React from 'react';
import Svg, {Path} from 'react-native-svg';

type Props = {size?: number; color?: string};

export default function RadioIcon({size = 24, color = '#B3B3B3'}: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 10 A2 2 0 1 0 12 14 A2 2 0 1 0 12 10 Z" fill={color} />
      <Path d="M8.5 8.5 A5 5 0 0 0 8.5 15.5 M15.5 8.5 A5 5 0 0 1 15.5 15.5" stroke={color} strokeWidth={2} strokeLinecap="round" fill="none" />
      <Path d="M5.3 5.3 A9.5 9.5 0 0 0 5.3 18.7 M18.7 5.3 A9.5 9.5 0 0 1 18.7 18.7" stroke={color} strokeWidth={2} strokeLinecap="round" fill="none" />
    </Svg>
  );
}
