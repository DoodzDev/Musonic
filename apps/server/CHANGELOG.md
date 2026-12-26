# Changelog — Musonic Server

All notable changes to the server are documented in this file.
Releases are tagged `server-vX.Y.Z`.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

## [1.15.1] - 2026-12-26

### Added
- Console: a warning when a music folder cannot be reached, or when no music was found. It said "all is well" with 0 songs. The Library page always shows the music folder.
- Console: the sign-in page and the page of an accepted invitation lead to the web player hosted by the server.
- Import from Navidrome: the report counts the likes imported (`likes`).
- Search: a typo in a title finds the songs of the library ("kitchn radio" for "Kitchen Radio"), with or without the online catalogue. It only worked for the name of an artist the catalogue knows.

### Changed
- Console, on a phone: the menu is folded behind a button. It filled the first screen of every page.
- "Back up now" no longer replaces the backup of the day: the new one is kept beside it, with the time in its name.
- One-command install: a wrong answer asks again instead of stopping, a folder that does not exist is created only after a confirmation, and the music folder is found under its translated name ("Musique").

### Fixed
- **Import from Navidrome 0.66: every like was lost without a word**, with the last play dates and the dates of the playlists. This version writes its dates in milliseconds. Import again to get the likes back: nothing is doubled. A like whose date cannot be read is now kept.
- Console: "Open Musonic Web" led to the player of musonic.doodz.dev, which cannot reach a server without HTTPS. It opens the one of the server.
- Console: the dashboard always said Musonic Web was still to install; the address given for the apps lacked its `http://`; lists without a name for screen readers; texts that only spoke of Docker.
- Jam, guests' page: coming back to the lyrics left two lines lit, and the words already sung stayed white.
- Volume measurement: a music folder on a disk that is not mounted held the measurement of the songs of the other folders, and a file deleted while it was measured lost up to 200 results.
- Watched import folder: a file the server may not read, or removed at the wrong moment, held all the ones after it. It is now left in place, the console says why, and the others are filed.
- Watched import folder: one placed inside an additional music folder is refused, as it already was inside the main one.
- Files with a very long name in Japanese, Cyrillic or another non-Latin alphabet could not be written: their name is cut to what the disk accepts.
- Saving the order of a playlist removed the songs added meanwhile from another device of the same account.

## [1.15.0] - 2026-12-23

