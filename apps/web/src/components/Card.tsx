/**
 * @file Card.tsx
 * @description Home cards (square or round) and quick access tiles, with a play button on hover.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import type { Album, CardItem, Song } from '@musonic/core';
import { Link } from 'react-router';
import { tr } from '../i18n/index.ts';
import { usePlayItem } from '../player/usePlayItem.ts';
import { useCardMenu } from './CardMenu.tsx';
import { describe } from './cardModel.ts';
import { Cover } from './Cover.tsx';
import { HeartIcon } from './icons/HeartIcon.tsx';
import { PlayIcon } from './icons/PlayIcon.tsx';
import { SparkleIcon } from './icons/SparkleIcon.tsx';
import { CloudIcon } from './icons/CloudIcon.tsx';
import { LikedCover } from './LikedCover.tsx';

const t = tr.card;

export function Artwork({ item, size }: { item: CardItem; size: number }) {
  switch (item.type) {
    case 'album':
      return <Cover coverArt={item.album.coverArt} size={size} />;
    case 'artist':
      return <Cover coverArt={item.artist.coverArt} fallbackCoverArt={item.fallbackCoverArt} size={size} round placeholder={item.artist.name.slice(0, 1)} />;
    case 'playlist':
      return <Cover coverArt={item.playlist.coverArt} playlistId={item.playlist.id} size={size} />;
    case 'song':
      return <Cover coverArt={item.song.coverArt} size={size} />;
    case 'liked':
      return <LikedCover size={size} />;
    case 'mix':
      return (
        <span className="cover cover-mosaic">
          {[0, 1, 2, 3].map((i) => (
            <Cover key={i} coverArt={item.covers[i % Math.max(1, item.covers.length)]} size={size / 2} />
          ))}
        </span>
      );
  }
}

interface CardProps {
  item: CardItem;
  /** Songs of the shelf, so a song card plays the whole row from that song. */
  list?: Song[];
  /** Line under the title in place of "kind · artist" (an artist's releases: the year, as the app). */
  sub?: string;
}

export function Card({ item, list, sub }: CardProps) {
  const play = usePlayItem();
  const d = describe(item);
  const { onContextMenu, menu } = useCardMenu(item, list);
  const round = item.type === 'artist';
  const body = (
    <>
      <span className="card-art">
        <Artwork item={item} size={180} />
        {item.type === 'mix' && (
          <span className="badge badge-magic">
            <SparkleIcon size={11} /> {t.magic}
          </span>
        )}
      </span>
      <span className="card-text">
        <span className="card-title">{d.title}</span>
        <span className="card-sub">{sub ?? d.subtitle}</span>
      </span>
    </>
  );

  return (
    <div className={`card${round ? ' card-round' : ''}`} onContextMenu={onContextMenu}>
      {d.to ? (
        <Link to={d.to} className="card-link">{body}</Link>
      ) : (
        <button type="button" className="card-link" onClick={() => void play(item, list)}>{body}</button>
      )}
      <button type="button" className="card-play" onClick={() => void play(item, list)} aria-label={t.play(d.title)}>
        <PlayIcon size={18} color="currentColor" />
      </button>
      {menu}
    </div>
  );
}

/** The app's "For you" card: an online album, its cover filling a tall card, "Online" at the
 *  top, title and artist over a dark fade at the bottom with a white Play disc. */
export function ForYouCard({ album }: { album: Album }) {
  const play = usePlayItem();
  const item: CardItem = { type: 'album', album };
  const d = describe(item);
  const { onContextMenu, menu } = useCardMenu(item);
  return (
    <div className="foryou" onContextMenu={onContextMenu}>
      <Link to={`/album/${album.id}`} className="foryou-link" aria-label={`${d.title}, ${d.subtitle}, ${tr.home.online}`}>
        <Cover coverArt={album.coverArt} size={600} className="foryou-cover" />
        <span className="foryou-pill">
          <CloudIcon size={13} /> {tr.home.online}
        </span>
        <span className="foryou-bottom">
          <span className="foryou-text">
            <span className="foryou-title">{d.title}</span>
            <span className="foryou-sub">{d.subtitle}</span>
          </span>
        </span>
      </Link>
      <button type="button" className="foryou-play" onClick={() => void play(item)} aria-label={t.play(d.title)}>
        <PlayIcon size={16} color="#000" />
      </button>
      {menu}
    </div>
  );
}

/** Liked Songs tile of the mobile Home: violet tint and a white heart in a light square. */
function TileArt({ item }: { item: CardItem }) {
  if (item.type !== 'liked') return <Artwork item={item} size={64} />;
  return (
    <span className="tile-icon">
      <HeartIcon size={26} color="#fff" filled />
    </span>
  );
}

export function QuickTile({ item }: { item: CardItem }) {
  const play = usePlayItem();
  const d = describe(item);
  const { onContextMenu, menu } = useCardMenu(item);
  return (
    <div className={`tile${item.type === 'liked' ? ' tile-liked' : ''}`} onContextMenu={onContextMenu}>
      {d.to ? (
        <Link to={d.to} className="tile-link">
          <TileArt item={item} />
          <span className="tile-text">
            <span className="tile-title">{d.title}</span>
            <span className="tile-kind">{d.kind}</span>
          </span>
        </Link>
      ) : (
        <span className="tile-link">
          <TileArt item={item} />
          <span className="tile-text">
            <span className="tile-title">{d.title}</span>
            <span className="tile-kind">{d.kind}</span>
          </span>
        </span>
      )}
      <button type="button" className="tile-play" onClick={() => void play(item)} aria-label={t.play(d.title)}>
        <PlayIcon size={15} color="currentColor" />
      </button>
      {menu}
    </div>
  );
}
