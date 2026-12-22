/**
 * @file HeaderStart.tsx
 * @description The account button of a tab header: the avatar alone (ADR-039), at the
 *   end of the compact bar, right of the title, as in the approved mock-up. The
 *   Settings gear is gone: Settings is in the Profile sheet.
 * @author DoodzProg
 * @version 2.0.0
 * @license CC-BY-NC-4.0
 */
import React from 'react';
import ProfileButton from './ProfileButton';

export default function HeaderStart() {
  return <ProfileButton />;
}
