/**
 * @file AvatarMotif.tsx
 * @description One of the avatar's motifs (ADR-039), drawn from the stroke paths of
 *   `@musonic/core/avatar`, so the app and the web player draw the same one.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */
import React from 'react';
import Svg, {Path} from 'react-native-svg';

type Props = {paths: string[]; size: number; color: string};

export default function AvatarMotif({paths, size, color}: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {paths.map(d => (
        <Path key={d} d={d} stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
    </Svg>
  );
}