### Added
- **First account in the browser**: a server without any account shows "Welcome to Musonic" in its console, to create the administrator. It showed a sign-in page nobody could pass.
- **Shared playlists** (#24, ADR-034): the owner of a playlist invites other accounts of the server, up to 50. A member finds it in their library and adds, moves and removes songs; the name, the comment, the cover and the deletion stay the owner's. `GET /v1/playlists/{id}/members`, `PUT` with `{username}` to invite, `DELETE /v1/playlists/{id}/members/{userId}` to remove a member or leave. Inviting needs the "public playlists" right. Every member's devices learn of a change at once (`playlist` event).
- **Who added a song**: `musonicAddedBy` on the entries of a shared playlist; `musonicMembers` and `musonicMember` on the playlist, and `readonly` (OpenSubsonic) on the playlists an account cannot edit.
- **Two people editing at once lose nothing**: `createPlaylist` with `seen` (the playlist's `changed` when it was read) keeps the songs others added meanwhile; `updatePlaylist` with `songIdRemoved` removes the song that was seen, even if it moved. Other Subsonic clients work as before.
- **Jam** (#17, ADR-035): an account opens a Jam, and anyone with its address (a QR code) follows what plays on a web page served by the server, `/jam/{code}`: the song, the queue, the lyrics in time with it. No account and no app. The host chooses whether guests add songs or only look, and ends it at any time (it also ends after 12 hours, or when the server restarts). Songs added go to the queue of the device that plays, signed with the guest's name; 10 per guest and 100 in all per 10 minutes.
- **Guests never get the audio**: a Jam's code opens nothing else on the server, and the page loads nothing from another site.
- Routes `/v1/me/jam` (host) and `/v1/jam/{code}` (guests), `jam` event, `jam` in the features of `/v1/info`.
- **Volume of each song** (#27), for the volume normalization of the clients: songs carry the OpenSubsonic `replayGain` (`trackGain`, `trackPeak`, `albumGain`, `albumPeak`), read from the ReplayGain tags of the files, or the R128 ones of Opus files. Songs without them are measured once by ffmpeg (EBU R128) in the background, one at a time at the lowest priority; files are never changed. Setting `measure_volume` (console, Library), on by default. New columns `track_file.replay_*` (migration 18); a library already scanned gets them without a full scan.
- **Several music folders** (#26): `music_dirs` (`MUSONIC_MUSIC_DIRS`) adds folders to the main one, on other disks for instance, in a single library. A folder inside another is left out. The console's Library page lists them, with the number of files of each.
- **Watched import folder** (#25): with `inbox_dir` (`MUSONIC_INBOX_DIR`), audio files dropped in a folder are filed in the library as `Artist/Album/NN - Title` and scanned. Missing tags are completed from the names of the file and its folders, then from the online catalog when it is on (album, number, date, cover); tags already there are never replaced. A file is taken only once its copy is over, and removed only once it is safely in the library.
- A file that cannot be filed (unreadable, unknown artist or title, already in the library) is moved to a `failed` folder with a text file that says why. The console's Imports page lists them, with a Retry button. If the library itself cannot be written, the files wait.

### Changed
- **A disk that is not mounted no longer empties the library**: a music folder that is gone, unreadable or empty keeps its songs, likes and playlists, and the console says so. The songs play again as soon as the disk is back. After emptying a folder on purpose, start a full scan.
- A song present in several copies plays from one that can be read.

### Fixed
- Two backups at the same moment (the daily one and "Back up now") failed. An internal failure during a database call no longer makes every later call fail until a restart.
- A subfolder that could not be read (rights, failing disk) made its songs missing: they are kept.

## [1.14.0] - 2026-12-22

### Added
- **Personalised avatar** (#22, ADR-039): `PUT /v1/me/avatar` keeps an account's avatar (`kind` `letter` or `motif`, one or two letters, one of six colours, one of five motifs), checked by the server; `DELETE /v1/me/avatar` goes back to the default. `GET /v1/me` returns it as `avatar` (null: the initial on orange), and the account's other devices learn a change at once (event `avatar`). New column `user.avatar` (migration 17).
- **`appearsOn` on an artist** (#23): `getArtist` lists, besides the artist's own albums, the library albums of others it is credited on (a featuring, a soundtrack). A Musonic field: other clients leave it aside.

### Changed
- **Search puts the most relevant first** (#23). Library results were in alphabetical order: "hans zim" listed "A Family Affair" before the songs played most, and "angele" listed songs "Live from Los Angeles" before Angèle's. Now a name or title that starts with the words comes first, then an album or song by an artist whose name starts with them, then a name or title that holds them, then the rest; within each, the most played on the server first, and for artists the shortest name ("Daft Punk" before "Daft Punk Experience").
- **A typo finds the library** (#23): when the library finds nothing ("stromea") and the online catalog's first artist is the name with a typo or two ("Stromae"), the library's results for that name come first, so its songs play from their files instead of online.

### Fixed
- **`search3` keeps to the count asked.** Online results were added after the library's at the full count, so `songCount=20` could answer 40 songs (and an album or artist count twice its size); the next page also showed again online songs of the page before. Online results now only fill what the library left.
- **The same online artist or album once in search results**: the online catalogue can answer the same name twice (three artists "PNL").

## [1.13.0] - 2026-12-19

### Added
- **Listening statistics and recaps** (#28): `getMusonicStats?period=&tz=` gives an account its own statistics for a month (`2026-12`), a year (`2026`) or all time: plays, minutes (estimated from song lengths), top artists, songs, albums and genres, favourite hours and days, decades, artists discovered, record day, song on repeat, top artist card, first song of the period, plays of the period before; top artists tell their listening days, top albums their different songs heard. A song with several genres counts a share for each (half each for two), so a song tagged six times does not weigh six plays. Days and hours are counted in the time zone the device sends (`tz`, IANA name), so a play at half past midnight lands on its own day, summer time included. `getMusonicRecaps` lists the recaps ready: each finished month of 20 plays or more, each finished year of 50 or more, and the current year from 1 December. Announced as `musonicServer` version 11.
- **Genres of the online catalogue**: albums of the online catalogue get their genres from Deezer, asked in the background one album at a time (also for those stored before), so online plays count in their genre.

### Changed
- **The play history outlives the songs** (migration 16): a deleted song leaves its plays behind with its title, artists, album, length, year and genres, so statistics and recaps stay right. Before, its plays were deleted with it.
- **A play keeps the time zone it was heard in**: `scrobble` takes `tz` (IANA name, one per `id` as `time`, or one for all), kept with the play for later statistics; an unknown name is dropped, the play still counts.
- **A play reported twice counts once**: the same song by the same account within 30 seconds (the web player and the app, both ends of Musonic Connect) is counted, and sent to ListenBrainz / Last.fm, once.

## [1.12.0] - 2026-12-18

### Added
- **"Recently played" kept per account** (#18): `getMusonicRecent` lists what the account launched lately (an album, a playlist, liked songs, the library, a Magic Mix, an artist or a song alone), newest first, and `addMusonicRecent` adds a launch. Up to 50 per account, with names and covers so the list shows at once. A launch sent later (made offline) keeps its time and never pushes a newer one down. Announced as `musonicServer` version 10. New table `recent_play` (migration 15).

### Security
- **Wasmtime 51.0.2** (extensions): fixes RUSTSEC-2026-0691, -0692 and -0693, published on 2026-12-17 (a guest could abort the server or corrupt its memory). Only installed extensions run in it.

## [1.11.0] - 2026-12-16

### Added
- **Console: update bubble.** A newer Musonic Server or Musonic Web slides in at the top right of the console, like a macOS notification: for the server, its version, the Docker command that updates it (one click copies it) and its release notes; for the web client hosted by the server, "Install", done by the server. "Later" hides a version for a day.
- **`musonic-server restore <backup.db>`**: puts a backup in place of the database, the server being stopped (with Docker: `docker compose run --rm musonic-server restore /data/backups/musonic-<date>.db`). The backup is checked first and left as it is; the current database is moved aside as it is, with its last writes (`musonic.db.before-restore-<seconds>`). Refused while a server answers on the configured address. Replaces the manual steps of the documentation (move three files, copy, `chown`) (AUD-024).

### Changed
- **Every backup is checked before it is kept** (SQLite's integrity check and a known schema): a damaged copy is removed, logged as a failed backup, and removes none of the older ones (AUD-024).

### Fixed
- **A relay that ignores byte ranges no longer holds whole songs in memory.** When an OctoFiesta / Subsonic relay or a preview answers a whole file instead of the range asked, the server now writes it once to a nameless file in `<data>/tmp/whole` (freed with its last reader, never left behind; the data folder because a read-only container has no writable `/tmp`) and reads the ranges from there, instead of keeping the whole song in memory for as long as it is played. Over 512 MB, the song is refused. A relay or an extension that announces more bytes than the range asked is refused before its body is read (AUD-024).
- **A file replaced by another of the same size within the same second is read again.** The scan compared modification dates to the second; it now keeps them to the nanosecond (as precise as the file system allows). After the update, the first scan looks into every folder once and rewrites the dates it kept in seconds, without reading any file again (AUD-024).

## [1.10.0] - 2026-12-13

### Added
- **`getMusonicTopSongs?artist=&count=`** (`musonicServer` extension version 8): an artist's top songs as `getTopSongs` gives them (the online ranking, each song the library holds played from its copy) and `ranked`, whether the online ranking answered. The app's search and artist page take an artist's hits from it in one request instead of asking the online catalog themselves from the phone (ADR-036 B).
- **`getMusonicPrepare?id=&maxBitRate=`** (`musonicServer` extension version 9): a client names the song it will most likely play next; for an online one the server finds it with its providers (any of them: an extension, OctoFiesta, a relay) and puts its first audio on disk in the background, so "next" starts it at once instead of waiting for the provider (measured on the production server: 180-580 ms → about the network round trip). Only the first 128 KiB, so a song prepared and never played costs little. Nothing for a song with a file. The app and Musonic Web call it for the next song of the queue.

## [1.9.0] - 2026-12-13

### Changed
- **Radios pick the closest songs, like a streaming service's radio.** A radio (`getMusonicRadio`) no longer takes a library song and an online song in turn: it draws from the artist's online radio, the radios of a few artists like them and the library's songs of the artist and of artists like them (liked songs a bit ahead), each weighed by how close it is. Library and new songs come in whatever proportion that gives, never a fixed share, and every refill is a new draw. One artist no longer takes the whole radio. The library's songs of the same genre (too broad: a country song in an electro radio) only answer when the online radio is out of reach, as before.

## [1.8.0] - 2026-12-12

### Added
- **Discovery shelves: `getMusonicDiscover`.** "For you", two "In the same style as …" and "Artists to discover": songs and artists like the ones the account plays or likes, never these ones, one song per artist, and an artist in one shelf only. It starts from three of the account's latest artists drawn at random and asks the online catalog for their radio and the artists like them, so every visit brings a new pick (an account asking again within 3 seconds gets the same answer). Without the online catalog, the shelves are empty. Announced as version 7 of the `musonicServer` extension.

### Fixed
- **The example `compose.yml` no longer mounts `/proc/1/net/dev` by default.** Some hosts refuse this mount and the container then does not start (`error mounting "/proc/1/net/dev"`). It is now commented out, as an option for the machine's traffic on the console's Data page. If your server runs from an older copy and does not start after an update or a reboot, comment that line out.

### Security
- Console: `react-router` 8.5.4 (high-severity advisory in 8.4.0).

## [1.7.0] - 2026-12-11

### Changed
- **`getTopSongs` answers the artist's real ranking** (the online catalog's, most played first), each song the library holds under the same title in its place (its most played copy). Without the online catalog, as before: the library's songs, most played first.
- **`search3` goes on with the online catalog on later pages of songs** (`songOffset`), after the library's: a results list that loads more as it scrolls no longer stops after the first page.

## [1.6.0] - 2026-12-11

### Added
- **Radios.** `getMusonicRadio?id=…` answers songs for a radio started from a song, an artist or an album, from the library or the online catalog: the library's songs by the same artists and genres, mixed with the online radio of the artist (them and artists like them). Within a pick, the same song never comes twice, under one id or another (the library copy wins: it has a file), and the same artist is kept apart. Each call answers a new pick (an account asks the online radio at most once every 3 seconds: the online catalog's rate limit is shared); clients ask again when their queue runs low and pass what they already have in `exclude`. Announced as version 6 of the `musonicServer` extension.

### Security
- **A pasted playlist address can no longer make the server reach another host.** The check of Deezer short links read the address differently from the HTTP client (`http://127.0.0.1:…\@link.deezer.com/…` passed as a Deezer link and reached `127.0.0.1`): any account could make the server send requests to its own network. Addresses are now read as the HTTP client reads them, only https Deezer short links are followed, and only to Deezer.
- **Podcast episodes are relayed as audio only.** The relay passed on the podcast host's `Content-Type`: an episode answering `text/html` was shown as a page from the server's own address, where the web app and the console live. Only an audio type is passed on now, as a download, in a sandbox.
- **The live connection (`/v1/events`) ends with its session**: signing out everywhere, suspending or deleting the account or changing the password now closes it within 30 seconds; messages sent to it are limited to 2 MiB.
- **Very long account or application names are clipped** (128 characters) in the journal and the sign-in limiter: a sign-in attempt with a name of megabytes, without an account, was written in full.
- `serde_json` 1.0.157 (RUSTSEC-2026-0649, -0650, -0659) and `serde` 1.0.230.

## [1.5.1] - 2026-12-11

### Fixed
- **A folder link can no longer make the library scan run forever.** The scan follows symlinks; a link to one of its own parent folders (or two links pointing at each other) sent it round in circles. Such a link is now reported in the scan errors and skipped; other links are followed as before.
- **Searches no longer wait for a slow online catalog.** Library results were held until the online catalog answered, for up to 8 seconds when it was slow. A search now waits for it at most 2.5 seconds, then answers with the library alone (usually it answers in well under half a second, as before).

## [1.5.0] - 2026-12-06

Extensions now come **as files**: a `.musonic` file is dropped on the console's Extensions
page and that is all. No container, no port, no token to copy, nothing to type in a terminal,
the same file on x86 and ARM. The server runs it in a sandbox (WebAssembly): no files, no
environment, network only to the domains its manifest declares, shown before installing.
Extensions can also have their own **Settings page** (an account, a key, a choice) and **read
playlists** of other services for Playlist import.

### Added
- **`.musonic` extensions** (WebAssembly components, WASI 0.2, interface
  `musonic:extension@1.0.0` in `wit/extension.wit`): install by dropping the file anywhere on
  the Extensions page, by choosing it, or by its `https://` address. A preview shows the name,
  author, capabilities and the domains the extension may reach, with a warning, before
  **Install**. Update by dropping the new version of the same id (settings kept), **Back to
  <version>** to return to the previous one, **Download again** for one installed from an
  address. Compiled once to machine code and kept (`<data>/extensions/compiled/`); later starts
  load it in about a millisecond. Each instance: 64 MiB of memory, 20 s per call; network over
  HTTPS only, through connections the server keeps open and shares, to the declared domains
  only (any other request is refused and logged). Measured on a 2-core ARM server against the
  same extension over HTTP: first audio p50 121 ms against 131 ms, p95 195 ms against 238 ms.
- **Settings pages**: an extension declares its fields in the manifest (`text`, `secret`,
  `number`, `boolean`, `select`, `url`, in English and French); the console draws the page.
  Values are checked by the server, then by the extension (an account: that its service accepts
  it), with an error under each field; refused values are not kept. Kept encrypted; a secret is
  never sent back to the console. The card shows « Settings to fill in » until the required
  fields are set. An extension over HTTP is given its settings again when the server starts and
  when it comes back after being unreachable.
- **Playlist import from extensions** (capability `playlists.import`): addresses matching an
  extension's `urlPatterns` go to it, before the server's own sources; the server matches the
  songs with its catalogue itself.
- **Protocol v1 grows** (extensions over HTTP, optional): `PUT /api/v1/settings`,
  `POST /api/v1/playlists/read`, and `POST /api/v1/register` (capability `auth.register`): the
  extension gives the server its token itself, nothing to copy. The reference implementation
  (`reference::router_with_hooks`) does all three.
- **`musonic-server extension pack <manifest> <wasm>`** makes a `.musonic` file;
  **`extension check <file.musonic> [--setting key=value|@file] [--playlist url]`** runs it as
  the server would (package, exports, settings, status, the audio checks, the playlist) and
  shows the compilation and first-audio times.
- Reference: `docs/EXTENSION-FILES.md`, an example extension in Rust (public domain,
  `examples/wasm-extension`): audio, Settings page, playlists. The administration log records
  installations, updates, returns to a previous version and settings changes (never their
  values).

- **Extensions in your language**: a manifest can give its name, description and license in
  other languages (`translations`), and the extensions are told the console's language for
  their messages (`language` in `configure` and `status`; `Accept-Language` over HTTP).

### Changed
- The console's Extensions page lists both kinds together, with their capabilities, the
  domains a `.musonic` extension may reach and the memory of its ready instances.

### Security
- The reference implementation of protocol v1 no longer accepts an empty token while none is
  set, and compares tokens in constant time.

## [1.4.0] - 2026-12-05

This release opens the server to **extensions**: programs that run next to it, in any
language, and that it talks to over HTTP. You add one from the console with its address; the
server gives it a token, asks it in the order you choose, and shows whether it works and how
fast it answers. Nothing to rebuild, no restart, and an extension written today keeps working
with later versions of the server (protocol v1 is frozen and only grows).

The first kind of extension gives the server **audio for songs it has no file for**: music
kept on another machine or in storage of your own, for example. Other kinds will come the same
way, each as a capability that an extension declares and the administrator accepts: being told
what happens on the server (plays, likes, imports), fetching metadata, lyrics or covers, and
importing playlists. Whatever their kind, extensions only get what the server sends them: no
access to its database, files or accounts.

Also in this release: OctoFiesta can use Musonic Server as its backend without Navidrome, and
songs without a file start sooner.

### Added
- **Audio extensions, protocol v1** (frozen): a program of your own, in any language, can give
  the server audio for songs it has no file for, over HTTP, without rebuilding the server. A
  manifest (`/.well-known/musonic-extension.json`), a health route, `POST /api/v1/audio/resolve`
  (`200` with a session, or `204`: not here), byte-range sessions, a Bearer token, JSON errors
  (`credentials_expired` becomes the console's alert). While the path is `/api/v1/` the
  protocol only grows, and v1 stays served for at least 24 months after any v2.
- **`musonic-server extension check <address> --provider-id <id>`**: 15 checks of an extension
  the way the server uses it (token from `MUSONIC_EXTENSION_TOKEN`).
- Reference: `docs/EXTENSIONS.md`, `docs/extensions/audio-v1.yaml` (OpenAPI 3.1), examples in
  Python (standard library only) and Rust (`examples/folder_extension.rs`), and the page
  Reference → Audio extensions on the site.
- **Console → Extensions**: add an audio extension by its address (the server reads its
  manifest and gives a token, shown once), turn it on or off, put the extensions in order, make
  a new token, read the manifest again, remove it. Each card shows its live state (working,
  degraded, credentials expired, token refused, unreachable, disabled) and its response times
  (median and 95th percentile). Every change applies at once, without a restart; extensions
  are asked after the server's own providers and before the Subsonic relay and the previews.
  Kept in the database (token sealed), loaded at start-up from their last manifest without
  waiting for them. New routes under `/v1/admin/extensions`; the changes appear in the
  administration log.
- **OctoFiesta without Navidrome** ([#14](https://github.com/DoodzDev/Musonic/issues/14)):
  Musonic Server can be the Subsonic backend of an OctoFiesta it also relays songs from. The
  account named in `subsonic_provider_user` now sees **the library only**, whatever its rights,
  even as an administrator: no online catalogue, no online song played, no provider asked, no
  import. An OctoFiesta in front of this server signs in with that account, so asking it never
  loops back through the relay. The server says at start-up which account it is. Guide with a
  `compose.yml` example: Online catalogue and imports → Use OctoFiesta without Navidrome.

### Changed
- With imports on, the import worker now always runs, so that songs from an extension added
  later are imported too.
- **Songs without a file start sooner.** The first audio of a song never played now waits for
  its first 128 KiB only, instead of a whole 1 MiB segment; the rest follows in the background.
  About 45 ms less on a 20 MB/s link, for every audio provider (Subsonic relay, extensions, your
  own). Providers now also receive ranges that start on any multiple of 128 KiB (the first
  128 KiB of a file, then the rest of its first segment); the conformance checks test it.

## [1.3.2] - 2026-12-04

### Added
- **ListenBrainz on a server of your own** ([#13](https://github.com/DoodzDev/Musonic/issues/13)):
  an administrator can send the plays to a self-hosted server that speaks the ListenBrainz API
  instead of listenbrainz.org (console → Imports → Scrobbling → ListenBrainz server). Paste the
  address of its API, such as `https://lb.example.com/apis/listenbrainz`; a trailing `/` or `/1`
  is dropped. The server checks that the API answers there before keeping it, uses it both to
  check tokens and to send plays, and tells the apps which server to take a token from. An empty
  address goes back to listenbrainz.org. New routes: `GET`/`PUT /v1/admin/scrobbling/listenbrainz`.

### Security
- **An address that tries many accounts is blocked for all of them.** Wrong passwords were only
  counted per account: one address could try a password on as many account names as it liked.
  After 30 different wrong passwords on any accounts, an address is now refused for every
  account for 15 minutes (*every account* in Devices and security, where it can be unblocked).
  The table of failures has a fixed size, and a token sign-in on an unknown account takes as long
  as on a real one.
- **Sign-in attempts sent in bulk no longer slow the server down.** Each attempt on an unknown
  account checked a password on the threads that serve every request: a few dozen at once, with
  no account needed, were enough to stall the music for everyone. Passwords are now checked
  apart, a few at a time.
- **`url` updated to 2.5.9** ([RUSTSEC-2026-0592](https://rustsec.org/advisories/RUSTSEC-2026-0592):
  a stack overflow on nested `blob:` addresses; Musonic does not call the affected function).
- **Podcasts: a host name pointing inside the network is refused**, also when it is reached
  through a redirect or changes after it was checked. A hostile feed could make the server read
  an address only the server can reach.

### Fixed
- **Scrobbling: an account whose saved connection can no longer be read stops alone.** After the
  server's secret key changed (or a database restored without it), one such account stopped the
  sending for everyone, with nothing shown. It now shows « connect again », its plays wait, and
  the other accounts go on.
- **Temporary stream files left by a hard stop** (power cut, killed container) are removed when
  the server starts.

## [1.3.1] - 2026-11-13

### Fixed
- **A refused ListenBrainz account shows ListenBrainz's own sentence** (the reason, such as an
  e-mail address to verify) instead of its raw answer.

## [1.3.0] - 2026-11-13

### Added
- **Scrobbling to ListenBrainz and Last.fm**: each account connects its own accounts (a
  ListenBrainz token; Last.fm through its sign-in page, once an administrator has set a Last.fm
  API key and secret in the console). Plays go out in the background, by batches, and wait when
  a service is down (tried again later, up to about a week); a refused token stops the sending
  until the account reconnects. « Now playing » is sent too. Routes: `GET /v1/me/scrobbling`,
  `PUT /v1/me/scrobbling/listenbrainz`, `POST /v1/me/scrobbling/lastfm`,
  `DELETE /v1/me/scrobbling/{service}`, `GET/PUT /v1/admin/scrobbling/lastfm`; extension
  `musonicServer` version 5.

## [1.2.3] - 2026-11-13

### Changed
- **`user add` no longer shows the password while you type it**, and the first start says how to
  create the administrator (`user add … --admin`).

### Fixed
- **`docker stop` and `systemctl stop` stop the server cleanly** (SIGTERM, like Ctrl+C): it
  finishes the requests in progress instead of being killed 10 seconds later.
- **Import from Navidrome works with older Navidrome versions** that have no `scrobbles`
  table: their play counts still come with the likes and ratings.
- **The OpenSubsonic extensions say what the server does**: `songLyrics` and `transcodeOffset`
  are announced, and `getUser` says `podcastRole: true`.
- **« Back up now » with daily backups off keeps every copy made by hand** (it kept the last
  14 only).
- **Console**: the end of an invitation shows the server's real address (`http://` on a local
  network, not always `https://`); « Check for updates » says « every 6 hours », as it does;
  the dashboard no longer says Musonic Connect is coming; « Legacy Subsonic sign-in » says
  what it really does (token sign-in only; Musonic Web and the Musonic app do not need it).
- **« Check for updates » off means no request to GitHub at all**: the console's Musonic Web
  card no longer asks for the latest version either.

### Security
- **Only administrators can make the server read every podcast feed again**
  (`refreshPodcasts`); feeds are read on a schedule anyway.

## [1.2.2] - 2026-11-13

### Security
- **The wrong-password limit can no longer be dodged with a forged header.** The visitor's
  address is read from `CF-Connecting-IP` / `X-Forwarded-For` only when the request comes from
  a trusted proxy: this machine and private networks by default, or the addresses and networks
  in the new `MUSONIC_TRUSTED_PROXIES` (`trusted_proxies`; `none` = never). Before, a server
  reached without a proxy in front let anyone pick a new address at each try.

### Fixed
- **Import from Navidrome with its ids kept**: the tracks and playlists it imported answered
  « not found » (`getSong`, `getPlaylist`, playback) to the apps that kept the Navidrome ids,
  as ids of 22 characters are shortened before they are looked up. The import now stores the
  short form, and a migration repairs libraries imported with server 1.0.3 to 1.2.1.

## [1.2.1] - 2026-11-10

### Security
- **SQLite updated** (`rusqlite` 0.41, `libsqlite3-sys` 0.39): fixes CVE-2026-119375 in the
  bundled SQLite (RUSTSEC-2026-0459, medium). Rust 1.89 or later is now needed to build.

## [1.2.0] - 2026-11-10

### Added
- **YouTube Music playlist import** (ADR-029): public playlists (`list=PL…`, also from
  `watch?v=…&list=…` and `browse/VL…` links) read with the official YouTube Data API v3 and an
  API key set in the console (Imports page, tested before it is kept, never sent back;
  `GET/PUT /v1/admin/imports/youtube`). Video titles are cleaned before matching: Topic and VEVO
  channels, « Artist - Song », emojis and « _ » as separators, presentation words, featured
  artists; version words (Live, Remix…) kept. A video whose title names both the artist and the
  song of a catalog result matches it even from a fan's channel, and a channel naming the artist
  counts as that artist. Albums, liked songs, mixes and single videos are refused with a clear
  reason (`422`).
- **Audio providers name themselves** (`AudioProvider::name`, `ProviderInfo.name`): the console
  shows any provider a binary adds under its own name, with its credential button, without
  changing the console. `docs/PROVIDERS.md` documents the console side, binaries of your own and
  relaying a Subsonic-compatible service.
- **Musonic Connect** (ADR-019, beta). Each device of an account registers on `/v1/events`
  (`register`), says what it plays when that changes (`player`, dated by the server's clock so
  the others compute the position without comparing clocks) and gets the commands meant for it
  (`command`: play, pause, next, previous, seek, volume, transfer); the account's devices learn
  who is online (`devices`). An administrator may act on another account's devices.
  `GET /v1/admin/connect` lists them all.
- **Synced playback**, an account setting (`GET/PUT /v1/me/settings`, on by default): one device
  plays at a time; the devices learn it at once (`settings`).
- **The account's last listening** (`GET /v1/me/player`): the track or episode, its position and
  queue, kept at each change and when a device is closed in the middle of a song, so any device
  takes it up later. Migration `0010`.

### Fixed
- **Live, Remix, Acoustic… are other recordings**: « Song (Live) » no longer matches « Song »
  when importing playlists or matching tracks; version words must agree.
- **A library artist's page** also shows the artist's online discography (the online twin was
  left out of search results as a duplicate, so only the library albums showed).

### Changed
- Console and documentation wording about providers' credentials is neutral.

## [1.1.0] - 2026-10-29

### Added
- **Podcasts** (first part, ADR-023). Shows are read from their RSS feed (iTunes and
  Podcasting 2.0 tags: duration, chapters, transcripts) and found in the iTunes directory
  (`searchPodcasts?query=&country=`, kept a day, no key needed). The standard Subsonic routes
  work for every client: `getPodcasts`, `getNewestPodcasts`, `getPodcastEpisode`,
  `createPodcastChannel`, `deletePodcastChannel`, `refreshPodcasts`. Episodes play through
  `stream` (relayed from the host, seeking included: the host never sees the listener) and
  their pictures through `getCoverArt`. Each account follows its own shows and keeps its place
  in each episode (`savePodcastPosition`, listened to the end past 95 %). Followed feeds are
  read every hour; an unchanged feed costs one short answer. `musonicServer` extension
  version 4.
- Feeds, audio and pictures of podcasts are only fetched from public addresses: a feed cannot
  make the server read its own network.
- Podcasts: **Podcast Index** (free key set in the console, Imports page): shows the iTunes
  directory misses or lists without their feed, and episodes by person (host or guest) in
  `searchPodcasts`. `getPodcastShow?url=` opens a show before following it. Transcripts
  (`podcast:transcript`, VTT or SRT) are served as synced lyrics by `getLyricsBySongId`.


### Security
- Every answer carries browser protections: the console and Musonic Web cannot be shown
  inside another site (`X-Frame-Options`, `frame-ancestors`), and addresses carrying a token
  are never sent to other sites (`Referrer-Policy: no-referrer`).
- Dependencies: `tokio` 1.54.1 (1.54.0 was withdrawn: timer race), `zip` 9 (advisories
  RUSTSEC-2026-0367/0368/0369 on `extract()`, which Musonic does not call). The CI runs
  `cargo audit`.
## [1.0.3] - 2026-10-29

### Security
- `/health` now only answers `{"status":"ok"}` (or `"degraded"` with a 503 when the database
  does not answer), for Docker and uptime monitors. Its detail (version, schema, last scan,
  providers, alerts, imports) told anyone which providers a server had: it moves to
  `GET /v1/admin/health`, for administrators.

### Changed
- **Short ids** (11 characters instead of 36): songs, albums, artists, folders and playlists.
  Lists of thousands of items repeat them and random ids do not compress: the list of artists
  is 42 % lighter, 500 albums 24 %, a search about 20 %. Migration `0008` converts the
  database at the first start (about a second for 2 000 songs) and keeps a copy of it before
  (`musonic.db.before-schema-8`, also done before any later migration). Ids kept from a
  Navidrome import (22 characters) are shortened too.
- Old ids keep working: a short id is computed from the old one (the first 64 bits of its
  UUID, or the first 11 characters of a Navidrome id), so the server converts any old id a
  client sends. Musonic's apps convert what they saved by themselves (`musonicServer`
  extension version 3). Other Subsonic apps (Symfonium, Substreamer…) see new ids and refresh
  their copy of the library; their downloads and playlists keep working.
- Accounts, API keys, invitations and reset links keep their long ids.

## [1.0.2] - 2026-10-25

### Added
- Routes for Musonic's own clients, announced by version 2 of the `musonicServer` OpenSubsonic
  extension (ADR-021): `getMusonicLibrary` (every song of the library in one kept answer with
  an `ETag`, only the fields the clients use), `getMusonicHome` (the first wave of the home
  screen in one answer) and `getMusonicHomeMore` (its second wave: similar artists' albums,
  similar songs, genre mixes, chained on the server). About 20 requests in 3 waves become 2.

### Fixed
- `search3` / `search2`: the offsets (`songOffset`, `albumOffset`, `artistOffset`) were capped at
  500 like the counts, so a client listing the whole library by pages of 500 got songs 500–999
  again and again and never the ones past the 1000th.

## [1.0.1] - 2026-10-22

### Added
- Transcoded songs are kept on disk (`transcode_cache_mb`, 500 MB by default, set in the
  console's Playback page, which shows their size and empties them): a song played again is
  sent at once as a file, and seeking in it works. When the account's saved play queue
  (`savePlayQueue`) is known, the next song is transcoded in the background before its turn.
- `ETag` on the kept answers: a client that already has an answer gets `304 Not Modified`.

### Changed
- Answers of the read-only Subsonic routes (artists, albums, lists, playlists, likes, search
  without the online catalog…) are kept until a shown table changes: about 0.3 ms instead of
  up to 13 ms on an ARM server, and 20 times more requests per second with several clients.
  Background writes (measures, last use of a key, play queue) keep them.
- Text answers are gzip-compressed for the clients that accept it (2 to 4 times smaller): on
  the fly for the first client, then at the best level, made once in the background, for
  the next ones.
- A password sent with each request (Subsonic `p`, used for every cover and song) is checked
  with argon2 once, then remembered in memory: 0.2 ms instead of about 20 ms per request.
- Faster album lists (`getAlbumList2` / `getAlbumList`) and random songs (`getRandomSongs`):
  only the songs and albums of the page are read, instead of the whole library.
- Random songs and random albums are drawn from the present tracks and albums kept in memory;
  the artist list and the genres keep their library part until the library changes (a like
  or a play no longer recomputes them).
- Resized covers: about a third smaller (4:2:0 JPEG at quality 80 with optimized tables,
  instead of 4:4:4 at 85) and made about twice as fast (SIMD resizing); cached covers are
  made again once.
- Audio files are sent in 256 KiB reads instead of 4 KiB.
- The last use of a device key, a session or a sign-in is saved at most once a minute.
- After a write (a like, a play, a playlist edit), the most asked answers are made again in
  the background, so the next screen finds them ready.
- Resized covers get a smaller version made in the background with mozjpeg (about a sixth
  smaller), which replaces the first one in the cache.
- Albums in the ID3 routes (`getAlbumList2`, `search3`, `getArtist`, `getStarred2`…) no
  longer repeat the directory fields (`title`, `album`, `isDir`, `parent`, `mediaType`), and
  leave out empty values (`playCount` 0, `isCompilation` false, missing parts of
  `releaseDate`): 15 % smaller compressed. `getAlbumList`, `search2` and `getStarred` keep
  the directory fields.
- Start: the server answers before watching the music folder (about 50 ms on 2,000
  folders), and a restart the same day no longer copies the database again.

## [1.0.0] - 2026-10-22

### Added
- Project structure, PolyForm Noncommercial 1.0.0 license.
- SQLite database (schema v1) with built-in migrations: canonical tracks with local files and
  online sources, albums, artists with roles, genres, folders, accounts, per-device API keys,
  sessions, per-user likes / ratings / play counts, scrobbles, playlists, saved play queue,
  lyrics cache, accent-insensitive full-text search.
- Audio provider interface with conformance checks and an in-memory example provider.
- Shared segment cache for provider streams, track matching, tag writing (from Musonic API).
- `/health` endpoint, with the state of the last scan.
- Library scanner: reads tags (several artists, composers, genres, dates, ISRC, MusicBrainz
  ids, embedded pictures and lyrics) and audio properties; rescans only the folders that
  changed (folder hash); keeps the track, its likes and playlists when a file moves, is
  duplicated or disappears; attaches an imported file to the track first seen online (ISRC,
  else title + artists + length); picks album covers (`cover.*`, `folder.*`, `front.*`, then
  embedded) and sidecar lyrics (`.lrc`, `.txt`). Tracks without an album go to
  "[Unknown Album]". Misnamed files (AAC in a `.mp3`) are still read.
- Library watching: changes in the music folder are scanned a few seconds later; scheduled
  scan every hour (`MUSONIC_SCAN_INTERVAL_MINUTES`).
- `musonic-server scan [--full]`: scans once and prints what it did.
- Accounts: administrators and users, passwords hashed with argon2id, one revocable API key
  per device (only its hash is stored), sign-in sessions (30 days, sliding), a new password
  ends the other sessions, the last administrator cannot be deleted. Failed sign-ins are
  limited per address and account.
- Subsonic API (`/rest`): sign-in by password (`p`, also `enc:`), legacy token (`t` + `s`, on by
  default, the password then kept encrypted with AES-256-GCM under a key outside the
  database: `MUSONIC_SECRET_KEY` or `secret.key`) and OpenSubsonic API keys; XML, JSON and
  JSONP answers; form posts; `ping`, `getLicense`, `getOpenSubsonicExtensions`, `tokenInfo`,
  `getUser`, `getUsers`, `createUser`, `deleteUser`, `changePassword`, `getMusicFolders`.
- Native API (`/v1`): first administrator (`/v1/setup`), sign-in / sign-out, profile, password,
  device keys, accounts.
- CORS open to any origin (no cookies), for browser clients.
- `musonic-server user add <name> [--admin]`.
- Subsonic browsing: `getArtists`, `getIndexes`, `getArtist`, `getAlbum`, `getSong`,
  `getMusicDirectory`, `getGenres`, `getAlbumList2` / `getAlbumList` (random, newest, highest,
  frequent, recent, alphabetical, starred, by genre, by year), `getRandomSongs`,
  `getSongsByGenre`, `getStarred2` / `getStarred`, `getTopSongs` (most played here),
  `getSimilarSongs2` (same artists and genres), `getArtistInfo2` (similar artists by genre),
  `getAlbumInfo2`, `getScanStatus`, `startScan`, `getNowPlaying`, `getPlaylists`,
  `getPlaylist`, `getInternetRadioStations` (none); OpenSubsonic fields (several artists,
  album artists, genres, release date, ISRC, sampling rate, bit depth).
- Search (`search3`, `search2`): every word as a prefix, accents ignored; an empty query lists
  everything.
- Playback: `stream` sends the file with HTTP ranges (seeking), or transcodes with ffmpeg when
  a lower bit rate or another format is asked (MP3, Opus, AAC, Vorbis; the file as is when
  ffmpeg is missing); `download`.
- Covers (`getCoverArt`): the album's image file or embedded picture, resized on request
  (JPEG) and cached on disk.
- Lyrics: `getLyricsBySongId` (synced lines from `.lrc` files) and `getLyrics`.
- Likes and ratings: `star` / `unstar` (songs, albums, artists, several at once; liking again
  keeps the first date), `setRating`.
- Plays: `scrobble` counts a play for the song, its album and its artists (with the client's
  date when given), feeding the "frequent" / "recent" lists and top songs; `submission=false`
  shows the song in `getNowPlaying` until it would have ended.
- Playlists: `createPlaylist` (new, or every song replaced, which is how clients reorder),
  `updatePlaylist` (name, comment, public, songs added and removed), `deletePlaylist`; only
  the owner may change them. Positions sent by clients count the songs they see: a song whose
  file is gone stays in place, untouched, and comes back with its file. Song counts and
  durations count the songs shown.
- Saved play queue: `savePlayQueue` / `getPlayQueue` and the OpenSubsonic `…ByIndex` variants
  (`indexBasedQueue` extension), to resume on another device.
- Online catalog, from Deezer's public API (no account, metadata only; `online`, on by
  default): `search3` / `search2` add online songs, albums and artists after the library's
  (first page, nothing shown twice); `getSong`, `getAlbum`, `getArtist` and `getCoverArt` open
  online items (`dz-track-…`, `dz-album-…`, `dz-artist-…` ids). Answers are cached and requests
  kept under the API's limit.
- Online songs liked, rated, played, queued or added to a playlist are stored as library tracks
  without a file, under a library id (or linked to the library track of the same recording:
  ISRC, else title, artists and length). Their album and artist pages open, with their covers.
  They show in likes, playlists and the queue, not in the library lists until their file is
  imported; the imported file then joins the same track, which keeps its likes and playlists.
- Songs without a file play from audio providers, tried in order, through the shared segment
  cache (seeking works, several listeners share one stream, idle streams are freed). Included:
  a relay to another Subsonic server (an OctoFiesta, a Navidrome: found by ISRC, else title,
  artists and length) and, last, the 30-second online preview.
- Imports: an online song liked, part of a liked album or added to a playlist is downloaded in
  the background from a provider whose files may be imported (never a preview), tagged, filed
  in `<music folder>/Musonic/Album Artist/Album/NN - Title.ext` and scanned: it joins the same
  track, which keeps its likes and playlists. Failed imports are tried again (5 min, 30 min,
  2 h, 12 h), then given up until asked again. Settings: `import`, `import_dir`,
  `import_quality`. `/health` counts them.
- Online albums and artists can be liked whole (`albumId` / `artistId` with `dz-…` ids): a
  liked album's songs are imported; liked albums and artists known only online show in the
  likes.
- `musonic-server import-navidrome <copy of navidrome.db>`: playlists, likes, ratings, play
  counts and plays of the accounts that exist here (same user name), tracks matched by their
  file (then ignoring case and accents); tracks and playlists keep their Navidrome ids
  (`--new-ids` otherwise), albums and artists get ids from their tags. Safe to run again
  (`--replace-playlists` to import playlists again). Tested on a real library: 15 playlists,
  432 entries, 2 858 plays, in about a second.
- Daily database backup (consistent copy while running) in `data_dir/backups`, 14 days kept
  (`backup_days`).
- `Dockerfile` (with ffmpeg) and `compose.example.yml`.
- Clients can tell Musonic Server from another Subsonic server: OpenSubsonic extension
  `musonicServer` and `GET /v1/info` (version, native API version, features), both without
  signing in.
- Real-time events: `GET /v1/events` (WebSocket, token in `Authorization: Bearer` or
  `?token=`, device id in `?device=`) pushes to every device of an account what changed, from
  any client: likes, ratings, playlists, plays, the saved queue, finished or given-up imports.
  A keep-alive ping every 30 seconds; a device that falls behind is told to reload (`resync`).
  The device that made a change is named in `by` when it says who it is (`X-Musonic-Device`
  header or `device` parameter).
- `online: true` on songs, albums and artists that have no file in the library (online
  catalog, songs liked but not imported yet), for an "Online" badge in clients.
- Console dashboard and event bar: `GET /v1/admin/status` (administrators) gives live CPU,
  memory and network rates, disk space (server and music, imports apart), the library's
  figures, database / backups / caches sizes, who is listening, imports, recent activity,
  alerts (expired provider credentials, given-up imports, disk almost full, no backup for two
  days, newer server released) and the latest releases of the server and of Musonic Web,
  looked up on GitHub every 6 hours (`update_check`).
  Alerts are sent as their kind and figures, for clients to word them in their language.
- Invitations keep the name of the account they created, also once it is deleted.
- A suspended account signing in with its own credentials is told so (Subsonic error 50,
  native API 403), instead of "wrong password".
- Administration console, served at the server's address (`admin_dir`, see `apps/admin`).
- Account management (administrators): accounts listed with their devices and imports; role
  (always at least one active administrator), suspension (no sign-in at all, nothing
  deleted), sign out everywhere, revoke one device key. **Invitation links**: the person
  creates their account, choosing name and password; **password reset links**: they choose a
  new password (optionally signing their devices out). Links are random, stored hashed, used
  once, valid from a minute to a year; the administrator never sees a password.
- **Rights and quotas** of users who are not administrators, all allowed and unlimited by
  default: importing online songs, the online catalog, downloads, public playlists; imports
  per day and per month, total size of their imports, highest streaming bit rate.
- Console « Imports » (`/v1/admin/imports`, `/v1/admin/providers`): the import queue with its
  counts, retry one or every failed import, remove one; audio providers with their state; a
  provider's credential (an account token, an API key…) changed from the console, checked by the provider
  before it replaces the old one, kept in the database and never shown again.
- Console « Bibliothèque » (`/v1/admin/library…`): scan now (quick or full), the songs with
  their file, the songs with a missing file, without a cover, twice in the library, online
  without a file; one song's tags, files, sources, likes and plays; its file to listen to.
- Console « Appareils et sécurité » (`/v1/admin/devices`, `/v1/admin/blocked`): device keys
  of every account, last sign-ins, addresses refused by the limiter now, unblock one.
- Console « Réglages et maintenance »: settings changed from the console (imports, quality,
  online catalog and previews, scan interval, backups kept, legacy Subsonic sign-in, update
  check), applied at the next start; restart from the console; backups listed, made now,
  downloaded; the last 2,000 log lines; caches emptied; Musonic Web installed at `/app` from
  its latest release (`Musonic-Web-app.zip`).
- Failed sign-ins count each different wrong password once: an app that keeps retrying a
  password changed since no longer locks its user out of the new one.
- **Playlist imports** (ADR-020, any account): `/v1/playlist-imports` reads a Deezer playlist
  (public API, every song) or a playlist of another service plugged in by a binary
  (`Extensions::playlist_sources`), or pasted song links; each song is looked for in the
  library (ISRC, else title, artists and length; tracks no client shows are skipped), then in
  the online catalog (same title, an
  artist in common, length within 5 s; within 20 s it is kept as « uncertain »); the playlist
  is made in the account at the end, songs without a file imported as usual (rights and
  quotas apply). Runs in the background, one import at a time, goes on after a restart;
  progress on `/v1/events` (`playlistImport`); a report per import (found, uncertain, missing
  and why). Another playlist's address completes an import (its songs are added, no
  duplicates); pasted links replace the list, songs already found are kept. Online search
  tries each credited artist (classical music: Deezer's artist is the performer), compares
  the titles' words, and takes another recording of the same work as « uncertain » (any
  length when the title and composer match well), never a piece made from it (« d'après… »,
  arrangements, covers, karaoke).
  `POST /v1/playlist-imports/{id}/retry` looks for the songs not found again; a service that
  refuses for a while is asked again up to 5 times (5 to 40 s apart).
- Console « Lecture » (`GET /v1/admin/playback`): ffmpeg present or not, with its version; the
  highest bit rate for every account (`max_bit_rate`, an account's own limit wins when lower)
  and the format of smaller streams (`transcode_format`: mp3, opus, aac), both settings; the
  caches of online songs and of pictures, emptied one by one (`caches/clear?kind=`).
- `GET /v1/admin/library/covers/{id}?token=&size=`: a song's picture for the console (same
  pictures and cache as `getCoverArt`).
- `/v1/auth/login` also takes the Subsonic token and its salt instead of the password (for
  clients that keep only those, like Musonic Web), under the legacy sign-in setting.
- Artist names match whatever their spaces: « JAŸ-Z » is « JAY Z ».
- A music folder that moved (another disk, another Docker mount) is followed: tracks, likes and
  playlists stay, files are found in the new place.
- `musonic_server::cli`: the command line, for binaries that add their own providers.
- Providers can say their credentials expired: `/health` then shows `"status": "warning"` and
  the provider in `alerts`.
- Tracks without an album artist tag: the album goes to the main artist ("A feat. B" → "A").
