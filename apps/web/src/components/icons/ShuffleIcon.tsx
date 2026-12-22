/**
 * @file ShuffleIcon.tsx
 * @description Web port of the mobile icon (same artwork). Three-state shuffle: off (« in order »: two
 *   straight arrows, #21), on (dot), magic (sparkle + dot). Each state has its own drawing, as Repeat.
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */

import { colors } from '../../theme/tokens.ts';

type ShuffleMode = 'off' | 'on' | 'magic';

type Props = {
  mode?: ShuffleMode;
  size?: number;
  color?: string;
};

const STAR = 'M7.5 0 C7.5 0 7.0 3.5 5.3 5.3 C3.5 7.0 0 7.5 0 7.5 C0 7.5 3.5 8.0 5.3 9.7 C7.0 11.5 7.5 15 7.5 15 C7.5 15 8.0 11.5 9.7 9.7 C11.5 8.0 15 7.5 15 7.5 C15 7.5 11.5 7.0 9.7 5.3 C8.0 3.5 7.5 0 7.5 0 Z';

export function ShuffleIcon({ mode = 'off', size = 22, color }: Props) {
  const isActive = mode !== 'off';
  const isMagic = mode === 'magic';
  const col = color ?? (isActive ? colors.accent : colors.iconInactive);
  return (
    <span className="icon-mode">
      {isMagic ? (
        <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24">
          <g transform="translate(6,6) scale(0.75)">
            <path d="m18 14 4 4-4 4m0-20 4 4-4 4" stroke={col} strokeWidth={2.66} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22" stroke={col} strokeWidth={2.66} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45" stroke={col} strokeWidth={2.66} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </g>
          <path d={STAR} fill={col} />
        </svg>
      ) : isActive ? (
        <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24">
          <path d="m18 14 4 4-4 4m0-20 4 4-4 4" stroke={col} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22" stroke={col} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M2 6h1.972a4 4 0 0 1 3.6 2.2" stroke={col} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45" stroke={col} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      ) : (
        <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24">
          <path d="m18 14 4 4-4 4m0-20 4 4-4 4M2 6h20M2 18h20" stroke={col} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      )}
      {isActive && <span className="icon-dot" />}
    </span>
  );
}
