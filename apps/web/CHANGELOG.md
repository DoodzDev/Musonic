# Changelog — Musonic Web

All notable changes to the web client are documented in this file.
Releases are tagged `web-vX.Y.Z`.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

## [1.12.2] - 2026-12-26

### Changed
- Sign-in: the server's address is filled in when that server hosts the player. An address typed without `http://` works on a home network.
- The Library's search ignores the order of the words, and leads to the search of all the music.

### Fixed
- **Keyboard**: a song can be started from a list (Tab, then Enter). Its button only existed under the mouse.
- Sign-in: "Signing in…" no longer lasts for ever when the server does not answer (15 seconds). From a page in `https://`, a server in `http://` gets an explanation and the address of its own player, instead of "unreachable".
- On a phone, the cover, the title and the buttons of a playlist or an album are centred again.
- **Incomplete answers from a server no longer break a page**: a missing title, artist or cover, an empty entry in a list, or a single item sent without its list are now read safely.
- **A display error stays where it happens**: a card that fails is left out, a page that fails says so while the menu, the player and the music go on. Before, the whole site was replaced by an error message.
- Home: when the server is in error, the page says it could not load, instead of saying the library is empty.

## [1.12.1] - 2026-12-25

### Fixed
- **Player bar: the "⋯" button** opened its menu out of the window; only a right click showed it.
- **The artist's name opens their page** in the full-screen player and in the floating mini player. In the player bar it did nothing while another device was playing (with the app, from the next app version).

## [1.12.0] - 2026-12-23

