/**
 * @file ItemMoreButton.tsx
 * @description The ⋯ button of an album or artist page: opens the card menu (play next,
 *   add to a playlist, download, add to the library, pin…), as the app's ⋯ on these pages.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import type { CardItem, Song } from '@musonic/core';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { tr } from '../i18n/index.ts';
import { CardMenu } from './CardMenu.tsx';
import { DotsHorizontalIcon } from './icons/DotsHorizontalIcon.tsx';

export function ItemMoreButton({ item, list }: { item: CardItem; list?: Song[] }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        type="button"
        className="icon-btn page-more"
        aria-haspopup="menu"
        aria-label={tr.library.more}
        title={tr.library.more}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.bottom + 6 });
        }}>
        <DotsHorizontalIcon size={26} />
      </button>
      {at && createPortal(<CardMenu target={{ item, list, x: at.x, y: at.y }} onClose={() => setAt(null)} />, document.body)}
    </>
  );
}
