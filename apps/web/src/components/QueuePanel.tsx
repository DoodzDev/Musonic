/**
 * @file QueuePanel.tsx
 * @description Right-hand queue panel, in the same zones as the mobile queue:
 *   now playing, added by you, next from the context (with Magic suggestions)
 *   and autoplay. Clicking a track plays it at once, every other one keeps its
 *   place (ADR-009 D5, as the app); each track to come can be removed or
 *   dragged to another place (a track dropped among "added by you" becomes one
 *   of them, like on mobile). On a phone, dragged by its handle with a finger.
 *   As in the app: three mode tiles (Shuffle, Repeat, Autoplay) under the
 *   current track, and "Edit" to select tracks (play them next, remove them)
 *   or clear everything, with Undo in a toast.
 * @author DoodzProg
 * @version 0.4.1
 * @license CC-BY-NC-4.0
 */

import { useEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { entryKey } from '@musonic/core/playback';
import { tr } from '../i18n/index.ts';
import { usePlayer, type WebTrack } from '../player/PlayerContext.tsx';
import { Cover } from './Cover.tsx';
import { Equalizer } from './Equalizer.tsx';
import { CloseIcon } from './icons/CloseIcon.tsx';
import { DragHandleIcon } from './icons/DragHandleIcon.tsx';
import { useIsPhone } from '../hooks/useIsPhone.ts';
import { SparkleIcon } from './icons/SparkleIcon.tsx';
import { ShuffleIcon } from './icons/ShuffleIcon.tsx';
import { RepeatIcon } from './icons/RepeatIcon.tsx';
import { InfinityIcon } from './icons/InfinityIcon.tsx';
import { Icon } from '@musonic/icons';
import { useConnect } from '../player/ConnectContext.ts';
import { JamDialog } from './JamDialog.tsx';
import { toast } from '../lib/toast.ts';

const t = tr.queue;

/** Track being dragged and where it would land. */
interface Drag {
  key: string;
  over: string | null;
  after: boolean;
}

interface DragProps {
  drag: Drag | null;
  setDrag: (drag: Drag | null) => void;
  /** Phone: a finger on the handle starts a drag. */
  touch?: TouchDrag;
}

/** Drag with a finger (phone): the browser's drag and drop does not work with touch. */
interface TouchDrag {
  start: (key: string, event: ReactPointerEvent<HTMLButtonElement>) => void;
  /** Vertical offset of the dragged row, so it follows the finger. */
  offset: number;
}

/** Near the top or bottom of the list, it scrolls by itself while dragging. */
const EDGE = 56;

function useTouchDrag(move: (key: string, over: string, after: boolean) => void, setDrag: (drag: Drag | null) => void): TouchDrag {
  const [offset, setOffset] = useState(0);
  const state = useRef<{ key: string; startY: number; startScroll: number; y: number; x: number; box: HTMLElement | null; over: string | null; after: boolean; frame: number } | null>(null);

  useEffect(() => () => {
    if (state.current) cancelAnimationFrame(state.current.frame);
  }, []);

  function locate() {
    const s = state.current;
    if (!s) return;
    // The lifted row is under the finger: look through it, at the row beneath.
    const row = document
      .elementsFromPoint(s.x, s.y)
      .map((el) => el.closest<HTMLElement>('[data-entry]'))
      .find((el) => el && el.dataset.entry !== s.key);
    const key = row?.dataset.entry;
    if (row && key) {
      const box = row.getBoundingClientRect();
      s.over = key;
      s.after = s.y > box.top + box.height / 2;
    }
    setDrag({ key: s.key, over: s.over, after: s.after });
    setOffset(s.y - s.startY + (s.box ? s.box.scrollTop - s.startScroll : 0));
  }

  function tick() {
    const s = state.current;
    if (!s) return;
    if (s.box) {
      const box = s.box.getBoundingClientRect();
      const speed = s.y < box.top + EDGE ? -(box.top + EDGE - s.y) / 4 : s.y > box.bottom - EDGE ? (s.y - box.bottom + EDGE) / 4 : 0;
      if (speed !== 0) {
        s.box.scrollTop += speed;
        locate();
      }
    }
    s.frame = requestAnimationFrame(tick);
  }

  function start(key: string, event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const box = handle.closest<HTMLElement>('.full-panel, .queue-panel');
    state.current = { key, startY: event.clientY, startScroll: box?.scrollTop ?? 0, y: event.clientY, x: event.clientX, box, over: null, after: false, frame: 0 };
    setDrag({ key, over: null, after: false });
    setOffset(0);
    state.current.frame = requestAnimationFrame(tick);

    const onMove = (e: PointerEvent) => {
      const s = state.current;
      if (!s) return;
      s.x = e.clientX;
      s.y = e.clientY;
      locate();
    };
    const finish = (drop: boolean) => {
      const s = state.current;
      state.current = null;
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('touchmove', holdScroll);
      if (s) cancelAnimationFrame(s.frame);
      if (drop && s?.over) move(s.key, s.over, s.after);
      setDrag(null);
      setOffset(0);
    };
    // iOS may still scroll the list under the finger: refused as long as the drag lasts.
    const holdScroll = (e: TouchEvent) => e.preventDefault();
    document.addEventListener('touchmove', holdScroll, { passive: false });
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
  }

  return { start, offset };
}

/** The app's selection circle: hollow, or filled with the accent and a check. */
function SelectCircle({ selected }: { selected: boolean }) {
  return (
    <svg className="queue-select" width={22} height={22} viewBox="0 0 24 24" aria-hidden="true">
      {selected ? (
        <>
          <circle cx={12} cy={12} r={12} fill="var(--accent)" />
          <path d="M7 12.5l3.5 3.5L17.5 8.5" stroke="#000" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </>
      ) : (
        <circle cx={12} cy={12} r={11.25} stroke="rgba(255,255,255,0.45)" strokeWidth={1.5} fill="none" />
      )}
    </svg>
  );
}

/** "Edit" mode: a click selects the track instead of playing it. */
interface Selection {
  selected: Set<string>;
  toggle: (key: string) => void;
}

function Row({ track, current, drag, setDrag, touch, selection }: { track: WebTrack; current?: boolean; selection?: Selection } & Partial<DragProps>) {
  const { jumpTo, remove, move, playing } = usePlayer();
  const key = entryKey(track);
  const draggable = !current && !!setDrag && !touch;
  const dragged = drag?.key === key;
  const target = drag && drag.key !== key && drag.over === key ? (drag.after ? ' drop-after' : ' drop-before') : '';

  function onDragOver(event: DragEvent<HTMLLIElement>) {
    if (!drag || !setDrag || current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    if (drag.over !== key || drag.after !== after) setDrag({ ...drag, over: key, after });
  }

  return (
    <li
      className={'queue-row' + (current ? ' is-current' : '') + (dragged ? ' is-dragging' : '') + (dragged && touch ? ' is-lifted' : '') + target}
      data-entry={current ? undefined : key}
      style={dragged && touch ? { transform: `translateY(${touch.offset}px)` } : undefined}
      draggable={draggable}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', track.title);
        setDrag?.({ key, over: null, after: false });
      }}
      onDragOver={onDragOver}
      onDrop={(event) => {
        event.preventDefault();
        if (drag && drag.over) move(drag.key, drag.over, drag.after);
        setDrag?.(null);
      }}
      onDragEnd={() => setDrag?.(null)}>
      <button
        type="button"
        className="queue-play"
        onClick={() => {
          if (current) return;
          if (selection) selection.toggle(key);
          else jumpTo(key);
        }}
        disabled={current}
        aria-pressed={selection && !current ? selection.selected.has(key) : undefined}
        aria-label={selection && !current ? t.select(track.title) : `${t.play} ${track.title}`}>
        {selection && !current && <SelectCircle selected={selection.selected.has(key)} />}
        <Cover coverArt={track.coverArt} size={40} className="cover-40" />
        <span className="item-text">
          <span className={'item-title' + (current ? ' is-playing' : '')}>{track.title}</span>
          <span className="item-sub">
            {track.isMagic && (
              <span className="queue-magic" title={t.magic}><SparkleIcon size={11} /> {t.magic} · </span>
            )}
            {track.artist}
          </span>
        </span>
        {current && <Equalizer playing={playing} label={tr.table.nowPlaying} />}
      </button>
      {!current && !selection && (
        <button type="button" className="icon-btn queue-remove" onClick={() => remove(key)} aria-label={`${t.remove} ${track.title}`} title={t.remove}>
          <CloseIcon size={16} />
        </button>
      )}
      {!current && touch && (
        <button
          type="button"
          className="icon-btn queue-handle"
          onPointerDown={(event) => touch.start(key, event)}
          onClick={(event) => event.preventDefault()}
          aria-label={`${t.move} ${track.title}`}
          title={t.move}>
          <DragHandleIcon size={20} />
        </button>
      )}
    </li>
  );
}

