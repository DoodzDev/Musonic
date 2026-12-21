import { describe, expect, it } from 'vitest';
import { AVATAR_COLORS, avatarLook, cleanLetters, initialOf } from './avatar.ts';

describe('avatar', () => {
  it('draws the initial on orange when none is saved', () => {
    expect(avatarLook(null, 'doodz')).toEqual({
      letter: 'D',
      background: AVATAR_COLORS.orange.background,
      foreground: AVATAR_COLORS.orange.foreground,
      motif: null,
    });
    expect(initialOf('  émile')).toBe('É');
    expect(initialOf('')).toBe('?');
  });

  it('draws the saved letters, colour and motif', () => {
    const look = avatarLook({ kind: 'motif', letter: 'DZ', color: 'blue', motif: 'hat' }, 'doodz');
    expect(look.letter).toBe('DZ');
    expect(look.background).toBe(AVATAR_COLORS.blue.background);
    expect(look.motif?.length).toBeGreaterThan(0);
    expect(avatarLook({ kind: 'letter', letter: 'DZ', color: 'blue', motif: 'hat' }, 'x').motif).toBeNull();
  });

  it('falls back on what a newer server may send', () => {
    const look = avatarLook({ kind: 'photo', letter: 'D', color: 'purple' }, 'doodz');
    expect([look.background, look.motif]).toEqual([AVATAR_COLORS.orange.background, null]);
  });

  it('keeps two letters or digits, upper case', () => {
    expect(cleanLetters('d!z9')).toBe('DZ');
    expect(cleanLetters('é1')).toBe('É1');
    expect(cleanLetters('  ')).toBe('');
  });
});
