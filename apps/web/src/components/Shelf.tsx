/**
 * @file Shelf.tsx
 * @description A titled row of cards. Shows one line; extra cards are hidden by the grid.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import type { ReactNode } from 'react';
import type { CardItem, Song } from '@musonic/core';
import { Card } from './Card.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { describe } from './cardModel.ts';

interface Props {
  title: string;
  subtitle?: string;
  items: CardItem[];
  /** Wrap on several lines instead of a single row (discography). */
  wrap?: boolean;
  /** Button at the right of the title ("See all"). */
  action?: ReactNode;
  /** Special tiles before the items ("Ma Musique"). */
  leading?: ReactNode;
  /** Line under each card's title, when not "kind · artist". */
  subOf?: (item: CardItem) => string | undefined;
  /** Phone: a Play disc on each cover (the app's "Recently played"). */
  plays?: boolean;
}

export function Shelf({ title, subtitle, items, wrap, action, leading, subOf, plays }: Props) {
  const songs: Song[] = items.flatMap((i) => (i.type === 'song' ? [i.song] : []));
  return (
    <section className={'shelf' + (plays ? ' shelf-plays' : '')}>
      <header className={'shelf-head' + (action ? ' shelf-head-row' : '')}>
        <span className="shelf-titles">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </span>
        {action}
      </header>
      <div className={wrap ? 'shelf-grid' : 'shelf-row'}>
        {leading}
        {items.map((item) => (
          <ErrorBoundary key={describe(item).key} fallback={null}>
            <Card item={item} list={songs.length ? songs : undefined} sub={subOf?.(item)} />
          </ErrorBoundary>
        ))}
      </div>
    </section>
  );
}
