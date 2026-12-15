/**
 * @file DetailActions.tsx
 * @description Phone parts of a detail page, as in the app: the round "⋯" at the
 *   top right of the bar, the row of round actions under Play (Add, Download,
 *   More) and the format badge ("MP3 128", "FLAC").
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import type { CardItem, Song } from '@musonic/core';
import type { MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { tr } from '../i18n/index.ts';
import { useItemMenu } from '../hooks/useItemMenu.tsx';
import { DotsHorizontalIcon } from './icons/DotsHorizontalIcon.tsx';

export function QualityBadge({ label }: { label: string }) {
  return (
    <span className="quality-badge" aria-label={tr.page.quality(label)}>
      {label}
    </span>
  );
}

/** One round action with its label under it ("Add", "Download"…). */
export function RoundAction({ icon, label, onClick, active, disabled }: {
  icon: ReactNode;
  label: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  /** Accent label (e.g. "Added"). */
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button type="button" className={'round-action' + (active ? ' is-active' : '')} onClick={onClick} disabled={disabled} aria-label={label}>
      <span className="round-action-disc">{icon}</span>
      <span className="round-action-label">{label}</span>
    </button>
  );
}

/**
 * The phone bar's right corner (round buttons). Put on the body: a page isolates its layers
 * (for the blurred cover behind it), which would keep the buttons under the bar's backdrop.
 */
export function PhoneTopRight({ children }: { children: ReactNode }) {
  return createPortal(<div className="phone-top-right">{children}</div>, document.body);
}

/** The round "⋯" of the phone's top bar, at the right (the Back button is at the left). */
export function TopMoreButton({ item, list }: { item: CardItem; list?: Song[] }) {
  const { open, menu } = useItemMenu(item, list);
  return (
    <>
      <PhoneTopRight>
        <button type="button" className="glass-round-btn" onClick={open} aria-haspopup="menu" aria-label={tr.library.more} title={tr.library.more}>
          <DotsHorizontalIcon size={20} />
        </button>
      </PhoneTopRight>
      {menu}
    </>
  );
}