function Section({ title, tracks, action, drag, setDrag, touch, selection }: { title: string; tracks: WebTrack[]; action?: React.ReactNode; selection?: Selection } & DragProps) {
  if (tracks.length === 0) return null;
  return (
    <section className="queue-section">
      <div className="queue-section-head">
        <h3 className="section-label">{title}</h3>
        {action}
      </div>
      <ul className="queue-list">
        {tracks.map((track) => <Row key={entryKey(track)} track={track} drag={drag} setDrag={setDrag} touch={touch} selection={selection} />)}
      </ul>
    </section>
  );
}

/** Shuffle, Repeat, Autoplay and the Jam (Musonic Server), as the app's tiles under the current track. */
function ModeTiles() {
  const { modes, cycleShuffle, cycleRepeat, autoplay, setAutoplay } = usePlayer();
  const jam = useConnect()?.snapshot.jam;
  const [jamOpen, setJamOpen] = useState(false);
  const tile = (label: string, active: boolean, onClick: () => void, icon: React.ReactNode, state: string) => (
    <button type="button" className={'queue-tile' + (active ? ' is-active' : '')} onClick={onClick} aria-pressed={active} title={state}>
      {icon}
      <span>{label}</span>
    </button>
  );
  return (
    <div className="queue-tiles">
      {tile(t.shuffleTile, modes.shuffle !== 'off', cycleShuffle, <ShuffleIcon mode={modes.shuffle} size={18} />, tr.player.shuffle[modes.shuffle])}
      {tile(t.repeatTile, modes.repeat !== 'none', cycleRepeat, <RepeatIcon mode={modes.repeat} size={18} />, tr.player.repeat[modes.repeat])}
      {tile(t.autoplayTile, autoplay, () => setAutoplay(!autoplay), <InfinityIcon size={18} />, t.autoplayTile)}
      {jam !== undefined && tile(tr.jam.tile, !!jam, () => setJamOpen(true), <Icon name="people" size={18} />, tr.jam.title)}
      {jamOpen && <JamDialog jam={jam ?? null} onClose={() => setJamOpen(false)} />}
    </div>
  );
}

