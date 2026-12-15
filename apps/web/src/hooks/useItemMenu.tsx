/**
 * @file useItemMenu.tsx
 * @description Opens an album's, artist's or playlist's menu at a button (a page's "⋯").
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import type { CardItem, Song } from '@musonic/core';
import { useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { CardMenu } from '../components/CardMenu.tsx';

/** Opens the item's menu (the page's "⋯") at a button. */
export function useItemMenu(item: CardItem, list?: Song[]) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const open = (e: MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(at ? null : { x: box.left, y: box.bottom + 6 });
  };
  const menu = at && createPortal(<CardMenu target={{ item, list, x: at.x, y: at.y }} onClose={() => setAt(null)} />, document.body);
  return { open, menu };
}
