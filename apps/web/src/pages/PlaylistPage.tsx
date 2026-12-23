/**
 * @file PlaylistPage.tsx
 * @description Playlist page: header (with its description), Play button and
 *   the track table. The owner edits it in place: name and description become
 *   fields, songs can be dragged to a new place or removed, then "Done" saves
 *   it all at once (Escape or Cancel drops the changes). The owner can also
 *   delete it. An imported playlist (Musonic Server) opens its import report.
 *   Its "⋯" is the app's playlist sheet (edit, cover, queue, add to a playlist, delete).
 * @author DoodzProg
 * @version 0.6.1
 * @license CC-BY-NC-4.0
 */

import { PhoneTopRight } from '../components/DetailActions.tsx';
import { useEffect, useRef, useState } from 'react';
import type { PlaylistImport, PlaylistWithSongs } from '@musonic/core';
import { useNavigate, useParams } from 'react-router';
import { CollectionHeader, PageStatus } from '../components/CollectionHeader.tsx';
import { Cover } from '../components/Cover.tsx';
import { PlaylistEditor, type EditItem } from '../components/PlaylistEditor.tsx';
import { ImportPlaylistDialog } from '../components/ImportPlaylistDialog.tsx';
import { toast } from '../lib/toast.ts';
import { TrackTable } from '../components/TrackTable.tsx';
import { PlaylistMenu } from '../components/PlaylistMenu.tsx';
import { PlaylistMembersDialog } from '../components/PlaylistMembersDialog.tsx';
import { DotsHorizontalIcon } from '../components/icons/DotsHorizontalIcon.tsx';
import { Icon } from '@musonic/icons';
import { useIsPhone } from '../hooks/useIsPhone.ts';
import { resetPlaylistCover, setPlaylistCover } from '../lib/playlistCover.ts';
import { useApp } from '../context/AppContext.tsx';
import { TTL_SHORT, useCachedQuery } from '../hooks/useCachedQuery.ts';
import { tr } from '../i18n/index.ts';
import { formatTotal } from '../lib/format.ts';
import { isMusonicServer, useMusonicServer, v1 } from '../lib/musonicApi.ts';
import { usePlayer } from '../player/PlayerContext.tsx';
import { keys } from '../player/usePlayItem.ts';
import { usePlaylistActions } from '../player/usePlaylistActions.ts';

