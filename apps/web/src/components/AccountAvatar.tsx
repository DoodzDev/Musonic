/**
 * @file AccountAvatar.tsx
 * @description An account's avatar (ADR-039): its letters or its motif on its colour, the
 *   same drawing as the app's (`avatarLook` from @musonic/core). Without a saved avatar,
 *   the initial of the name on orange.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { avatarLook, type Avatar } from '@musonic/core';

export function AccountAvatar({ name, size, avatar }: { name: string; size: number; avatar?: Avatar | null }) {
  const look = avatarLook(avatar, name);
  const two = look.letter.length > 1;
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        fontSize: Math.round(size * (two ? 0.36 : 0.44)),
        background: look.background,
        color: look.foreground,
      }}>
      {look.motif ? (
        <svg width={Math.round(size * 0.56)} height={Math.round(size * 0.56)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          {look.motif.map((d) => (
            <path key={d} d={d} />
          ))}
        </svg>
      ) : (
        look.letter
      )}
    </span>
  );
}
