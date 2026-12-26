# Changelog — Musonic Mobile

All notable changes to the mobile app (Android) are documented in this file.
Releases are tagged `mobile-vX.Y.Z` (older releases were tagged `vX.Y.Z` and renamed on 2026-10-12).

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

## [2.12.2] - 2026-12-26

### Changed
- The search inside My music, Liked songs, a playlist, the Library and "Add to a playlist" ignores accents, and finds a title and its artist typed together ("hoppi sigur").
- The Library's search says which tab it looks in, and leads to all your songs.

### Fixed
- **Several accounts on the same phone**: each one has its own downloads. They were shared: a song of one account showed in the other, and two servers could mix up their files. Nothing is lost: the songs downloaded before this version stay with every account already on the phone, and an account finds its own again when it signs back in. The lists kept for offline (songs, playlists, albums) no longer show those of the account before.
- Offline, playing something that is not downloaded emptied the queue and stopped the music without a word. The music goes on, and a message says why.
- The "offline" banner was hidden behind Android's three navigation buttons.
- In a playlist, the first song was always the one highlighted, whatever was playing.
- New playlist: the keyboard no longer covers the buttons.
- **Incomplete answers from a server no longer break a page**: a missing title, artist or cover, an empty entry in a list, or a single item sent without its list are now read safely.
- **A display error no longer closes the app** (#38): a card that fails is left out, a page that fails says so with "Try again" and "Back", and the music goes on.
- Home: when the server is in error, the last home page stays with a message, instead of an empty one saying there is nothing yet.
- Changing account: "Recently played" is now kept per account, and the queue of the previous account is closed (its songs could not play on the other server).
- Songs without an artist (`[Unknown Artist]`, `Various Artists`) no longer get the photo, popular songs or suggestions of an unrelated artist.
- Sign-in: a full address pasted after the `https://` already in the field is accepted.

## [2.12.1] - 2026-12-25

### Fixed
- Recap: a tap on the right went back, or did nothing on the first card, when it landed on a title or a cover. The right side now always goes on, the left side always goes back.
- Shared playlists: a song added by someone else just as you started to edit could be removed by your save, and one added while you were editing did not show after "Cancel".
- The home screen crashed when an album under "For you" had no cover online (#38).
- Musonic Connect: the app now sends the artist of its songs, so their page opens from the web player and stays reachable after a transfer.

## [2.12.0] - 2026-12-23

### Added
- **Shared playlists** (#24, ADR-034, with a Musonic Server that has them): "Share with accounts" in a playlist's menu invites people of your server by their account name. They add, move and remove songs; everyone sees the change at once, and a song's menu says who added it. A member can leave from the same menu.
- **Jam** (#17, ADR-035, with a Musonic Server that has it): in the queue, the **Jam** tile shows a QR code. Your guests scan it and a web page opens, without an app or an account: the song playing, the queue and the lyrics. You choose whether they add songs or only look, see who is there, and end it when you want. The music only plays on your devices.
- **Volume normalization** (#27), in Settings under Playback, off by default: songs play equally loud, by song or by album. The loudest are turned down, none is turned up. Works with the crossfade, with the screen off and on downloaded songs. Levels come from the server (Musonic Server 1.15, or any server that sends `replayGain`).

### Changed
- "Add to a playlist" no longer lists other people's public playlists, which refused the song.
- **Less memory: about 46 MB on a small phone** (428 to 382 MB on a Galaxy A05s). The full player, kept ready to open at once, held several large pictures for its background; the same background is now drawn by the graphics chip. It looks the same.

### Fixed
- Musonic Connect: after a network cut, the other devices got the position from before the cut.
- Someone else's public playlist no longer offers to rename, edit or delete it, and its menu names its owner instead of "by you".

## [2.11.0] - 2026-12-22

### Added
- **Your own avatar** (#22, ADR-039, with Musonic Server 1.14 or later): in the Profile sheet, touch the pencil on your avatar to choose one or two letters or a musical motif (note, vinyl, headphones, wave, hat) on one of six colours. It is kept with your account: the web player and your other devices show the same one, at once. "Default" goes back to your initial on orange. Musonic's own orange stays the app's colour.
- **Artist page: compilations and "Appears on"** (#23). A Compilations filter beside Albums and Singles when the artist has some; "Appears on" lists the albums of others the artist is credited on (Musonic Server), before similar artists.

### Changed
- **One button for your account** (#22): the avatar alone, at the top right of Home, Search and Library; the settings gear is gone, Settings stays in the Profile sheet.
- **Shuffle off reads "in order"** (#21): two straight arrows instead of a greyed shuffle icon, in the player, the queue, on albums, playlists and artists, and on Android Auto. Each state of the button has its own drawing, as Repeat.
- **Search: a better top result** (#23). After a name typed exactly or its beginning, the first artist when the text is its name with a typo ("stromea": Stromae), else the first song as the server ranks them ("one more": One More Time), instead of the first artist found. With Musonic Server, results come most relevant first and a typo finds the library.

### Fixed
- **Lyrics follow the device that plays** (#16): when the phone controls another device through Musonic Connect, the lyrics scroll with that device's song, and touching a line moves its playback there.

## [2.10.0] - 2026-12-19

### Added
- **Statistics, in beta** (#28, with Musonic Server 1.13 or later), in the profile sheet: what you listened to this month, this year or since the start, moving back month by month or year by year. Minutes (with the hours) and plays, top artists, songs, albums and genres, the hours you listen, decades, artists you discovered. Days and hours follow the phone's time zone. Only you see your statistics. An artist or album opened from Statistics comes back to it.
- **Your recap, told in cards** (#28, with Musonic Server 1.13 or later): at the end of each month (from 20 plays) and of each year (from 50 plays), and in December for the year so far, a banner on Home announces your latest recap (older ones stay in Statistics) and opens it: one card at a time, as stories: each card goes on by itself after about 5 seconds (longer for lists), tap right to go on, left to go back, hold to pause, swipe down to close; with TalkBack on, cards wait for you. The year: the first song you heard, your figures, genres, your top artist, top 5 artists, songs and albums, the year month by month, your rhythm, decades, discoveries, and a summary. A month: figures, artist and song of the month, genres, discoveries, rhythm and the change from last month. Cards with too little to say are left out. Minutes are an estimate (the length of the songs heard). Also from the Statistics screen. Each card can be shared as an image (1080 × 1920, the size of stories) through Android's share sheet.

## [2.9.0] - 2026-12-18

### Fixed
- **"Recently played" is the same on every device** (#18, with Musonic Server 1.12 or later): what you launch on the phone, on another phone or on the web player shows in each one's "Recently played", in the library's "Recent" order and in Android Auto. Launches made offline are sent when the server answers again; the first time, this phone's list is sent so nothing is lost. Other servers: this phone's list, as before.

## [2.8.1] - 2026-12-16

### Fixed
- **Plays made offline now count.** A song listened to without network (downloaded songs, a tunnel, a server briefly away) was never counted: no play count, nothing in "Recently played", nothing sent to Last.fm or ListenBrainz. The phone now keeps each play with the time it was made and sends it as soon as the server answers (up to 500 plays waiting per account).
- **Next works again within a few seconds after a network cut.** When the network came back, Next did nothing for about 20 seconds: the app now asks the server as soon as the phone has a network again, and a Next pressed while it reconnects plays once the server answers. A song that failed to load during the reconnection no longer stays in error (empty cover, 0:00): it is tried again by itself.

## [2.8.0] - 2026-12-16

### Added
- **Updates from inside the app.** A newer version shows a bubble at the top, like a macOS notification (it drops in with a spring, swipe it up to put it off for a day): "Update" downloads it with its progress in the bubble and installs it. Android asks once to let Musonic install apps, and confirms the first update; from Android 12 on, the next ones install without a question once Musonic installed itself (Google Play Protect may still offer to scan an app it does not know). Android does not let an app reopen itself: a notification "Musonic X is installed" does, and the app then says so. The APK is checked first (this app, newer, signed with the same key). "Check for updates" in the profile uses the same bubble; the white Android alert is gone.
- **Lyrics word by word (karaoke).** When lrc.red (https://lrc.red) has the song, each word of the line being sung brightens as it is sung. "Synced lyrics: lrc.red" under the lyrics opens it, as lrc.red asks. Otherwise the lyrics come as before: the music server, then LRCLIB.
- Lyrics: after you scroll them by hand, they come back to the line being sung 2 s after you stop (on the web they used to jump back at every line; in the app they sometimes never came back).

### Fixed
- Home: « Artists to discover » showed artists already in the library (with Musonic Server, similar artists are library artists sharing a genre); it now shows the server's discover pick, artists like the ones you play that you do not have, as the web does. Another server's similar artists are still used, those it marks as not present.

## [2.7.1] - 2026-12-14

### Changed
- Search: with Musonic Server, the hits of the artist typed are asked at the same time as the search, so they show with the best result instead of about a second later (measured on an A05s: songs in place 3.2-3.7 s → about 2 s); the full list for « Play » follows in the background, rows do not move (ADR-036 B).
- Full-screen player: it rises once its window is up, so its first frames are no longer lost to building it; dragging it down is followed on the UI thread, and when let go it springs back or closes at once (a ~240 ms pause before measured on an A05s).
- Full-screen player opens at once: built a few seconds after launch and kept ready below the screen instead of in a window of its own, it starts rising about 50 ms after the tap (about 300 ms before, measured on an A05s) and rises in one go; its position bar is the only part redrawn each second, and closed it polls nothing.
- Changing track in the full player is smooth: the previous cover stays until the next one is ready, then the next one fades in over it (160 ms, one opacity on the UI thread) (a grey square showed for up to half a second, the next cover being preloaded at the wrong size), the Play button no longer flashes and the cover no longer shrinks while the new track loads, and the cover goes back in place in a short ease-out (no slow spring tail) without stalls (Reanimated updates the screen directly on Android).
- Navigation paints no background of its own under the screens: every pixel was drawn 4 times or more on each frame, now about once.

## [2.7.0] - 2026-12-13

### Added
- **Play by genre**, under the playlists of the Library, as in the web client: each genre with its number of songs, most filled first; a tile opens the genre's page (all its songs, Play and Shuffle).
- **"Play next" in a song's menu**, as on the web: the song plays right after the current one (the web's action, now in the app too), with its own icon.

### Changed
- **The Search tab suggests new artists instead of the ones you already play.** "For you", two "In the same style as …" and "Artists to discover", artists like the ones you listen to, never them, a new pick on every visit; pull down for another one. The genre tiles are gone (genres stay in the Library). With Musonic Server 1.8 or later.
- **A more compact bar at the bottom** (portrait): the mini player and the tabs take 20 dp less height (126 dp instead of 146), the tab capsule and the search circle kept, the round cover centred in the mini player; what scrolls beneath fades out sooner.

### Fixed
- **Landscape, phone turned with the navigation bar on the left**: the side bar (tabs, search, mini player) no longer sits under the phone's navigation buttons; it moves beside them.
- **Sign-in screen**: the page now scrolls up above the keyboard, so the password field stays in sight while typing (the full-screen keyboard of landscape mode is off too); an eye button shows or hides the password, as on the web.
- **The like, add and download buttons of a song row answer a slightly wider touch** (48 dp, Android's minimum), same look (AUD-018b M06).

### Performance
- **Faster search and artist page (ADR-036).** The best result comes about half a second sooner (shorter wait after typing, a lighter first answer, more songs as the list scrolls); the artist's hits keep their place while they load, so the list no longer jumps under the finger. With Musonic Server 1.10 or later, the hits and the artist page's popular songs come ranked by the server in one request, asked alongside the artist: the phone no longer asks the online catalog for them.
- **"Next" starts an online song at once.** With Musonic Server 1.10 or later, the next song of the queue is prepared on the server as soon as a song starts (or the queue changes), so skipping to it no longer waits for the online catalog.
- **Lighter lists while playing**: a song row, a library row or card is only drawn again when what it shows changes. Before, every play, pause or like drew every visible row again, as the screens give each row new functions each time (AUD-018b C2, second part).
- **Less battery with the screen off**: the check that the server answers runs once a minute instead of every 10 seconds while the app is in the background and the server answers (it wakes the phone's radio each time). It stays quick while the server does not answer, so Android Auto still leaves offline mode soon after a tunnel, and runs at once when the app comes back on screen. The played position (for the play count and the saved place) is read every 5 seconds with the screen off instead of every second; the play count stays exact (AUD-018b M07).
- **Lists no longer redraw every 300 ms while something downloads**: they follow each download's status (queued, downloading, done, failed), not its progress (AUD-018 C2, first part).
- **Covers come in a few standard sizes** (128, 300, 600, 1000 px, as on the web): a row, a card, the album hero and the player share the same files instead of one per size, in the server's cache and the phone's (AUD-018 C8).

## [2.6.0] - 2026-12-11

### Added
- **Radios.** "Start radio" in a song's menu, and a Radio button on artist pages: the queue fills with songs in the same style, from your library and the online catalog, and keeps filling as it plays. With Musonic Server 1.6 or later; on another server, the radio uses its similar songs.

### Changed
- **Artist pages show the artist's real popular songs**, as streaming services rank them, not your most played songs of the artist: each one plays from your library when you have it, online otherwise. 5 at first, "Show more" for 10, "See all" for the whole ranking (up to 100).
- **Play on an artist page goes through the whole ranking**, no longer stopping after 10 songs. The Radio (next to it) is the one that mixes in other artists.
- **Lighter artist header**: a round Play button and Shuffle on the right, Radio on the left; the songs start higher.
- **Search results, reorganized**: the artist found first comes with its popular songs right under it, then "With <artist>" (its essentials, its radio), the albums and the artists, then more songs that keep loading as you scroll (online songs included, with Musonic Server 1.7 or later). Filters All / Songs / Artists / Albums / Podcasts replace the All / My library / Online switch; podcasts have their own filter and no longer crowd the music results.
- **Releases**, newest first, each title once, with All / Albums / Singles and EPs filters. The count under the name only counts your own albums.

## [2.5.1] - 2026-12-11

### Fixed
- **The app no longer gets slower and slower as you search.** Pressing the Search or Library tab added a new page on top of all the previous ones instead of going back to the start of the tab, so every artist, album and search you had opened stayed in memory (about 115 MB more after each search on a 4 GB phone, until Android closed the app). The tab now goes back to its first page and frees the others.
- **Lighter search results and shelves.** The results page used to build all 80 songs and all 40 albums at once, even those far off screen (about 3,300 interface elements on a small phone, now about 1,200). Only the visible rows and cards, plus a few around them, are built; nothing changes on screen.
- **Artist pages open much faster.** The page waited for everything before showing anything: the songs of eight whole albums, the popular songs, then two online lookups. It now appears as soon as the server answers; the photo and similar artists fill in after, and the eight albums are only read when there is no ranking to show.
- **Less battery used with the player open.** A long song title kept scrolling forever, which redrew the screen about 48 times a second for as long as the player stayed open. It now scrolls once per song, then stays still.
- **Lighter artist photos in search and on the home screen.** They were downloaded at 1000 × 1000 pixels for small bubbles; they now come at 500 × 500 (the full-width photo on the artist page keeps the large one). Missing photos in search load five at a time instead of one after the other, and the results page redraws once per batch instead of once per photo.

## [2.5.0] - 2026-12-06

### Added
- **Controlling another device shows it everywhere on the phone.** While Musonic Connect plays on another device and the phone does not, the notification, the lock screen, StandBy screens, launcher widgets and watches show that device's song, and their buttons control that device (they used to start the phone's own player). With the Android audio player.
- **Queue: tap a song to play it at once.** In the queue of the full-screen player, a tap plays the song; the rest of the queue keeps its order. The handle still moves songs.
- When your server sends plays to a self-hosted ListenBrainz (Musonic Server 1.3.2), the ListenBrainz token sheet says which server to take your token from, instead of listenbrainz.org.
- **Scrobbling** (Settings, with Musonic Server 1.3): connect your ListenBrainz account (paste your token) or your Last.fm account (allow Musonic on Last.fm's page). Your plays are then sent from the server, even when the app is closed.

### Removed
- **The iOS app is no longer built or published.** Musonic now focuses on Android, where installing it is simple (one APK) and where the app can use everything the phone offers (Android Auto, the native player, downloads). An IPA had to be sideloaded with AltStore or Sideloadly, which few people know how or are able to do. On iPhone, use Musonic Web from the Home Screen (made for phone screens since web 1.3.0). Releases up to 2.4.0 keep their IPA.

### Fixed
- **StandBy screens, launcher media widgets (Niagara…) and other apps can control Musonic again.** With the Android audio player, their play, pause, next and previous buttons showed the song but did nothing; only the notification and the lock screen worked.
- **Turning shuffle on while a list plays now shuffles the whole list.** Started from its 5th song, a 30-song playlist only shuffled songs 6 to 30 when shuffle was turned on afterwards; the first ones now come back too, as when a song is tapped with shuffle already on.
- **After a network cut in the car, the songs that are not downloaded play again as soon as the server answers.** When Android Auto had started Musonic by itself (the app not opened on the phone), one cut was enough to leave only the downloaded songs playable, and Next did nothing, until the app was restarted.
- **Android Auto: a song, Play or Shuffle tapped on the car screen plays even when Musonic was closed.** The car showed the lists, but the tap was lost until the app was opened on the phone.
- In French, a request the server refuses (4xx) no longer says « Erreur serveur ».
- A download that failed now shows a red icon; a tap tries again (it went back to the grey arrow, as if never asked).
- You can remove one downloaded song: « Remove download » in its options (long press).
- When only the server is down, the banner says « Server unreachable », no longer « No internet connection ».
- On a server other than Musonic Server, the Podcasts filter (search) and the Podcasts tab (library) are hidden: only Musonic Server has podcasts.

## [2.4.0] - 2026-11-10

### Added
- **Crossfade between tracks** (Settings, 0 to 12 s, off by default), done by the native player: the next track fades in over the end of the current one, which stays shown (app, notification, car) until it ends. Never on a track you skip yourself nor between podcast episodes. At 0 s, nothing more runs.
- **Import a playlist from the app** (with Musonic Server): from « New playlist » in the Library, paste a Spotify, Deezer or YouTube Music link; the server imports it in the background and a small pill at the top shows the progress live.
- **A play button on recent cards** of Home (albums, playlists, liked songs): it plays at once, touching the card still opens the page.
- **A settings gear** beside the profile initial, on every tab.
- **Magic shuffle can be turned off** (Settings > Advanced options): the shuffle button then has two positions.
- **Musonic Connect** (beta, with Musonic Server): the « Devices » button of the player lists your devices and moves playback to any of them at the same second (« Listen here » brings it back). While another device plays, the mini player and the full player become its remote, with the time moving. When the phone opens, it takes up your last listening if it is newer, paused where you stopped. Synced playback (one device at a time) is a switch in the same sheet and in Settings.
- **Show the time left** (Settings): the track's length is shown by default.

### Changed
- **Settings reorganised** after a UX review: Playback (autoplay, crossfade), Quality and downloads (each quality explains the chosen level and its data use), Musonic Connect, Appearance (language, haptics); the rest under « Advanced options ». Clearer names and descriptions. « Check for updates » moved to Profile > About.
- **Touching anywhere on a setting's row** flips it, read by TalkBack as one switch with its state and description.
- **The player header and the queue name what is playing** (album, artist, liked songs) instead of always « playlist », among other fixes from a usability audit.
- **Android's native player is on by default** (lighter with the screen off); it can be turned off in the advanced options.
- **The profile sheet** keeps offline mode, storage, Settings, About (version, updates, the project's and the creator's websites) and Log out. No more account switching.

### Fixed
- **Albums and songs from For you, search, autoplay and magic mixes** opened nothing on Musonic Server and autoplay could loop on errors (old Deezer ids); saved queues, history and caches are converted once.
- **Unplayable tracks were skipped endlessly**: playback now stops after repeated errors, with a message that no longer blames the connection.
- **Clearing a long queue froze the app** for over 10 s on mid-range phones.
- **Battery and smoothness**: audio offload now works on MP3 and AAC (about 13 % of a CPU core saved while playing, screen off); fewer redraws of the mini player; no position polling while paused; no car menu rebuild nor full queue reading on each track change.

## [2.3.0] - 2026-10-29

### Added
- **Podcasts** (needs Musonic Server 1.1.0) — search shows and the episodes where a person speaks (in All and in a Podcasts tab), a show page with Follow, a Podcasts tab in the Library.
- **Episodes resume where you stopped**, on any device; speed (0.75× to 2×) and −15 s / +30 s jumps in the player; transcripts shown as lyrics.
- **Podcasts in Android Auto** — Library → Podcasts: the shows you follow, then their episodes (date, time left); an episode resumes where you stopped. On the car's playback screen, an episode gets −15 s, +30 s and its speed (the number on the button) instead of shuffle, repeat and like; no queue nor lyrics.

### Changed
- The search loses its « My library » filter: the Library has its own search.
- **Previous and Next are a triangle and a bar**, the same icons as Musonic Web and the console.

### Fixed
- An episode whose feed gives no duration showed a progress bar stuck at 0:01 in the full player: the player's own duration is used.

## [2.2.0] - 2026-10-29

**Android Auto, Musonic's own screens.**

### Added
- **Android Auto: a Home in sections** — Resume (the track playing, one tap to go on), Recently played, then your playlists.
- **Android Auto: the track playing stands out** in playlists and albums (level bars in place of its cover).
- **Android Auto: queue and lyrics on the playback screen** — see what comes next; the lyrics button shows the line sung live in place of the artist, on the car's own playback screen.
- **Android Auto: search** — a search button on the Home (typed when parked), and « Play … on Musonic » said to the car's assistant.

## [2.1.0] - 2026-10-29

### Security
- **Your password no longer stays on the phone.** On a Musonic Server, signing in now gives this phone its own device key: the password is used once and forgotten, and the key alone goes with each request (no more username and password in the addresses of songs and covers). The key is listed in the server's console, where it can be revoked. Accounts already saved switch over by themselves at the next launch. The password they kept is then wiped from the app's storage, not just replaced. On other Subsonic servers the app keeps a sign-in token instead of the password.

### Added
- **Sleep timer** — from the player menu: any length (hours, minutes, seconds), quick presets, or the end of the current track. Playback stops when it runs out.
- **Android Auto: albums, artists and downloads** — browse them from the car screen too, and Musonic starts in Android Auto even when the app was closed.
- **New player (test)** — in Settings, advanced mode: Android's own player, which lets the phone's audio chip decode the music. With the screen off, the app uses about three times less processor. Off by default while it is being tested.

### Changed
- **Log out really logs out**: it revokes this phone's key and removes the account from the phone; you sign in again with your password.
- **Much smaller app** — the Android download goes from 95 MB to 30 MB (64-bit phones only, unused code and resources removed).
- **My Music opens at once** — the library is kept on the phone and only downloaded again when it changed on the server; the Library tile shows the real number of songs. On a Musonic Server the Home loads in two requests instead of about twenty.
- **Smoother long lists** — album, playlist, artist pages and My Music recycle their rows: far fewer dropped frames while scrolling, less memory.
- **Lighter in the background** — the app no longer redraws or polls the playback position when nothing is on screen: much less battery used with the screen off.
- **The mini player is there from the start** — it shows the last track as soon as the app opens; Back closes the queue first.
- **Black launch screen** instead of a grey flash.
- **Short ids of Musonic Server 1.0.3** — the app converts what it saved (downloads, their covers, the queue, likes, recent plays, search history, pinned items) once, by itself, when the server starts using them. Nothing is downloaded again.

### Removed
- **The optional “Musonic API” setting** — Musonic Server now does what it did (online tracks start fast on their own); its address and key are cleared from the phone.

### Fixed
- **A server on your home network works in plain HTTP** (for example `http://192.168.1.20:4533`, a `.local` name or Tailscale): the released app used to refuse every `http://` address. Addresses on the internet still need HTTPS.
- **Plays are counted on the time really listened** — half the track (or 4 minutes); skipping to the end no longer counts, the same rule as Musonic Web.
- **Artist pictures** — artists without a picture of their own now show one of their albums instead of an empty image.
- **A refused account no longer leaves the app stuck offline**: when its key was revoked, the account suspended or the password changed, the app goes back to the sign-in screen, filled in, and says why.
- **The log out question names the account and the server** (it showed the server address twice).

## [2.0.1] - 2026-10-17

**Android Auto (beta) and a security fix.** Musonic now shows up in Android Auto, the server credentials no longer reach other apps, and two small player touches.

### Security
- **Credentials no longer reach other apps** — the cover of the playing track was published to the system media session (notification, lock screen) as a server address carrying the account username and password. Apps allowed to read the playing media (notification access, smartwatch companions, Android Auto) could read it. The player now only gets an address internal to Musonic, which reads the cover itself. Changing your Navidrome password after updating is advised.

### Added
- **Android Auto (beta)** — Musonic appears in Android Auto. Browse Library → Playlists with their covers and start a playlist from any track; play / pause, previous / next and seeking work, and the playback screen gets Shuffle (off, on, Magic), Repeat and Like buttons, kept in sync with the phone. Downloaded playlists and tracks show the downloaded badge. Buttons pressed in the car do not vibrate the phone. Not there yet: albums, artists, downloads and Home in the car, voice search, and starting Musonic from the car while it is fully closed. Musonic is not on the Play Store, so Android Auto hides it until **Unknown sources** is turned on in Android Auto's developer settings.
- **Swipe the full player's cover** — left for the next track, right for the previous one, like the mini player. Dragging the player down to close it still works.

### Fixed
- **Mini player tint** — on very colourful covers, the blurred cover behind the mini player stopped in a hard vertical line next to the play button; it now fades out smoothly.

## [2.0.0] - 2026-10-16

**Musonic 2.0 — the new design.** Every screen has been rebuilt on one calm, consistent design: a floating Dock, large titles, grouped lists, softly raised covers and an orange accent kept for what matters. Playback runs on a new engine, Settings gain a Basic and an Advanced mode, and every screen works in landscape.

### Added
- **Dock and landscape Rail** — the bottom tab bar is replaced by a floating glass Dock (Home, Library, Search, mini player); in landscape it becomes a Rail on the side of the screen. The side drawer is gone: your account avatar opens a Profile sheet with accounts, offline mode and settings.
- **New playback engine** — one set of rules for every screen: what you add yourself always plays first and in the order you added it, shuffle and Shuffle Magic never mix it up, the queue and position come back when you reopen the app, "Clear all" can be undone, unplayable tracks are skipped, and offline only downloaded tracks are played. New option: Previous always goes back to the previous track.
- **Swipe to queue** — swipe any track to the right (album, playlist, artist, mix, Liked songs, My music, recommendations, search) to add it to the queue, like on Spotify.
- **Magic Mixes with discoveries** — each genre mix now blends about 3 online discoveries in 10 into your own songs, marked Online.
- **Basic and Advanced settings** — a switch at the top of Settings; the fine-grained options (crossfade, landscape layouts, storage limit) only show in Advanced. New options: date on Home, start tab, haptic feedback and the phone's language.
- **Wi-Fi only downloads** — on by default; on mobile data Musonic asks before downloading, and automatic downloads wait for Wi-Fi.
- **Streaming quality per network** — Original, 320, 192 or 128 kbit/s, set separately for Wi-Fi and mobile data. Downloads always keep the original file.
- **Storage limit** — an Advanced setting caps the space downloads may use (2, 5 or 10 GB).
- **Error states with Retry** — search, artist, Liked songs, My music and recommendations say when the server cannot be reached, with a Retry button, instead of showing an empty list.
- **Landscape everywhere** — every screen has its own landscape layout: two-column detail pages, wide grids, side-by-side player and lyrics.
- **New Home (Design v2)** — date and large title, filters (All, Playlists, Albums, Artists), a 2 × 3 quick access grid, then shelves that change every day: recently played, "For you" (large online cards), artists to discover, **Magic Mixes by genre**, your favorite artists, "More like…", "Because you liked…", rediscover, new in your library, at random. Same engine as Musonic Web. The last Home is kept on the device, so it also shows offline. Covers and cards get a light raised relief (soft shadow and fine light edge). Every card says what it is (Album, Track, Playlist). "Recently played" shows what you really played on the phone (a track played alone, else the album, playlist or mix you launched). The play button of a "For you" card plays the album at once. Magic Mixes open like playlists (shuffle, play, like, add, download).
- **Account avatar at the top left** — on the Home, the avatar moves to the top left and loses its orange glow (same neutral relief as the covers); when scrolling, the title stays on the left next to it, a little larger.
- **New full player (Design v2)** — background made of the cover itself, extremely blurred, kept square and centred behind the cover, fading into a colour of the cover that fills the rest of the screen, and darkened just enough for the text to stay readable (light covers are darkened more), a handle to drag the player down to close it, larger cover that shrinks on pause, round + and ♥ buttons next to the title, a green badge when the track is downloaded, a thin progress bar (tap or drag anywhere to seek), the real audio quality of the track (FLAC, MP3 320…), large play / skip buttons and a bottom row: Lyrics · Shuffle (off, on, Magic) · Repeat · Queue.
- **Lyrics inside the player** — the Lyrics button folds the cover into a small thumbnail and shows the lyrics in its place: the current line is white, the list follows the song (and pauses while you scroll), and a tap on a line jumps to it; the lyrics fade out at the top and bottom. In landscape, the lyrics take the place of the cover.

- **New queue (Design v2)** — the current track at the top (tap to go back to the player), three tiles for Shuffle, Repeat and Autoplay (Autoplay now turns on and off at once), an "Up next" list you can reorder at any time with the handle, and the autoplay suggestions below it. "Edit" selects tracks to play next or remove, or clears everything (with Undo); changes apply at once, "Done" just closes the selection. In landscape, the queue uses two columns: the current track and the tiles on the cover's side, the list over the full height of the other. The non-working sleep timer button is gone.

- **Mini player tinted by the cover** — behind the cover and titles of the mini player, a heavily zoomed, blurred piece of the cover fades into the glass, darkened just enough for the text to stay readable.

- **New Library (Design v2)** — large title, tabs (Playlists, Albums, Artists, Downloaded), the Liked songs and My music tiles on top, a sort line with the item count, list or grid view (remembered), items pinned on top of their tab (remembered), and the "new playlist" button in the header. The Library is kept on the device, so it fills at once on launch and still shows offline.
- **New album, playlist, artist and mix pages (Design v2)** — one shared layout: large cover over a wash of its colour, a bar that shows the title once you scroll, Play (or Pause) and Shuffle buttons, round actions, and the tracks on the shared track row. In landscape, the cover and buttons stay in a column on the left and only the tracks scroll. Albums show the genre, year and real audio quality, Add and Download; playlists keep editing (reorder, remove) with a clear Cancel · Save bar, a search field and online suggestions; artists get a full-width photo, popular tracks, albums and similar artists.
- **New Liked songs and recommendations (Design v2)** — same layout, with Download all, a card to the recommendations and a search field; the recommendations page shows up to 50 online tracks and a button for new suggestions.
- **New My music (Design v2)** — same layout for your whole library, sorted by title, artist or recently added (remembered), with a letter before each section and a sheet to jump straight to a letter. The last list is kept on the phone, so My music opens at once instead of after about two seconds.
- **New Search (Design v2)** — large title and search field, genres of your library to browse (each opens a page with all its songs), then the discovery shelves. While typing: All / My library / Online, a top result, artists and albums as shelves and the songs on the shared track row (like, add to a playlist, download, long press for the menu). Recent searches are fully translated.
- **New Settings (Design v2)** — large title and grouped lists like the rest of the app: each setting explains itself under its name, and the visual choices (progress bar, landscape navigation bar, landscape player) show a small preview. The version shown under "Check for updates" is now the real one.
- **New server connection screen (Design v2)** — the Musonic logo, saved accounts as a list, larger fields that move to the next one with the keyboard, and a short note explaining the risk of a plain HTTP address.
- **Loading placeholders** — album, playlist, artist and mix pages, Liked songs, My music, the Library, the Home and the Search show grey rows and cards shaped like the content while it loads, instead of a spinner.

### Changed
- **Update prompt only for mobile releases** — the app now only looks at `mobile-v…` releases, so a Musonic Web release never triggers an update prompt on the phone.
- **Smoother playlist reordering** — the playlist edit mode now uses the same drag-and-drop list as the queue; removing a song that appears twice only removes the tapped one.
- **French texts use « vous »** everywhere, and English and French texts were reviewed.
- **Calmer now-playing marker** — the bars next to the current track no longer animate: the endless animation tripled the battery use of a list at rest.
- **One icon set for the whole app** — every icon now comes from the shared set (no more slightly different copies of the same icon from screen to screen), and the icons of the option menus are centred on their text.

- **Same haptic feedback everywhere** — liking a track and changing the shuffle or repeat mode now vibrate lightly from every screen, not only from the full player.

- **Search in the library** — the magnifier of the library opens a field that filters your playlists by name as you type (accents and case ignored).

### Fixed
- **Add to queue order** — adding A, B, C then D to the queue now plays them as A, B, C, D (they used to play in reverse order).
- **Play / Pause button of a page** — the main button of an album, playlist, mix or Liked songs now pauses when that list is playing, and only that one.
- **No crash when changing the system font size** — changing Android's text size while a track was paused could close the app.
- **Home after being offline** — the Home reloads by itself when the app is back online.
- **Accessibility** — buttons in menus and dialogs are announced as buttons, and sheet backgrounds read "Close" with TalkBack.
- **Clear connection errors** — a failed connection now says what to fix (wrong username or password, no Subsonic server at this address, server unreachable or too slow, server error) instead of a raw "HTTP 404" or an English server message.
- **Artists credited together** — a track by several artists ("Lil Nas X • Billy Ray Cyrus") no longer creates one unknown artist in the Library and the Home favourite artists: each artist is listed on their own. Names joined with "&" stay whole ("Bigflo & Oli").
- **Wrong artist photo and tracks** — when several Deezer artists share a name, Musonic now picks the best-known one (it used to take the first result, e.g. an unknown namesake instead of the rapper Vald).
- **No quality badge on online tracks** — tracks streamed from the online catalogue no longer show a meaningless quality badge.
- **Liked songs and My music offline** — offline, "Liked songs" lists the downloaded liked tracks and "My music" the downloaded tracks, instead of an empty list. The liked count in the library stays right after starting offline.
- **Playlist covers offline** — the cover of a playlist holding downloaded tracks is kept on the device and shows offline, in the library and on the playlist.
- **Cover art offline** — covers are now saved with downloaded tracks and shown everywhere offline: lists, mini player, full player, notification and lock screen. Covers of tracks downloaded earlier are fetched automatically the next time the server is reachable.

## [1.0.6] - 2026-10-11

### Added
- **Adaptive app icon** — the launcher icon now follows the shape of your launcher (no more white circle on Pixel) and supports Android 13+ themed icons.
- **Launch screen** — Android 12+ now shows the Musonic logo on a dark background at startup instead of the default system icon.

### Changed
- **Full player loads on demand** — the full-screen player is only built when you open it, and lyrics are fetched when it opens (recently opened lyrics are cached).
- **No more audio prefetch of neighbouring tracks** — this prefetch did not speed up playback and forced the server to download the previous and next Deezer tracks.
- **Fewer re-renders** — screens now only react to the settings they actually use.

### Fixed
- **Battery drain with long titles** — a long track title scrolled forever in the mini player, keeping the screen redrawing and roughly doubling CPU use even while paused. It now scrolls once per track.
- **Stuck in offline mode** — a single slow request no longer switches the app offline (three consecutive failures are needed), dead network connections are now detected and dropped, and the app comes back online on its own as soon as the server answers again.
- **Wrong queue after a search** — in Liked Songs, My Music and Recommended tracks, tapping a song after filtering the list now plays the filtered list instead of the full one.
- **Stale titles in confirmations** — liking a track or creating a playlist from the player or a song menu could show or send the title of a previous track.
- **Playlist owner after switching accounts** — the playlist screen now reloads when the active account changes.
- **Rotation** — sheets, the queue, the side menu and the Library grid now follow the screen size after rotating instead of keeping the size measured at launch.
- **Landscape layout** — Library, playlists, Liked Songs, My Music and Recommended tracks no longer draw underneath the side navigation bar; song, album and playlist menus no longer overflow the screen.
- **Queue swipe-to-close** — swiping the queue sheet down from the full player now closes it.

## [1.0.5] - 2026-10-10

### Fixed
- **Lyrics never showing** — LRCLIB (behind Cloudflare) started rejecting requests sent with the default Android HTTP client signature (HTTP 520), so every track fell back to "No lyrics available". Musonic now identifies itself with its own User-Agent.
- **Unsynced lyrics when a synced version exists** — when LRCLIB's best match only has plain text, Musonic now searches other releases of the same track and uses the synced lyrics whose duration matches (±3 s).

## [1.0.4] - 2026-10-10

### Added
- **Landscape navigation** — in landscape, the bottom tab bar becomes a side navigation bar and the mini-player switches to a compact layout.
- **Fullscreen mode** — new toggle in Settings > Display that hides the system status bar (clock, network, battery, notifications) in both orientations; headers move up accordingly.
- **Landscape full player** — new split layout: the cover fills its own column, header/progress/controls/lyrics sit in the other one. Cover side can be swapped in Settings.
- **AlbumDetail compact title** — album title and artist fade into the fixed top bar once the header scrolls away (portrait and landscape).
- **Rotation lock icon** — rotation setting now shows a lock badge when the orientation is locked.
- **Debug build variant** — debug builds use the `com.musonic.debug` package ("Musonic Dev") and install next to the released app; `keystore.properties` is now optional for local builds. Build guide added to `CONTRIBUTING.md`.

### Changed
- **Settings layout** — settings reorganized into captioned card sections.
- **Back buttons** — every screen now uses the same bare chevron.
- **Offline mode** — "beta" label removed.

### Fixed
- **Crossfade volume blip** — the fade-out now starts earlier, so tracks no longer play a brief burst at full volume before the fade-in.
- **Liked Songs header** — back/search row stays fixed instead of scrolling away with the list.
- **Full player cover size after rotation** — cover size is now computed from the current window size instead of a stale value.
- **Waveform preview** — baseline alignment fixed in the Settings preview.

## [1.0.3] - 2026-07-19

### Added
- **My Music** — new pinned Library entry (right after Liked Songs) to browse and play the entire native Navidrome library. Full library fetched once via paginated `search3.view`, filterable by a client-side search bar; Shuffle/Play respect the current search filter.
- **Liked Songs recommendations** — "Recommended tracks" button opens a new screen with up to 50 tracks based on your liked songs (Deezer top tracks of your most-liked artists + Navidrome `getSimilarSongs`), each with like/add-to-playlist/download actions.
- **Liked Songs action icons** — like, add-to-playlist, and download icons added to every row (previously only a 3-dot menu).
- **Liked Songs search** — Spotify-style top search bar (non-sticky), filters the list and syncs with Play.

### Changed
- **Liked Songs header redesign** — cover/heart hero removed from the detail screen (kept on the Library tile); replaced with a plain text title, gradient scoped to just behind the search bar/title, "Recommended tracks" moved into the main action row.

### Fixed
- **Missing Subsonic scrobble** — Musonic now sends `scrobble.view` (now playing + submission) on playback; Navidrome "Recently Played" and the Home recents section finally reflect app usage, not just the web player.
- **Album star silently failing on multi-track `ext-` albums** — `AlbumDetail`'s "+" now imports every unindexed track and resolves the real Navidrome album id before starring, instead of starring the fake `ext-` id and showing a false "added" toast.
- **Audio going silent mid-drive with crossfade enabled** — crossfade's JS-timer-based volume fade could get throttled by Android once the app is backgrounded (e.g. navigation app in foreground), leaving volume stuck at 0 indefinitely while playback kept advancing silently. Crossfade now only runs while the app is foregrounded; a safety net forces full volume if backgrounding happens mid-fade.
- **Per-account cache leakage** — `playlistCacheStore` and `searchHistoryStore` are now cleared and refetched when the active server/account changes, so a second Navidrome account on the same device no longer sees the previous account's playlist-membership hints or search history.
- **"Recommended tracks" navigation crash from Home** — `LikedRecommendations` route was only registered in the Library stack; reaching Liked Songs from the Home tab and tapping the button threw a navigation error.

## [1.0.2] - 2026-05-22

### Added
- **Create playlist from Library** — new `+` button in the Library header opens a modal to create an empty playlist directly from the app.
- **Auto-download** — optional setting (disabled by default) that automatically downloads each played track to the device for offline playback. Enabling shows a confirmation warning about storage and server bandwidth usage.
- **Add ext- tracks to playlist** — Deezer tracks can now be added to playlists via the add-to-playlist sheet; OctoFiesta import is triggered automatically and Navidrome is polled until the native ID is available.
- **iOS app icon** — all required sizes now bundled (20×20 → 1024×1024) for iPhone and iPad; `Contents.json` updated with explicit filenames for every slot.

### Fixed
- **deezerFetch timeout** — all Deezer API calls now use an 8 s `AbortController` timeout, preventing Magic Shuffle and Autoplay from hanging silently on slow CDN responses.
- **Update checker version** — `LOCAL_VERSION` is now read from `package.json` at runtime instead of being hardcoded; the "check for updates" button now compares the correct installed version.
- **Offline shuffle from PlaylistDetail** — pressing Play in PlaylistDetail while Shuffle is active now applies Fisher-Yates ordering before loading the queue; previously the tracks played in order despite the shuffle indicator being lit.
- **Magic Shuffle blocked in offline mode** — cycling the shuffle button in PlaylistDetail while offline no longer reaches the `magic` state; it jumps directly from `on` back to `off`.
- **Offline shuffle in toggleShuffle** — `toggleShuffle` in the player store now resolves local file paths from `downloadStore` before building the RNTP track list, so downloaded tracks are played from the local file when shuffling offline.
- **Pending like spinner** — the heart icon in MiniPlayer and AlbumDetail now shows an `ActivityIndicator` and is disabled while a like operation is in flight, preventing double-taps.
- **toggleLike title/artist forwarding** — `toggleLike` now receives the track title and artist from MiniPlayer, SongOptionsSheet, and AlbumDetail so the ext- import poll can match the correct song.
- **Permanent error list** — `media file not found` and `local track not available` removed from `PERMANENT_ERROR_PATTERNS`; Navidrome returns these transiently before scan completes and `LikeRetryManager` handles retries correctly.
- **Search discover stale data** — switching to offline mode now resets the discover reco state to empty instead of leaving stale online data visible.
- **HTTP URL warning in ServerSetup** — an orange non-blocking warning appears under the URL field when the entered address starts with `http://`.
- **Playlist owner removed** — the hardcoded "Doodz" author line has been removed from PlaylistDetail; only track count and total duration are shown.

## [1.0.1] - 2026-05-20

### Fixed
- **Like/playlist on ext- tracks** — liking or adding a Deezer track to a playlist no longer fails with "not available locally". OctoFiesta import (`stream.view`) is triggered first, then Navidrome is polled up to 75 s for the native ID before starring or adding.
- **Re-like fast path** — navidromeId is now cached in `localImportedIds` after the first successful import; subsequent unlike/re-like operations skip the full import cycle and respond immediately. Stale cache entries are evicted on star failure and fall through to a full import.
- **FSP toast visibility** — "Added to Liked" toast now appears inside the Full-Screen Player modal via a reactive `useEffect` on the `pendingLikeToast` Zustand selector, replacing an unreliable `setTimeout` approach.
- **Toast elevation** — local `Toast` component was missing `elevation: 99` on Android, causing it to render behind elevated FSP elements. Now matches `GlobalToast`.
- **PlaylistDetail like** — `handleToggleLike` in `SongRow` now reads `pendingLikeToast` after `toggleLike` resolves and shows the correct feedback message for ext- tracks.
- **Playlist instant refresh** — after adding a recommendation track the song list is updated immediately without requiring a manual refresh.
- **Recommendation pool** — reco pool expanded to 30 tracks (fetching 15 per artist); always shows 10 tracks, replacing added entries with the next track from the pool automatically. Added tracks are excluded from the pool via title+artist deduplication.
- **PlusCircleIcon design** — icon resized from 24×24 to 26×26 with strokeWidth matching MiniPlayer/FSP inline SVG style for visual consistency.

---

## [1.0.0] - 2026-05-12

### Added
- **Offline mode (Beta)** — manual toggle or auto-detected via connectivity ping; settings store, offline banner, Library and PlaylistDetail adapt to offline state
- **Playlist caching** — `playlistCacheStore` persists playlist metadata and songs for offline access; download progress tracked per track
- **Track downloads** — per-track and per-playlist download to device local storage (Navidrome-indexed tracks only); MMKV-backed persistence survives app restarts
- **Download management** — delete individual downloads or full playlist batches via native confirmation dialogs across FSP, PlaylistDetail, AlbumDetail, and Library screens
- **Storage indicator** in drawer — shows total downloaded music size (Musonic usage only, in Ko/Mo/Go)
- **Autoplay** — automatic queue extension with Deezer + Navidrome similar tracks when queue ends; lock mechanism prevents parallel fetches
- **Shuffle Magic** — genre-aware third shuffle state; inserts Deezer recommendations interleaved with Navidrome tracks; isMagic flag preserved across RNTP queue operations
- **Deezer Recommendations** — Home (album cards), Search Discover (6 sections), PlaylistDetail footer, and ArtistDetail "Dans le même style" section
- **Lucide icon redesign** — all tab icons and action icons replaced with Lucide-sourced SVG variants; mask-based `TrackMagicIcon` and `CheckCircleGreenIcon` added

### Changed
- **Performance** — React.memo on QueueRow, FlashList for long lists, lazy RNTP track insertion (deferred to play time), Set-based selectedIds for edit mode
- **Reanimated migration** — SongOptionsSheet, AlbumOptionsSheet, PlaylistOptionsSheet, AddToPlaylistSheet ported to Reanimated; GestureDetector replaces PanResponder in QueueSheet, DrawerContainer, MiniPlayer, AddToPlaylistSheet handle
- **HTTP client** — `axios` removed; all API calls use native `fetch` with `AbortController` and `URLSearchParams`
- **Deezer in-memory cache** — Promise-based `artistCache` and `albumCache` prevent redundant Deezer lookups within a session
- **Audio Focus** — `RemoteDuck` handler captures playing state before ducking; only resumes if was actually playing (fixes auto-resume after alarm / Instagram / voice assistant)
- **SVG consolidation** — 22 icon components in `src/components/icons/`; inline SVG functions removed from 8 source files

### Removed
- **Dead dependencies** — `react-native-video`, `flash-list`, worklets conflict packages, `@react-native-community/new-app-screen`
- **FSP cover carousel** — swipe gesture and 3-slot carousel removed (Android `<Modal>` + RNGH incompatibility); single `CoverArt` retained with adjacent-track prefetch
- **`axios`** — replaced by native `fetch`

### Known Limitations
- **iOS audio background**: audio cuts when app is backgrounded — `UIBackgroundModes: audio` missing from `Info.plist`
- **iOS Dynamic Island**: `GlobalHeader` uses no safe-area insets; header partially hidden on notched devices
- **FSP swipe**: unavailable on Android due to RNGH + `<Modal>` incompatibility; may be revisited post-v1.0.0
- iOS build is unsigned — install via AltStore or Sideloadly; no App Store distribution planned

---

## [0.9.5] - 2026-05-08

### Added
- **Deezer recommendations in Search** — Discover tab with 6 sections: albums from liked songs, tracks from liked songs, albums from recent listens, 3 "same style" sub-sections each with artist sub-heading, horizontal album row, and track list
- **Deezer recommendations in PlaylistDetail** — footer section fetches top tracks from top 3 playlist artists; single tap plays via OctoFiesta, `+` adds to playlist
- **Deezer recommendations in Home** — Recommendations section now shows Deezer album cards from recent listened artists
- **Deezer recommendations in ArtistDetail** — "Dans le même style" section below Popular Releases; 6 related artists → enrich → deduped album cards
- **Shuffle Magic** — 3-state shuffle cycle (off → on → magic); Magic mode inserts genre-aware Deezer + Navidrome tracks into the queue
- **Autoplay** — automatic similar-track queue extension triggered by PlaybackService on last track

### Fixed
- **Audio Focus** — music no longer auto-resumes after interruptions (Instagram, alarm, Google voice) when it was paused before the interruption

### Changed
- **ArtistDetail top songs** — CoverArt added per song row; index column left-aligned

---

## [0.9.4] - 2026-05-06

### Added
- **Deezer public API** — artist images now fetched via `api.deezer.com/search/artist` (no API key required)
- **CI/CD GitHub Actions** — `android-release.yml` builds a signed release APK on tag push; `ios-release.yml` builds an unsigned IPA for sideloading (AltStore / Sideloadly)
- **Release keystore** — `musonic-release.keystore` (PKCS12, RSA 2048, 10 000 days); keystore path + credentials wired into `android/keystore.properties` and `build.gradle` signing config
- **Screenshots** — 13 S21 Ultra screenshots added to `docs/assets/img/screenshots/` and embedded in README

### Changed
- **Version bump** — `package.json` and `android/app/build.gradle` updated to `1.0.0` (versionCode 11)
- **README** — Last.fm section removed; Deezer integration documented; CI/CD section added; JDK requirement updated to 21; screenshots section added
- **CI workflow** — `android-release.yml` fixed: JDK 17 → 21, keystore filename aligned, `keystore.properties` now written from secrets at build time so Gradle signing config resolves correctly

### Removed
- **Last.fm integration** — `src/api/lastfm.ts` deleted; `LASTFM_API_KEY` removed from `apiKeys.example.ts`; all imports replaced by `src/api/deezer.ts`

---

## [0.9.1] - 2026-05-01

### Fixed
- Playlist bug fixes and artist navigation improvements
- Global documentation pass

---

## [0.9.0] - 2026-04-30

### Added
- Full-text search across songs, artists, and albums
- Offline resilience improvements
- i18n EN/FR support
- CI/CD skeleton

---

## [0.8.0] - 2026-04-27

### Added

#### Player
- Full-screen music player with animated cover art, waveform/classic progress bar toggle
- Mini player with swipe-to-dismiss gesture
- Queue sheet with drag & drop track reordering
- Crossfade support and configurable audio transitions
- Repeat (off / all / one) and shuffle modes
- Like/unlike tracks directly from the player with offline retry queue

#### Playlists
- Create, rename, and delete playlists
- Full playlist editor with drag & drop reordering
- Contextual song options sheet (add to queue, go to album/artist, remove from playlist)
- Add to playlist sheet with inline playlist creation
- Playlist recommendations based on current tracks

#### Library & Browse
- Library screen with albums, playlists, and Liked Songs sections
- Sort options: recently played, recently added, alphabetical, custom
- Liked Songs screen with full song list and playback
- Artist detail screen with cover art, top songs, and discography
- Album detail screen with dominant-color gradient, track listing, and star/unstar

#### Home
- Home screen with filter pills: All, Recent, Frequent, Recommendations, Discover
- Recently played and frequently played sections

#### Search
- Full-text search across songs, artists, and albums
- Dedicated search result screen with grouped sections

#### Navigation & UI
- Bottom tab navigator (Home, Search, Library)
- Animated slide-in drawer for account/settings access
- Settings screen with player style, crossfade duration, mono audio, and rotation lock options
- Offline connectivity banner

#### Infrastructure
- i18n engine: all user-facing strings centralised in `src/i18n/fr.ts`
- MMKV-based persistence for credentials and preferences
- React Native 0.85 with New Architecture (Bridgeless) enabled
