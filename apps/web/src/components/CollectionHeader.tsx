/**
 * @file CollectionHeader.tsx
 * @description Header of a playlist, album, artist or liked songs page, plus its Play button.
 *   In a playlist's edit mode the title and description become fields in place.
 *   On a phone it takes the app's layout: blurred cover behind, centred cover and
 *   title, the artist in orange, a wide Play button and the shuffle switch beside it.
 * @author DoodzProg
 * @version 0.2.0
 * @license CC-BY-NC-4.0
 */

import { useSetPageTitle } from '../lib/pageTitle.ts';
import type { ReactNode } from 'react';
import { tr } from '../i18n/index.ts';
import { PlayIcon } from './icons/PlayIcon.tsx';
import { ShuffleIcon } from './icons/ShuffleIcon.tsx';
import { useIsPhone } from '../hooks/useIsPhone.ts';
import { usePlayer } from '../player/PlayerContext.tsx';

interface Props {
  art: ReactNode;
  eyebrow: string;
  title: string;
  description?: string;
  meta: ReactNode;
  /** Phone: the line under the title (the artist, in orange); `meta` then stays on the computer. */
  byline?: ReactNode;
  /** Phone: what replaces `meta` there (e.g. "Pop · 2018" for an album, as the app). */
  phoneMeta?: ReactNode;
  /** Phone: image blurred behind the header (the cover's URL). */
  backdrop?: string;
  /** Phone: the app's round actions (Add, Download, More), centred under Play. */
  phoneActions?: ReactNode;
  onPlay?: () => void;
  canPlay?: boolean;
  /** Extra buttons after Play (rename, delete…). */
  extra?: ReactNode;
  /** Edit mode: the title and description are edited in place. */
  edit?: {
    title: string;
    description: string;
    onTitle: (value: string) => void;
    onDescription: (value: string) => void;
    titleLabel: string;
    descriptionPlaceholder: string;
  };
}

export function CollectionHeader({ art, eyebrow, title, description, meta, byline, phoneMeta, backdrop, phoneActions, onPlay, canPlay = true, extra, edit }: Props) {
  const phone = useIsPhone();
  const player = usePlayer();
  const shuffleLabel = tr.player.shuffle[player.modes.shuffle];
  useSetPageTitle(phone ? title : null);
  return (
    <>
      {phone && backdrop && <div className="collection-backdrop" aria-hidden="true" style={{ backgroundImage: `url("${backdrop}")` }} />}
      <header className="collection-header">
        {art}
        <div className="collection-meta">
          <span className="eyebrow">{eyebrow}</span>
          {edit ? (
            <>
              <input
                className="collection-title-input"
                value={edit.title}
                onChange={(e) => edit.onTitle(e.target.value)}
                aria-label={edit.titleLabel}
                autoFocus
              />
              <textarea
                className="collection-description-input"
                value={edit.description}
                onChange={(e) => edit.onDescription(e.target.value)}
                placeholder={edit.descriptionPlaceholder}
                aria-label={edit.descriptionPlaceholder}
                rows={2}
              />
            </>
          ) : (
            <>
              <h1>{title}</h1>
              {phone && byline && <span className="collection-byline">{byline}</span>}
              {description && <p className="collection-description">{description}</p>}
            </>
          )}
          <span className="collection-stats">{phone && byline ? (phoneMeta ?? meta) : meta}</span>
        </div>
      </header>
      {(onPlay || extra) && (
        <div className="actions">
          {onPlay && (
            <button type="button" className="btn-primary btn-play" onClick={onPlay} disabled={!canPlay}>
              <PlayIcon size={16} color="currentColor" /> {tr.page.play}
            </button>
          )}
          {phone && onPlay && (
            <button
              type="button"
              className={'btn-shuffle' + (player.modes.shuffle !== 'off' ? ' is-on' : '')}
              onClick={player.cycleShuffle}
              aria-label={shuffleLabel}
              title={shuffleLabel}>
              <ShuffleIcon mode={player.modes.shuffle} size={24} />
            </button>
          )}
          {extra}
        </div>
      )}
      {phone && phoneActions && <div className="round-actions">{phoneActions}</div>}
    </>
  );
}

export function PageStatus({ status }: { status: 'loading' | 'error' }) {
  return <p className="page muted">{status === 'loading' ? tr.page.loading : tr.page.error}</p>;
}