export function QueuePanel() {
  const { queue, current, clearQueue, undoClear, removeMany, moveToTop, setPanel, move } = usePlayer();
  const phone = useIsPhone();
  const empty = !current && queue.userQueue.length + queue.upcoming.length + queue.autoplay.length === 0;
  const hasUpcoming = queue.userQueue.length + queue.upcoming.length + queue.autoplay.length > 0;
  const [drag, setDrag] = useState<Drag | null>(null);
  const touchDrag = useTouchDrag(move, setDrag);
  const dnd = { drag, setDrag, touch: phone ? touchDrag : undefined };
  const [editingAsked, setEditing] = useState(false);
  // Nothing left to edit: the mode ends by itself.
  const editing = editingAsked && hasUpcoming;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const selection: Selection | undefined = editing
    ? {
        selected,
        toggle: (key) =>
          setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
          }),
      }
    : undefined;
  const stopEditing = () => {
    setEditing(false);
    setSelected(new Set());
  };
  // A selected track that played or left the queue is no longer selected.
  const keys = new Set([...queue.userQueue, ...queue.upcoming, ...queue.autoplay].map(entryKey));
  const chosen = [...selected].filter((k) => keys.has(k));

  // "Edit" sits by the first list to come, as in the app (beside "Up next").
  const editButton = (
    <button type="button" className={'queue-edit' + (editing ? ' is-on' : '')} onClick={() => (editing ? stopEditing() : setEditing(true))}>
      {editing ? t.done : t.modify}
    </button>
  );
  const firstZone = queue.userQueue.length > 0 ? 'user' : queue.upcoming.length > 0 ? 'next' : 'auto';

  function clearAll() {
    clearQueue();
    stopEditing();
    toast(t.cleared, { label: t.undo, run: undoClear });
  }

  return (
    <div className="queue" aria-label={t.title}>
      <div className="queue-head">
        <h2 className="queue-title">{t.title}</h2>
        <button type="button" className="icon-btn" onClick={() => setPanel(null)} aria-label={t.close} title={t.close}>
          <CloseIcon size={18} />
        </button>
      </div>

      {empty ? (
        <p className="queue-empty muted">{t.empty}</p>
      ) : (
        <>
          {current && (
            <section className="queue-section">
              <h3 className="section-label">{t.nowPlaying}</h3>
              <ul className="queue-list"><Row track={current} current /></ul>
              <ModeTiles />
            </section>
          )}
          <Section title={t.addedByYou} tracks={queue.userQueue} {...dnd} selection={selection} action={firstZone === 'user' ? editButton : undefined} />
          <Section title={t.next} tracks={queue.upcoming} {...dnd} selection={selection} action={firstZone === 'next' ? editButton : undefined} />
          <Section title={t.autoplay} tracks={queue.autoplay} {...dnd} selection={selection} action={firstZone === 'auto' ? editButton : undefined} />
          {editing && (
            <div className="queue-actions">
              {chosen.length > 0 ? (
                <>
                  <button type="button" className="queue-action" onClick={() => { moveToTop(chosen); stopEditing(); }}>
                    {t.playNext}
                  </button>
                  <button type="button" className="queue-action is-danger" onClick={() => { removeMany(chosen); stopEditing(); }}>
                    {t.removeCount(chosen.length)}
                  </button>
                </>
              ) : (
                <button type="button" className="queue-action is-danger" onClick={clearAll}>{t.clear}</button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
