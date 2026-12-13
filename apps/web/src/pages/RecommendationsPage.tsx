/**
 * @file RecommendationsPage.tsx
 * @description "Recommended for you", reached from Liked Songs, as in the app:
 *   the top songs of three liked artists picked at random and the server's
 *   similar songs of five liked songs, without what is already liked, shuffled,
 *   up to 50. "New suggestions" draws new seeds. The app asks Deezer for the top
 *   songs itself; a browser cannot (CORS), so the server's getTopSongs answers.
 * @author DoodzProg
 * @version 0.1.0
 * @license CC-BY-NC-4.0
 */

import { useEffect, useState } from 'react';
import type { Song, SubsonicClient } from '@musonic/core';
import { CollectionHeader } from '../components/CollectionHeader.tsx';
import { TrackTable } from '../components/TrackTable.tsx';
import { SparkleIcon } from '../components/icons/SparkleIcon.tsx';
import { useApp } from '../context/AppContext.tsx';
import { tr } from '../i18n/index.ts';
import { usePlayer } from '../player/PlayerContext.tsx';

const t = tr.recommendations;
const MAX = 50;
const SEED_ARTISTS = 3;
const SEED_SONGS = 5;
const SOURCE = 'recommendations';

function shuffled<T>(list: T[]): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

interface Recos {
  songs: Song[];
  seeds: string[];
}

async function build(client: SubsonicClient): Promise<Recos> {
  const liked = (await client.getStarred()).song;
  const seen = new Set(liked.map((s) => s.id));
  // Several artists are joined with " • ": each one seeds on its own.
  const names = [...new Set(liked.flatMap((s) => (s.artist ?? '').split('•').map((a) => a.trim())).filter(Boolean))];
  const seeds = shuffled(names).slice(0, SEED_ARTISTS);
  const seedSongs = shuffled(liked.filter((s) => !s.id.startsWith('ext-'))).slice(0, SEED_SONGS);
  const pool: Song[] = [];
  const add = (songs: Song[]) => {
    for (const s of songs) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      pool.push(s);
    }
  };
  await Promise.allSettled([
    ...seeds.map((name) => client.getTopSongs(name, 10).then(add)),
    ...seedSongs.map((s) => client.getSimilarSongs(s.id, 10).then(add)),
  ]);
  return { songs: shuffled(pool).slice(0, MAX), seeds };
}

export function RecommendationsPage() {
  const { client } = useApp();
  const { playSongs } = usePlayer();
  const [round, setRound] = useState(0);
  const [state, setState] = useState<{ round: number; recos: Recos | null; failed: boolean }>({ round: -1, recos: null, failed: false });
  const loading = state.round !== round;

  useEffect(() => {
    let alive = true;
    build(client)
      .then((recos) => alive && setState({ round, recos, failed: false }))
      .catch(() => alive && setState({ round, recos: null, failed: true }));
    return () => {
      alive = false;
    };
  }, [client, round]);

  const songs = loading ? [] : state.recos?.songs ?? [];
  const seeds = state.recos?.seeds ?? [];

  return (
    <div className="page">
      <CollectionHeader
        art={<span className="cover cover-hero reco-art"><SparkleIcon size={72} /></span>}
        eyebrow={t.eyebrow}
        title={t.heading}
        meta={loading ? t.loading : seeds.length && songs.length ? t.intro(songs.length, seeds) : ''}
        onPlay={() => playSongs(songs, undefined, SOURCE)}
        canPlay={songs.length > 0}
        extra={
          <button type="button" className="btn-quiet" onClick={() => setRound((r) => r + 1)} disabled={loading}>
            {t.refresh}
          </button>
        }
      />
      {loading ? null : songs.length ? (
        <TrackTable songs={songs} sourceId={SOURCE} label={t.heading} />
      ) : (
        <p className="muted">{state.failed ? tr.library.failed : t.empty}</p>
      )}
    </div>
  );
}
