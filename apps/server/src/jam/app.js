// Guests' page of a Jam (ADR-035): what plays on the host's device, the queue, the lyrics in
// time with it, and the search to add songs when the host allows it. No audio, no account, and
// nothing asked from another site.
(() => {
  'use strict';

  const TEXT = {
    en: {
      jam: (host) => `${host}'s Jam`, queue: 'Up next', lyrics: 'Lyrics', add: 'Add a song', name: 'Your name', nameLabel: 'Your name (optional), shown with the songs you add', search: 'Search a song or an artist',
      added: (name) => `Added by ${name}`, guest: 'Added by a guest', nothing: 'Nothing is playing for now.', emptyQueue: 'The queue is empty.',
      noLyrics: 'No lyrics for this song.', noFound: 'No song found.', ok: 'Added to the queue', over: 'This Jam is over. Thank you for coming!',
      lost: 'Connection lost, trying again…', viewOnly: 'The host no longer takes songs.', nothingPlays: 'The host must start the music first.',
      already: 'This song is already in the queue.', slow: 'That is a lot of songs! Wait a few minutes.', failed: 'It did not work. Try again.', from: 'Lyrics from lrc.red', put: (title) => `Add ${title}`,
    },
    fr: {
      jam: (host) => `Le Jam de ${host}`, queue: 'À suivre', lyrics: 'Paroles', add: 'Ajouter', name: 'Votre nom', nameLabel: 'Votre nom (facultatif), affiché avec les titres que vous ajoutez', search: 'Rechercher un titre, un artiste',
      added: (name) => `Ajouté par ${name}`, guest: 'Ajouté par un invité', nothing: 'Rien ne joue pour le moment.', emptyQueue: 'La file d’attente est vide.',
      noLyrics: 'Pas de paroles pour ce titre.', noFound: 'Aucun titre trouvé.', ok: 'Ajouté à la file d’attente', over: 'Ce Jam est terminé. Merci d’être venu !',
      lost: 'Connexion perdue, nouvel essai…', viewOnly: 'L’hôte ne prend plus de titres.', nothingPlays: 'L’hôte doit d’abord lancer la musique.',
      already: 'Ce titre est déjà dans la file.', slow: 'Cela fait beaucoup de titres ! Attendez quelques minutes.', failed: 'Cela n’a pas marché. Réessayez.', from: 'Paroles de lrc.red', put: (title) => `Ajouter ${title}`,
    },
  };
  const lang = (navigator.language || '').toLowerCase().startsWith('fr') ? 'fr' : 'en';
  const t = TEXT[lang];
  document.documentElement.lang = lang;

  const POLL_MS = 2000;
  const code = location.pathname.split('/')[2] || '';
  const api = `/v1/jam/${encodeURIComponent(code)}`;
  const $ = (id) => document.getElementById(id);
  const make = (tag, className, text) => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text != null) e.textContent = text; // never as HTML: titles and names come from others
    return e;
  };
  const store = {
    get(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* this visit only */ } },
  };
  let guest = store.get('musonic.jam.guest');
  if (!guest) {
    guest = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('musonic.jam.guest', guest);
  }

  let state = null; // the last news
  let anchor = 0; // when the song was at 0, on this page's clock (ms)
  let tab = 'queue';
  let lyricsOf = null; // song whose lyrics are shown
  let lines = [];
  let timer = 0;

  async function ask(path, options) {
    const res = await fetch(api + path, options);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.error || ''), { status: res.status });
    return body;
  }

  // ── What is shown ─────────────────────────────────────────────────────────

  function picture(box, id, size) {
    if (box.dataset.id === (id || '')) return;
    box.dataset.id = id || '';
    box.replaceChildren();
    if (!id) return;
    const img = make('img');
    img.alt = '';
    img.loading = 'lazy';
    img.onerror = () => img.remove();
    img.src = `${api}/cover?id=${encodeURIComponent(id)}&size=${size}`;
    box.append(img);
  }

  function row(song, extra) {
    const li = make('li', 'row');
    const cover = make('div', 'cover');
    picture(cover, song.cover, 100);
    const text = make('div', 'row-text');
    text.append(make('b', '', song.title), make('span', 'sub', song.artist));
    if (song.guest) text.append(make('span', 'by', song.by ? t.added(song.by) : t.guest));
    li.append(cover, text);
    if (extra) li.append(extra);
    return li;
  }

  let queueShown = '';
  function showQueue() {
    const key = JSON.stringify(state.queue);
    if (key === queueShown) return;
    queueShown = key;
    $('queue-list').replaceChildren(...(state.queue.length ? state.queue.map((s) => row(s)) : [make('li', 'empty', t.emptyQueue)]));
  }

  function tabs() {
    const names = state.canAdd ? ['queue', 'lyrics', 'add'] : ['queue', 'lyrics'];
    if (!names.includes(tab)) tab = 'queue';
    const nav = $('tabs');
    if (nav.dataset.names !== names.join()) {
      nav.dataset.names = names.join();
      nav.replaceChildren(...names.map((name) => {
        const b = make('button', '', t[name]);
        b.type = 'button';
        b.role = 'tab';
        b.dataset.tab = name;
        b.setAttribute('aria-controls', name);
        b.onclick = () => { tab = name; dim(); tabs(); };
        return b;
      }));
    }
    for (const b of nav.children) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    for (const name of ['queue', 'lyrics', 'add']) $(name).hidden = name !== tab;
    if (tab === 'lyrics') void loadLyrics();
    awake(tab === 'lyrics');
    tick();
  }

  function show() {
    const p = state.playing;
    $('title').textContent = t.jam(state.host);
    document.title = `${t.jam(state.host)} · Musonic`;
    $('message').textContent = '';
    $('live').hidden = false;
    $('name').hidden = !state.canAdd;
    $('now-title').textContent = p ? p.title : t.nothing;
    $('now-artist').textContent = p ? p.artist || '' : '';
    picture($('now-cover'), p && p.cover, 300);
    showQueue();
    tabs();
  }

  // ── Time, lyrics ──────────────────────────────────────────────────────────

  const position = () => {
    const p = state && state.playing;
    if (!p) return 0;
    const at = p.playing ? performance.now() - anchor : p.position;
    return Math.max(0, p.duration ? Math.min(at, p.duration * 1000) : at);
  };

  async function loadLyrics() {
    const playing = state.playing && state.playing.id;
    // `state.lyrics`: the host's device sent them; they follow a new song by a moment.
    const ready = playing && state.lyrics ? playing : null;
    if (ready === lyricsOf && (ready || $('lyrics').childElementCount)) return;
    lyricsOf = ready;
    lines = [];
    const box = $('lyrics');
    box.className = 'plain';
    box.replaceChildren(make('div', 'empty', ready ? '' : t.noLyrics));
    if (!ready) return;
    try {
      const { lyrics } = await ask(`/lyrics?track=${encodeURIComponent(ready)}`);
      if (lyricsOf !== ready) return;
      const list = (lyrics && lyrics.lines) || [];
      if (!list.length) { box.replaceChildren(make('div', 'empty', t.noLyrics)); return; }
      if (lyrics.synced) box.className = '';
      lit = -1;
      const shown = list.map((line) => {
        const p = make('p', line.words ? 'words' : '');
        if (line.words) p.append(...line.words.map((w) => make('span', '', w.value)));
        else p.textContent = line.value;
        return { p, start: line.start ?? 0, words: line.words };
      });
      box.replaceChildren(...shown.map((l) => l.p));
      if (lyrics.synced) lines = shown;
      if (lyrics.source === 'lrc.red') {
        const a = make('a', '', t.from);
        a.href = 'https://lrc.red';
        a.target = '_blank';
        a.rel = 'noreferrer';
        box.append(a);
      }
    } catch {
      lyricsOf = null; // asked again at the next news
    }
  }

  let lit = -1;
  /** The line sung is over, or its tab was left: found and scrolled to again on return. */
  function dim() {
    const line = lines[lit];
    lit = -1;
    if (!line) return;
    line.p.classList.remove('on');
    if (line.words) for (const word of line.p.children) word.classList.remove('sung');
  }

  function sing(at) {
    let i = lines.length - 1;
    while (i >= 0 && lines[i].start > at) i--;
    if (i !== lit) {
      dim();
      lit = i;
      if (lines[i]) {
        lines[i].p.classList.add('on');
        lines[i].p.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
    const line = lines[i];
    if (line && line.words) line.words.forEach((w, k) => line.p.children[k].classList.toggle('sung', w.start <= at));
  }

  // The bar twice a second; the lyrics, only while they are shown, often enough for words.
  function tick() {
    clearTimeout(timer);
    if (document.hidden || !state) return;
    const p = state.playing;
    const at = position();
    $('fill').style.transform = `scaleX(${p && p.duration ? at / (p.duration * 1000) : 0})`;
    const singing = tab === 'lyrics' && lines.length > 0;
    if (singing) sing(at + 150);
    if (p && p.playing) timer = setTimeout(tick, singing ? 80 : 500);
  }

  // The screen stays on while someone sings.
  let lock = null;
  async function awake(on) {
    try {
      if (on && !lock && navigator.wakeLock) {
        lock = await navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => { lock = null; });
      } else if (!on && lock) {
        await lock.release();
      }
    } catch { /* not offered here */ }
  }

  // ── Adding songs ──────────────────────────────────────────────────────────

  let noticeTimer = 0;
  function notice(text) {
    clearTimeout(noticeTimer);
    $('notice').textContent = text;
    noticeTimer = setTimeout(() => { $('notice').textContent = ''; }, 4000);
  }

  async function put(song, button) {
    button.disabled = true;
    try {
      await ask('/songs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: song.id, guest, name: $('name').value }) });
      button.textContent = '✓';
      notice(t.ok);
    } catch (e) {
      button.disabled = false;
      notice(['viewOnly', 'nothingPlays', 'already', 'slow'].includes(e.message) ? t[e.message] : e.message === 'over' ? t.over : t.failed);
    }
  }

  let searchTimer = 0;
  let searched = 0;
  function search() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      const q = $('search').value.trim();
      const mine = ++searched;
      if (q.length < 2) { $('found').replaceChildren(); return; }
      try {
        const { songs } = await ask(`/search?q=${encodeURIComponent(q)}`);
        if (mine !== searched) return;
        $('found').replaceChildren(...(songs.length ? songs.map((song) => {
          const b = make('button', 'plus', '+');
          b.type = 'button';
          b.setAttribute('aria-label', t.put(song.title));
          b.onclick = () => void put(song, b);
          return row(song, b);
        }) : [make('li', 'empty', t.noFound)]));
      } catch (e) {
        if (mine === searched) notice(t[e.message] && typeof t[e.message] === 'string' ? t[e.message] : t.failed);
      }
    }, 350);
  }

  // ── News ──────────────────────────────────────────────────────────────────

  let over = false;
  let pollTimer = 0;
  async function poll() {
    clearTimeout(pollTimer);
    if (over || document.hidden) return;
    try {
      const asked = performance.now();
      state = await ask(`?guest=${guest}&name=${encodeURIComponent($('name').value)}`);
      // Dated by the server on both sides: no clock of this device in it; half the way there.
      const p = state.playing;
      if (p) anchor = performance.now() - (performance.now() - asked) / 2 - (state.now - p.positionAt) - p.position;
      if ($('notice').textContent === t.lost) $('notice').textContent = '';
      show();
    } catch (e) {
      if (e.status === 404) {
        over = true;
        $('live').hidden = true;
        $('name').hidden = true;
        $('message').textContent = t.over;
        awake(false);
        return;
      }
      if (state) $('notice').textContent = t.lost;
      else $('message').textContent = t.lost;
    }
    pollTimer = setTimeout(poll, POLL_MS);
  }

  $('name').placeholder = t.name;
  $('name').setAttribute('aria-label', t.nameLabel);
  $('name').title = t.nameLabel;
  $('name').onkeydown = (e) => { if (e.key === 'Enter') $('name').blur(); };
  $('name').value = store.get('musonic.jam.name');
  $('name').onchange = () => store.set('musonic.jam.name', $('name').value.trim());
  $('search').placeholder = t.search;
  $('search').setAttribute('aria-label', t.search);
  $('search').oninput = search;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    void poll();
    if (tab === 'lyrics') awake(true);
  });
  void poll();
})();