/** The import this playlist came from, if any. */
function useImportOf(playlistId: string): PlaylistImport | null {
  const { session } = useApp();
  const [found, setFound] = useState<PlaylistImport | null>(null);
  useEffect(() => {
    let alive = true;
    void isMusonicServer(session)
      .then((musonic) => (musonic ? v1<PlaylistImport[]>(session, '/v1/playlist-imports') : []))
      .then((all) => alive && setFound(all.find((i) => i.playlistId === playlistId) ?? null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [session, playlistId]);
  return found;
}

/** What the edit mode changes before it is saved. */
interface Draft {
  /** Playlist being edited: opening another one leaves the edit mode. */
  id: string;
  name: string;
  comment: string;
  items: EditItem[];
  /** The playlist's date when the edit began: what others add meanwhile is kept. */
  seen?: string;
}

function draftOf(playlist: PlaylistWithSongs): Draft {
  return { seen: playlist.changed, id: playlist.id, name: playlist.name, comment: playlist.comment ?? '', items: playlist.entry.map((song, key) => ({ key, song })) };
}

export function PlaylistPage() {
  const { id = '' } = useParams();
  const { client, session, cache } = useApp();
  const musonic = useMusonicServer(session);
  const [members, setMembers] = useState(false);
  const { playSongs } = usePlayer();
  const actions = usePlaylistActions();
  const navigate = useNavigate();
  const phone = useIsPhone();
  const [edited, setDraft] = useState<Draft | null>(null);
  const draft = edited?.id === id ? edited : null;
  const [saving, setSaving] = useState(false);
  const [report, setReport] = useState(false);
  const imported = useImportOf(id);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  // Escape leaves the edit mode without saving.
  useEffect(() => {
    if (!draft) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDraft(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [draft]);
  const query = useCachedQuery(keys.playlist(id), TTL_SHORT, () => client.getPlaylist(id));
  if (query.status !== 'ready') return <PageStatus status={query.status} />;
  const playlist = query.data;
  const source = `playlist:${playlist.id}`;
  // Another account's playlist is read-only, unless it is shared with this one (ADR-034).
  const mine = !playlist.owner || playlist.owner === session.username;
  const canEdit = mine || playlist.musonicMember === true;
  const refresh = () => {
    for (const key of [keys.playlists, keys.playlist(playlist.id)]) cache.invalidate(`${session.username}|${key}`);
    window.dispatchEvent(new Event('musonic:library-changed'));
  };

  async function save(current: Draft) {
    const name = current.name.trim();
    if (!name) {
      toast(tr.playlist.emptyName);
      return;
    }
    const ids = current.items.map((it) => it.song.id);
    const songsChanged = ids.length !== playlist.entry.length || ids.some((songId, i) => songId !== playlist.entry[i].id);
    setSaving(true);
    const done = await actions.edit(playlist.id, { name, comment: current.comment.trim(), songIds: songsChanged ? ids : undefined, seen: current.seen });
    setSaving(false);
    if (done === null) toast(tr.library.failed);
    else {
      toast(tr.playlist.saved);
      setDraft(null);
    }
  }

  return (
    <div className="page">
      <CollectionHeader
        art={<Cover coverArt={playlist.coverArt} playlistId={playlist.id} size={208} className="cover-hero" eager />}
        eyebrow={tr.page.playlist}
        title={playlist.name}
        description={playlist.comment}
        meta={tr.page.meta([playlist.musonicMembers ? tr.playlistMembers.by(playlist.owner ?? '', playlist.musonicMembers) : playlist.owner, tr.page.titles(playlist.songCount), formatTotal(playlist.duration)])}
        onPlay={draft ? undefined : () => playSongs(playlist.entry, undefined, source, playlist.name)}
        canPlay={playlist.entry.length > 0}
        edit={
          // The name and the description stay the owner's.
          draft && mine
            ? {
                title: draft.name,
                description: draft.comment,
                onTitle: (name) => setDraft({ ...draft, name }),
                onDescription: (comment) => setDraft({ ...draft, comment }),
                titleLabel: tr.playlist.nameLabel,
                descriptionPlaceholder: tr.playlist.descriptionPlaceholder,
              }
            : undefined
        }
        extra={
          draft ? (
            <>
              <button type="button" className="btn-primary btn-play" disabled={saving} onClick={() => save(draft)}>
                {tr.playlist.done}
              </button>
              <button type="button" className="btn-quiet" disabled={saving} onClick={() => setDraft(null)}>
                {tr.common.cancel}
              </button>
            </>
          ) : (
            <>
              {mine && imported && <button type="button" className="btn-quiet" onClick={() => setReport(true)}>{tr.importPlaylist.report}</button>}
              {phone ? (
                // As the app: a square Edit next to Play and Shuffle, the "⋯" in the top bar.
                canEdit && (
                  <button type="button" className="btn-square" onClick={() => setDraft(draftOf(playlist))} aria-label={tr.playlist.edit} title={tr.playlist.edit}>
                    <Icon name="pencil" size={18} />
                  </button>
                )
              ) : (
              <button
                type="button"
                className="icon-btn page-more"
                aria-haspopup="menu"
                aria-label={tr.playlistMenu.more}
                title={tr.playlistMenu.more}
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  setMenuAt(menuAt ? null : { x: box.left, y: box.bottom + 6 });
                }}>
                <DotsHorizontalIcon size={26} />
              </button>
              )}
            </>
          )
        }
      />
      {phone && !draft && (
        <PhoneTopRight>
          <button
            type="button"
            className="glass-round-btn"
            aria-haspopup="menu"
            aria-label={tr.playlistMenu.more}
            title={tr.playlistMenu.more}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setMenuAt(menuAt ? null : { x: box.left, y: box.bottom + 6 });
            }}>
            <DotsHorizontalIcon size={20} />
          </button>
        </PhoneTopRight>
      )}
      {menuAt && (
        <PlaylistMenu
          playlist={playlist}
          mine={mine}
          canEdit={canEdit}
          onMembers={musonic && canEdit ? () => setMembers(true) : undefined}
          x={menuAt.x}
          y={menuAt.y}
          onClose={() => setMenuAt(null)}
          onEdit={() => setDraft(draftOf(playlist))}
          onPickCover={() => coverInput.current?.click()}
          onResetCover={() => resetPlaylistCover(playlist.id)}
          onDelete={async () => {
            if (!window.confirm(tr.playlist.confirmDelete(playlist.name))) return;
            if ((await actions.remove(playlist.id)) === null) toast(tr.library.failed);
            else {
              toast(tr.playlist.deleted);
              navigate('/library');
            }
          }}
        />
      )}
      <input
        ref={coverInput}
        type="file"
        accept="image/*"
        hidden
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          toast((await setPlaylistCover(playlist.id, file)) ? tr.playlistMenu.coverSaved : tr.playlistMenu.coverFailed);
        }}
      />
      {members && (
        <PlaylistMembersDialog
          playlistId={playlist.id}
          owner={mine}
          onChanged={refresh}
          onLeft={() => {
            toast(tr.playlistMembers.left);
            navigate('/library');
          }}
          onClose={() => setMembers(false)}
        />
      )}
      {report && imported && <ImportPlaylistDialog importId={imported.id} onClose={() => setReport(false)} />}
      {draft ? (
        <PlaylistEditor items={draft.items} onChange={(items) => setDraft({ ...draft, items })} />
      ) : playlist.entry.length ? (
        <TrackTable songs={playlist.entry} sourceId={source} label={playlist.name} playlistId={playlist.id} />
      ) : (
        <p className="muted">{tr.page.empty}</p>
      )}
    </div>
  );
}
