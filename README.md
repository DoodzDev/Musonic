<div align="center">

<img src="site/public/assets/img/logo.svg" alt="Musonic logo" width="88" />

# Musonic

**Your music, your server, beautifully played.**

A self-hosted music ecosystem: an Android app, a web player for desktop and mobile, and a Rust server for your music library, on Linux.<br />
The apps also work with Navidrome and other Subsonic-compatible servers.

[Website](https://musonic.doodz.dev/) · [Open in your browser](https://musonic.doodz.dev/app/) · [Install on Android](https://musonic.doodz.dev/docs/apps/android/) · [Install the server](https://musonic.doodz.dev/docs/install/quick/)

[![Android](https://img.shields.io/github/v/release/DoodzDev/Musonic?filter=mobile-v*&label=android&color=555)](https://github.com/DoodzDev/Musonic/releases?q=mobile-v&expanded=true)
[![Web](https://img.shields.io/github/v/release/DoodzDev/Musonic?filter=web-v*&label=web&color=555)](https://github.com/DoodzDev/Musonic/releases?q=web-v&expanded=true)
[![Server](https://img.shields.io/github/v/release/DoodzDev/Musonic?filter=server-v*&label=server&color=555)](https://github.com/DoodzDev/Musonic/releases?q=server-v&expanded=true)

<img src="site/public/assets/img/readme-showcase.webp" alt="Musonic Web on a computer and Musonic for Android, side by side" width="100%" />

</div>

## What's included

- **Android.** A music player with lyrics synced word by word, Magic Mixes, radios, offline downloads, podcasts and Android Auto (beta). Updates are delivered in the app, without the Play Store.
- **Web.** The same player in your browser, on a computer or a phone; on iPhone, add it to the Home Screen. Nothing to install.
- **Server.** A small Rust server for your library: online catalogue, Spotify, Deezer and YouTube Music playlist imports, real-time sync between your devices, scrobbling, daily backups, and an administration console.

## Get started

| You are… | Do this |
|---|---|
| **Given an account** by someone who runs a server | Install the app: [Android](https://musonic.doodz.dev/docs/apps/android/) · [iPhone](https://musonic.doodz.dev/docs/apps/iphone/) · [computer](https://musonic.doodz.dev/docs/apps/web/), then sign in with the address, name and password you were given. |
| **Hosting your own music** | [Install Musonic Server](https://musonic.doodz.dev/docs/install/quick/) in one command, on a Linux machine (or [with Docker](https://musonic.doodz.dev/docs/install/docker/)), then install the apps. |
| **Already on Navidrome** | Keep it and use the apps with it, or [move to Musonic Server](https://musonic.doodz.dev/docs/migration/navidrome/) with your playlists, likes and plays. |

## Works with your server

| | Musonic Server | Navidrome and other Subsonic servers |
|---|---|---|
| Library, playlists, likes, lyrics, recommendations | Yes | Yes |
| Offline downloads, Android Auto | Yes | Yes |
| Online catalogue, imports, playlist imports | Yes | No |
| Musonic Connect, podcasts, "For you" suggestions | Yes | No |

Details: [compatibility](https://musonic.doodz.dev/docs/start/compatibility/).

## Privacy

No Musonic account, no hosted service of ours, no analytics, no ads. Your music never leaves your server. Besides your server, the apps contact a few public services, with song and artist names only: lyrics (lrc.red, LRCLIB), artist photos and similar artists (Deezer's public API, Android app) and update checks (GitHub). See [what leaves your device](https://musonic.doodz.dev/docs/reference/privacy/).

## Documentation

Everything is on [musonic.doodz.dev/docs](https://musonic.doodz.dev/docs/), in English and French: [installation](https://musonic.doodz.dev/docs/install/quick/), [the apps](https://musonic.doodz.dev/docs/apps/listening/), [administration](https://musonic.doodz.dev/docs/admin/console/), [backups](https://musonic.doodz.dev/docs/admin/backups/), [API](https://musonic.doodz.dev/docs/reference/api/) and [extensions](https://musonic.doodz.dev/docs/reference/extensions/).

## Repository

```
apps/
├── mobile/      Android app (React Native)
├── web/         Web player (Vite + React)
├── server/      Musonic Server (Rust)
└── admin/       Administration console, served by the server
packages/
├── core/        Shared TypeScript: Subsonic client, playback, home feed
└── icons/       One icon set for every app
site/            The website and documentation (Astro + Starlight)
```

Each app has its own changelog ([Android](apps/mobile/CHANGELOG.md), [web](apps/web/CHANGELOG.md), [server](apps/server/CHANGELOG.md)) and is released on its own tag: `mobile-v…`, `web-v…`, `server-v…`.

## Development

[![Mobile CI](https://github.com/DoodzDev/Musonic/actions/workflows/ci.yml/badge.svg)](https://github.com/DoodzDev/Musonic/actions/workflows/ci.yml)
[![Android CI](https://github.com/DoodzDev/Musonic/actions/workflows/android-ci.yml/badge.svg)](https://github.com/DoodzDev/Musonic/actions/workflows/android-ci.yml)
[![Web CI](https://github.com/DoodzDev/Musonic/actions/workflows/ci-web.yml/badge.svg)](https://github.com/DoodzDev/Musonic/actions/workflows/ci-web.yml)
[![Server CI](https://github.com/DoodzDev/Musonic/actions/workflows/server-ci.yml/badge.svg)](https://github.com/DoodzDev/Musonic/actions/workflows/server-ci.yml)

| Part | Requirements | Checks |
|---|---|---|
| Android (`apps/mobile`) | Node 22.13+, JDK 17 and 21, Android SDK 36 | `npx tsc --noEmit`, `npx eslint . --max-warnings 0`, `npm test` |
| Web, console, core (root) | Node 24 (`.nvmrc`) | `npm run test:core`, `npm run lint`, `npm run build` in each app |
| Server (`apps/server`) | Rust stable | `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` |

How to run each part: [server](apps/server/README.md), [web](apps/web/README.md), [console](apps/admin/README.md). Bug reports and ideas are welcome in the [issues](https://github.com/DoodzDev/Musonic/issues/new/choose); for code, read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

- Android app, web player, console and shared packages: [CC BY-NC 4.0](LICENSE).
- Musonic Server: [PolyForm Noncommercial 1.0.0](apps/server/LICENSE).
