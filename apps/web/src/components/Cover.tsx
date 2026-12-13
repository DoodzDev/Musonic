/**
 * @file Cover.tsx
 * @description Cover art loaded at the size it is displayed, with a quiet placeholder.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { useState, type ReactNode } from 'react';
import { usePlaylistCover } from '../lib/playlistCover.ts';
import { downloads, offlineCoverUrl } from '../lib/offline.ts';
import { useApp } from '../context/AppContext.tsx';

interface Props {
  coverArt?: string;
  /** Tried when `coverArt` fails, e.g. an album cover for an artist without a picture. */
  fallbackCoverArt?: string;
  /** Displayed size in CSS pixels; the image is requested at twice that for sharp screens. */
  size: number;
  round?: boolean;
  className?: string;
  /** Shown when there is no image at all. */
  placeholder?: ReactNode;
  eager?: boolean;
  /** A playlist: the cover chosen for it in this browser, if any, comes first. */
  playlistId?: string;
}

export function Cover({ coverArt, fallbackCoverArt, size, round, className, placeholder, eager, playlistId }: Props) {
  const { client } = useApp();
  const own = usePlaylistCover(playlistId);
  const [failed, setFailed] = useState<string[]>([]);
  const source = [coverArt, fallbackCoverArt].find((id) => id && !failed.includes(id));
  // A downloaded song's cover is kept in this browser: shown even without a network.
  downloads.use();
  const kept = source ? offlineCoverUrl(source) : null;
  // Request a standard size so the server and the browser can cache it.
  // Cards (161-240 px) get 450: 600 was nearly three times what a card shows.
  const requested = size <= 64 ? 128 : size <= 160 ? 300 : size <= 240 ? 450 : 600;

  return (
    <span className={`cover${round ? ' is-round' : ''}${className ? ` ${className}` : ''}`}>
      {own ? (
        <img src={own} alt="" decoding="async" />
      ) : source ? (
        <img
          key={source}
          src={kept ?? client.coverArtUrl(source, requested)}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed((f) => [...f, source])}
        />
      ) : (
        <span className="cover-placeholder" aria-hidden="true">{placeholder}</span>
      )}
    </span>
  );
}