### Added
- **Shared playlists** (#24, ADR-034, with a Musonic Server that has them): "Share with accounts" in a playlist's menu invites people of your server by their account name. They add, move and remove songs; everyone sees the change at once, without reloading, and a song's menu says who added it. A member can leave from the same menu.
- **Jam** (#17, ADR-035, with a Musonic Server that has it): in the queue, the **Jam** tile shows a QR code. Your guests scan it and a web page opens, without an app or an account: the song playing, the queue and the lyrics. You choose whether they add songs or only look, see who is there, and end it when you want. The music only plays on your devices.
- **Volume normalization** (#27), in Settings under Playback, off by default: songs play equally loud, by song or by album. The loudest are turned down, none is turned up. Works with the crossfade. Levels come from the server (Musonic Server 1.15, or any server that sends `replayGain`). Not shown on iPhone and iPad, where a page cannot set the volume.

### Changed
- "Add to a playlist" no longer lists other people's public playlists, which refused the song.

### Fixed
- After a network cut or a server restart, Play did nothing until the page was reloaded. The song now goes on by itself, at the second it had reached, for a minute after the cut; then Play starts it again.
- On a phone, "New playlist", "Import", "Add to a playlist" and the sleep timer were partly hidden by the bottom bar.
- Musonic Connect: after a network cut, the other devices got the position from before the cut.
- **iPhone lock screen: Previous and Next** (#19). iOS showed "back 10 s / forward 10 s" in their place; the player now refuses these two and gives its buttons again each time a song starts, crossfade included.
- **iPhone: reordering the queue with a finger** (#20). While a song is held by its handle, the list no longer scrolls under the finger and iOS no longer opens its text selection.

## [1.11.0] - 2026-12-22

### Added
- **Your own avatar** (#22, ADR-039, with Musonic Server 1.14 or later): click your avatar, then the small pencil, to choose one or two letters or a musical motif (note, vinyl, headphones, wave, hat) on one of six colours. It is kept with your account: the app and your other browsers show the same one, at once. "Default" goes back to your initial on orange. Musonic's own orange stays the app's colour.
- **Artist page: compilations and "Appears on"** (#23). A Compilations filter beside Albums and Singles when the artist has some; "Appears on" lists the albums of others the artist is credited on (Musonic Server).

### Changed
- **One button for your account** (#22): on phones, the avatar alone, top left; the settings gear is gone, Settings stays in the profile menu, as on the computer.
- **Shuffle off reads "in order"** (#21): two straight arrows instead of a greyed shuffle icon, in the player, the queue and on albums, playlists and artists. Each state of the button has its own drawing, as Repeat.
- **Search: a top result for more searches** (#23). It was shown only for an artist named exactly as typed; now also for an artist whose name starts with the text ("hans zim") or with a typo ("stromea": Stromae), with its popular songs. With Musonic Server, results come most relevant first and a typo finds the library.

### Fixed
- **Lyrics follow the device that plays** (#16): when the web player controls another device through Musonic Connect, the lyrics scroll with that device's song, and clicking a line moves its playback there.
- **The profile menu's windows** (About, log out) open above the phone's tab bar, even after scrolling.

## [1.10.0] - 2026-12-19

### Added
- **Statistics, in beta** (#28, with Musonic Server 1.13 or later), in the profile menu: what you listened to this month, this year or since the start, moving back month by month or year by year. Minutes (with the hours) and plays, top artists, songs, albums and genres, the hours you listen, decades, artists you discovered. Days and hours follow your time zone. Only you see your statistics.
- **Your recap, told in cards** (#28, with Musonic Server 1.13 or later), as in the app: a banner on Home announces the latest recap (older ones stay in Statistics); each card goes on by itself after about 5 seconds (longer for lists); click right or press → to go on, left or ← to go back, hold the click or press Space to pause, Escape to close. Also from the Statistics page. Each card can be shared as an image (1080 × 1920): the share sheet on phones, a download elsewhere.

## [1.9.0] - 2026-12-18

### Fixed
- **"Recently played" is the same as on the phone** (#18, with Musonic Server 1.12 or later): it shows what the account launched on any device (albums, playlists, liked songs, Magic Mixes, artists, songs played alone), then the recently played albums, as the app. What you launch on the web shows on the phone too. Other servers: the recently played albums, as before.

## [1.8.0] - 2026-12-16

### Changed
- **On a phone, the web looks like the app** (side-by-side screenshots with the Android app):
  - top bar as the app's: avatar and settings gear at the top left of Home, Search and Library, the page's title joining them once the large title scrolls away, over a fade to black; a round Back button on every other page;
  - 20 px side margins, as the app;
  - Home: quick access on two columns of 56 px tiles with the kind (Song, Album, Playlist) under the name; 150 px cards and 104 px artist bubbles in the rows; the app's spacing between blocks;
  - album, playlist, mix, artist and Liked Songs pages: blurred cover behind the header, centred cover and title, the album's artist in orange with its genre and year, a wide Play button with the shuffle switch beside it, other buttons on a row below;
  - album tracks: number and title (the artist only when it is not the album's), heart and "add to playlist" always shown;
  - Library: search, grid/list and "+" as round buttons at the top right ("+" offers New playlist or Import with Musonic Server); the search field opens above the tabs with Cancel; Liked Songs and My Music as the app's two gradient tiles; "No playlists" with a New playlist button when there is none; the app's genre tiles;
  - Search: the app's field (grey, radius 12, no edge), no subtitle;
  - album page: round Add (to the library), Download and More under Play, the "⋯" at the top right of the bar, the file format badge ("MP3 128", "FLAC") next to genre and year, a Download button on each track, and "5 songs · 17 min / Released in 2018" under the list;
  - playlist page: a square Edit button next to Play and Shuffle, the "⋯" at the top right of the bar;
  - artist page: the photo across the screen with the name on it, then Radio, Shuffle and a round Play on one line; popular songs show their album under the title and heart, add and download; "Releases" as one row of cards with their year, the filters under the title; no "Artist" under the similar artists;
  - detail pages: the page's name comes into the top bar, centred, once its title has scrolled away;
  - full player: a handle and two-line header (where it plays from, then the album; the device when it plays elsewhere), the cover at the app's size, round add and like by the title, a thin bar with the times and the format badge under it, big Previous / Play / Next without the white disc, and devices, lyrics, shuffle, repeat (an episode: speed) and queue along the bottom; the sleep timer stays in the "⋯" menu, as in the app.
  - Home: a white Play button on the covers of "Recently played".

### Added
- **Update bubble.** When a newer Musonic Web is put online while a tab is open (each build writes `version.json`, read at start, every 30 minutes and when the tab comes back), a bubble slides in at the top right with a spring, like a macOS notification (from the top on a phone): "Reload" gets the new version, "Later" hides it for a day.
- **Lyrics word by word (karaoke).** When lrc.red (https://lrc.red) has the song, each word of the line being sung fills with white as it is sung, in the lyrics panel and the full-screen player, phone and computer. "Synced lyrics: lrc.red" under the lyrics links to it, as lrc.red asks. Otherwise the lyrics come as before: the music server, then LRCLIB.
- Lyrics: after you scroll them by hand, they come back to the line being sung 2 s after you stop (on the web they used to jump back at every line; in the app they sometimes never came back).
- **Home: "For you" and "Artists to discover"**, as in the app, right after "Recently played" (phone and computer): tall cards of albums found online from the artists you played lately (their top songs' albums you do not have, with the "Online" badge and a Play button), then artists like the ones you play that you do not have yet (Musonic Server's discover pick). Nothing without the network.

### Fixed
- Three icons (pencil, pin, filled pin) carried a code comment inside their drawing.
- **Downloads the browser cleared no longer look downloaded.** A browser that did not promise to keep the site's storage may clear it when the disk runs low; the songs then stayed in the Downloads tab and did not play without a network. At start, the songs whose file is gone are taken off the list and the Downloads tab says how many, to download again. It also says when this browser may clear them (installing the site as an app usually prevents it) (AUD-024).

## [1.7.1] - 2026-12-14

### Changed
- Search: with Musonic Server, the hits of the artist typed are asked at the same time as the search, so they show with the best result (ADR-036 B).

## [1.7.0] - 2026-12-13

### Added
- **"Next" starts an online song at once.** With Musonic Server 1.10 or later, the next song of the queue is prepared on the server as soon as a song starts, so skipping to it no longer waits for the online catalog.
- **"⋯" on the song playing**, in the full player (top right on a phone, next to ♥ and + on a computer) and in the player bar: its whole menu, as in the app — start a radio, play next, add to the queue, add to a playlist, like, go to the album or the artist, and the sleep timer. Going to the album or the artist closes the full player, as in the app.
- **The queue works as the app's**: Shuffle, Repeat and Autoplay tiles under the current track; "Edit" (beside "Up next") selects tracks to play them next or remove them, or clears the queue, with "Undo" in the toast.
- **"⋯" on a playlist page, as the app's playlist sheet**: edit the playlist, change its cover (an image from the computer or phone, kept in this browser as the app keeps it on the phone, shown everywhere the playlist appears; "Reset the cover" puts the server's back), add it to the queue or to another playlist, delete it. Edit and Delete left the row of buttons for it.
- **The Library's tools from the app**: search in the library (names and album artists, accents ignored), sort (Recent: what you played last; Recently added; Alphabetical), grid or list, and "Pin" (right click on a card, or a playlist's "⋯") to keep an entry on top. Saved in this browser.
- **"Recommended for you"**, from Liked Songs, as in the app: songs close to what you like (the top songs of three liked artists and songs similar to five liked songs, never one you already like), "New suggestions" for another pick.
- **Several accounts, as in the app**: "Add account" in the profile menu signs in another account or server without leaving the current one; a tap on an account switches to it; logging out hands over to the next one. Each account is kept like a single one was (this tab only, or this browser when "Remember me" was ticked); the password itself is never stored.
- **Listen offline, as in the app**: "Download" in the menu of a song, an album or a playlist keeps the songs and their covers in this browser; the Library's new "Downloads" tab lists them (with the space used, and "Remove all"). Without a network the web app still opens (its files are kept by a service worker), the Library opens on Downloads and the songs play, seek included. Saved without the account's credentials; the browser is asked to keep them. A green mark before the artist shows the songs kept, and Liked Songs gets a "Download" button for all of them.
- **Settings from the app**: autoplay, Magic shuffle (third position of the shuffle button), always go back to the previous track, progress style (classic bar or the app's waveform in the full player), streaming quality (Original, 320, 192 or 128 kbit/s: a browser cannot tell Wi-Fi from mobile data, so one choice) and the start tab (Home, Search or Library).

### Changed
- **The library is yours, as in the app**: the Albums and Artists tabs show the albums and artists added to the library and those of your liked songs, no longer the whole server (still one click away in "My Music"). "Add to library" / "Remove from library" in the menu of an album or an artist, and a ⋯ button on album and artist pages opens that menu.
- **The "⋯" menu of a song is the app's**: a header with the cover, title and artist, then the same actions in the same order, each with the app's icon (the shared icon set), and the same wording ("Add to playlist", "Go to album"…). "Manage in playlists" when the song is already in one.

### Removed
- The "Browse" page (recently added, most played, random, decades), no longer linked since the new Search page: the same content is on Home and in Search.

## [1.6.0] - 2026-12-13

### Changed
- **The Search page suggests new artists, as the app**: "For you", two "In the same style as …" and "Artists to discover", artists like the ones you listen to, never them, a new pick on every visit ("Another pick"). Magic Mixes stay on the Home page; the Browse tiles left the Search page. With Musonic Server 1.8 or later.

### Fixed
- **The player opens over plain HTTP again**: on a server reached by its IP address without HTTPS (a LAN or Tailscale address, for example), the player crashed right after login with "Something went wrong while displaying this" ([#15](https://github.com/DoodzDev/Musonic/issues/15)).

## [1.5.2] - 2026-12-12

### Added
- **Phone: reorder the queue with a finger**, by the handle (≡) next to the cross, as in the app: the row follows the finger and the list scrolls by itself near its edges.

### Fixed
- **Picking a song in the queue no longer drops the ones before it.** With 1 playing and 2, 3, 4, 5 to come, picking 3 played it and removed 2; now 3 plays and 2, 4, 5 follow, as in the app.

## [1.5.1] - 2026-12-12

### Changed
- **Phone layout: the same bottom bar as the app**, more compact (mini player 56 px, tabs 54 px), on solid surfaces instead of a live blur (as the Android app), and the same fade beneath.
- **Phone: filters on one row** that scrolls sideways, and the page's actions (Import, New playlist) side by side.
- **The profile avatar steps aside when the page scrolls**: it no longer hides the end of a row.
- **Full-screen player with lyrics (computer): the title and the controls line up with the cover.**
- **Cards ask for lighter covers** (450 px instead of 600): about a third fewer bytes on the home page.

### Fixed
- **Opening the app no longer downloads the current song or announces it as playing.** With a restored queue, the whole audio file was fetched (4 MB) and a "now playing" was sent to the server and to Last.fm / ListenBrainz while nothing played. The file now loads when you press play, and "now playing" goes out once it really plays.
- **Phone browsers: the bottom bar no longer slips under the address bar** (heights follow the visible screen, `dvh`).

### Security
- `react-router` 8.5.4 (high-severity advisory in 8.4.0).

## [1.5.0] - 2026-12-11

### Added
- **Radios.** "Start radio" in a song's menu, and a Radio button on artist pages: the queue fills with songs in the same style, from your library and the online catalog, and keeps filling as it plays. With Musonic Server 1.6 or later; on another server, the radio uses its similar songs.

### Changed
- **Artist pages show the artist's real popular songs** (with Musonic Server 1.7 or later), each one played from your library when you have it. 5 at first, "Show more" for 10, "See all" for the whole ranking; Play goes through all of it.
- **Discography**, each title once, newest first, with All / Albums / Singles and EPs filters.
- **Search**: the artist named as typed comes first, with a Radio button and its popular songs; podcasts only in their filter, no longer among the music results. With Musonic Server 1.7 or later, Songs keeps loading online songs as you scroll.

### Fixed
- **Turning shuffle on while a list plays now shuffles the whole list**, songs already played included, as when a song is clicked with shuffle already on (shared playback engine).

## [1.4.2] - 2026-12-04

### Added
- When your server sends plays to a self-hosted ListenBrainz (Musonic Server 1.3.2), the ListenBrainz token field says which server to take your token from, instead of listenbrainz.org.

## [1.4.1] - 2026-11-13

### Changed
- **Lighter settings**: each explanation now hides behind a circled « i »; « Show the time left » became a choice between two examples taken from the song playing (the time left ticks as it plays; 3:45 and -1:21 when nothing plays).
- When ListenBrainz or Last.fm refuses your account, a circled « i » shows the service's reason.
- **Settings in two columns on a computer** (playback and language on the left, Musonic Connect and scrobbling on the right), and a shorter scrobbling block: one line per service, the ListenBrainz token field opens on « Connect ».

## [1.4.0] - 2026-11-13

### Added
- **Scrobbling** (Settings, with Musonic Server 1.3): connect your ListenBrainz account (paste your token) or your Last.fm account (allow Musonic on Last.fm's page). Your plays are then sent from the server, even when the page is closed.

### Fixed
- The Settings window shows above the player bar and the phone Dock, and scrolls when it is taller than the screen.

## [1.3.1] - 2026-11-13

### Fixed
- On a server that refuses token sign-in, the sign-in form says so (Subsonic code 41) instead of « Wrong username or password ».

## [1.3.0] - 2026-11-13

### Added
- **A phone layout** (screens up to 760 px wide), the way to use Musonic on an iPhone: like the Android app, a floating mini player sits above the Home and Library tabs and the search button. Tap it or swipe it up for the full player, swipe it left or right to change track.
- **The full player on a phone**: a large cover, big buttons, then lyrics, devices, sleep timer and queue; the lyrics and the queue take the cover's place. Swipe down or tap the chevron to close it.
- **Lock screen and notification controls show the progress bar** (and play / pause), on phones and on computers that display it.
- **Add to the home screen** on an iPhone opens Musonic full screen, under its own name.

### Changed
- **On a phone, pages fit the screen**: shelves scroll sideways, track lists show the cover, title, heart and « ⋯ », a tap plays a track, menus and dialogs rise from the bottom, and the search field no longer opens the keyboard by itself.
- **Links are no longer underlined** (only on hover with a mouse), and the track title in the player bar keeps its color.

### Fixed
- The track playing, at the top of the queue, was greyed out.

## [1.2.0] - 2026-11-10

### Added
- **YouTube Music playlists** in « Import a playlist » (with Musonic Server 1.2.0 and a YouTube key set in its console). The preview names the service and says how many videos are no longer available (deleted or private); albums, liked songs and mixes are refused with the reason.
- **Musonic Connect** (beta, with Musonic Server): the « Devices » button lists your devices (each tab is one) and moves playback to any of them at the same second. While another device plays, the player bar becomes its remote: its track, position, buttons and volume, with its icon (« Playing on Pixel 10 » on hover). Synced playback (one device at a time) is a switch in the same window.
- **Your last listening comes back** when the page opens, paused where you stopped, on this device or another one.
- **Show the time left** (Settings): the track's length is shown by default.
- **Crossfade between tracks** (Settings, 0 to 12 s, off by default): the next track fades in over the end of the current one, which stays shown until it ends; never on a track you skip yourself nor between podcast episodes. Contributed by flumz-tv (#12).

### Changed
- **Settings in the mobile app's order**: playback first (crossfade, then the time left), the language, Musonic Connect. « Crossfade » is now « Crossfade between tracks ».
- **The profile menu** keeps Settings, About (version, the project's and the creator's websites) and Log out, now asked first. No more account switching.

## [1.1.0] - 2026-10-29

### Added
- **Install Musonic Web as an app** (computer or phone): its own window and icon, from the browser's install button.
- **Podcasts** (with Musonic Server): search shows and the episodes where someone speaks, open a show before following it, follow it and find it in the Library. Episodes resume where you stopped (on every device), play faster (up to 2×), jump back 15 s or forward 30 s; their transcript shows like lyrics when the show publishes one. A found episode opens its show and plays.
- **Import a Spotify or Deezer playlist** (Library → Import, on a Musonic Server): paste the playlist's address, check its name, cover and songs, and Musonic makes it again with songs from your library and the online catalog. The import runs on the server (you can close the window) with its progress shown live, then a report lists the songs not found and the uncertain ones (a close version used instead). A Spotify playlist is read up to its first 100 songs; for the rest, put them in a second Spotify playlist and paste its address in the report: its songs are added to the same playlist. The report can look for the missing songs again. The report stays available from the playlist's page.

### Security
- Cover and audio addresses (which carry the sign-in) are never sent to other sites as the page they come from.
- **On a Musonic Server, the browser keeps a device key instead of a token made from your password.** The password is used once at sign-in; the key, named after the browser, is listed in the server's console and can be revoked there. Other Subsonic servers keep the token as before.

### Changed
- **Play, Previous, Next and Add to queue** use the same icons as the mobile app (shared icon set).
- **Edit a playlist in place** — “Edit” turns the page into its edit mode: the name and description become fields, each song gets a handle to drag it to a new place (or the up and down arrow keys) and a “−” to remove it; “Done” saves everything at once, Escape or “Cancel” drops the changes. It replaces the name and description dialog.
- **Log out revokes the browser's key** on a Musonic Server.

### Fixed
- **A refused account goes back to the sign-in form with the reason** (key revoked, account suspended, password changed) instead of showing errors and an empty library.
- **Plays are now counted.** The web client never told the server what you listened to, so "Recently played", "Most played" and the top songs stayed empty. A track counts once you have really listened to half of it (or 4 minutes, tracks under 30 s never count): skipping to the end does not count. The track also shows as "now playing" while it plays, and the home picks up the new plays on your next visit.
- Liking an online track, or adding it to a playlist, now works: the track is first imported into your library (a message tells you while it downloads), then liked or added under its library id. Before, the server could not find it and nothing happened.

## [1.0.0] - 2026-10-19

The first complete release of Musonic in the browser, made for desktop. Use it online at https://doodzprog.github.io/Musonic/app/ or host it yourself with `Musonic-Web.zip`.

### Added
- **Sign-in** to Navidrome or any Subsonic-compatible server with token authentication: the password is never sent in clear. **Remember me** keeps you signed in on your own computer, after a clear warning about the token stored in the browser.
- **Home** like the mobile app: quick access, recently played, favourite artists, “More like…”, “Because you liked…”, Magic Mixes, rediscover, new in your library, random.
- **Library**: playlists with Liked Songs and My Music, albums, artists, and **Play by genre**.
- **Search** in your library with Songs / Albums / Artists filters and endless results, plus **Browse**: recently added, most played, random and one tile per decade.
- **Magic Mixes**: eight mixes a day from your favourite genres, each with its own page like a playlist.
- **Playback engine shared with the mobile app**: shuffle off / on / Magic, repeat all / one, autoplay, previous restarts after 3 s; Space and Ctrl + arrows; media keys and the desktop media controls.
- **Queue** panel in zones (now playing, added by you, next up, autoplay): play from any entry, remove, **reorder by drag and drop**.
- **Synced lyrics**: from the server, else from LRCLIB; the line being sung is highlighted and a click jumps to it.
- **Full-screen player**: blurred cover background, large cover, lyrics beside it, like, controls and volume, and the browser’s full screen.
- **Floating mini player**: a Picture-in-Picture window (Brave, Chrome, Edge) that stays on top of everything, even when the tab is hidden or the browser minimized. Its layout follows its size, from one thin line to a large view with like and the next track.
- **Track rows**: a heart for liked songs and a “+” / “✓” showing at a glance whether the song is in one of your playlists. Right click or “⋯” for play next, add to queue, add to a playlist, like, go to the album or the artist.
- **Add to a playlist** box with the covers and track counts; it also removes the song from a playlist.
- **Playlists**: create, edit the name and description (synced with every client), delete. The sidebar lists the most recently played first, with a play button on hover.
- **Resizable side panels**: drag the edge, double-click to reset.
- **English and French**: the browser language by default, your choice remembered and shared with the Musonic website. Settings in the profile menu, at the top right.
- **Self-hosting**: `Musonic-Web.zip` in every `web-v` release, with a short guide.
