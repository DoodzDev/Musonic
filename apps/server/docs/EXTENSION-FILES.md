# Extensions as files — `.musonic` (WebAssembly)

A **`.musonic` file** is an extension the server runs itself: you drop it on the console's
**Extensions** page, and that is all. No container, no port, no token to copy, nothing to type
in a terminal. It works the same on every processor (x86 and ARM): one file for everyone.

Inside, it is a [WebAssembly component](https://component-model.bytecodealliance.org/) (WASI
0.2) that the server runs in a **sandbox**: no access to files, to the environment or to the
server's data, and network only to the domains its manifest declares.

| File | What it is |
|---|---|
| This page | The format, the interface, the rules, how to build and check one |
| [`../wit/extension.wit`](../wit/extension.wit) | The interface `musonic:extension@1.0.0` (WIT) |
| [`../examples/wasm-extension`](../examples/wasm-extension) | A complete extension in Rust (public domain): audio, Settings page, playlists |
| [`EXTENSIONS.md`](EXTENSIONS.md) | The other kind: a program running next to the server, over HTTP |
| `src/providers/wasm.rs` | The server side |

> **Install only extensions you trust.** An extension is written by its author, not by
> Musonic. Musonic is not responsible for third-party extensions, how they work or how they
> are used. The console shows what an extension may reach before you install it.

## What an extension can do

An extension declares **capabilities** in its manifest and exports the matching interfaces:

| Capability | Interface | What it gives |
|---|---|---|
| `audio.resolve` | `audio` | Audio for songs the library has no file for |
| `settings` | `settings` | A **Settings page** (an account, a key, a choice…), drawn by the console |
| `playlists.import` | `playlists` | Playlist import from the addresses it reads |

An extension may have any of them: an audio source with an account (`audio.resolve` +
`settings`), a playlist reader (`playlists.import`), or all three.

## The file

A `.musonic` file is a zip archive with:

| Entry | |
|---|---|
| `manifest.json` | Required. What the extension is (below) |
| `extension.wasm` | Required. The component, at most 24 MiB |
| `icon.svg`, `icon.png`, `LICENSE`, `README.md` | Optional |

Nothing else is accepted; the whole file is at most 32 MiB. `musonic-server extension pack`
makes one (below).

## The manifest

The same manifest as for an extension over HTTP ([EXTENSIONS.md](EXTENSIONS.md#the-manifest)),
with three more parts (and `translations`, below):

```json
{
  "manifestVersion": 1,
  "id": "dev.example.my-source",
  "name": "My source",
  "version": "1.0.0",
  "description": "Full songs from my source, with my account.",
  "author": "Me",
  "license": "MIT",
  "protocol": { "min": 1, "max": 1 },
  "capabilities": ["audio.resolve", "settings"],
  "audio": { "namespace": "mysource", "imports": true },
  "permissions": { "network": ["api.example.org", "*.cdn.example.org"] },
  "settings": [
    {
      "key": "api-key",
      "label": { "en": "API key", "fr": "Clé d'API" },
      "help": { "en": "In your account page, under Developer.", "fr": "Dans votre compte, rubrique Développeur." },
      "type": "secret",
      "required": true
    }
  ]
}
```

### `translations`

Its name, description and license in other languages; the fields of the manifest are the
default (write them in English):

```json
"translations": {
  "fr": { "name": "Ma source", "description": "Les titres complets de ma source.", "license": "MIT" }
}
```

Keys are lowercase language codes (`fr`, `de`…), at most 20. The console shows the ones of its
language. The labels of the Settings fields are translated in place (`{"en": …, "fr": …}`).

### `permissions.network`

The domains the extension may call, **over HTTPS only**: `api.example.org` (that name exactly)
or `*.example.org` (every subdomain, not `example.org` itself). At most 20. Any other request
is refused by the server before it leaves, and written in the server's logs. IP addresses and
`localhost` are refused in the manifest. No `network`: no network at all.

### `settings`

The fields of its Settings page, at most 20, in order. The console draws the page itself (the
same sober page for every extension, no code of the extension in the console).

| Field | |
|---|---|
| `key` | Letters, digits, `_`, `-`: what the extension receives |
| `label`, `help` | A text, or one per language: `{"en": …, "fr": …}` |
| `type` | `text`, `secret`, `number`, `boolean` (`true`/`false`), `select`, `url` |
| `required` | The extension shows « Settings to fill in » until it is set |
| `default` | Not for a `secret` |
| `options` | The choices of a `select`: `[{"value": "320", "label": "MP3 320 kbit/s"}]` |

Values are kept **encrypted** on the server. A `secret` is never sent back to the console once
saved (« ••••• set — type to replace »). When the administrator saves, the server checks each
value against its field, then gives them to the extension with `check` set: the extension makes
sure they work (an account: that its service accepts it) and answers an error per field, shown
under it. **Refused values are not kept**: the previous ones stay active.

### `playlists`

```json
"playlists": { "urlPatterns": ["https://music.example.org/playlist/*"] }
```

The addresses it reads, `https://<domain>/…`, `*` standing for any characters (never in the
domain). In **Playlist import**, an address one of them matches goes to the extension (the
extensions are asked before the server's own sources, in their order). The extension answers
the songs as its service shows them; **the server matches them with its catalogue itself**.

## The interface

[`wit/extension.wit`](../wit/extension.wit), `musonic:extension@1.0.0`, mirrors the HTTP
protocol:

- `audio.resolve(track, wanted, formats)` → `none` (not here: the next provider is asked) or a
  session `{handle, size, format, quality}`;
- `audio.read(handle, start, end)` → exactly `end - start + 1` playable bytes;
- `settings.configure(values, check, language)` → `ok`, or the values refused;
- `settings.status(language)` → `ok(none)`, `ok(some(note))` (works, with a reservation), or an
  error (`credentials-expired` turns the console's alert on);

`language` is the language of the person looking at the console, as a lowercase code (`fr`,
`en`…, empty when unknown): write your messages in it when you can, in English otherwise.
- `playlists.read-playlist(url)` → `{name, tracks, truncated}`.

Ready-made worlds: `audio-provider` (audio), `configurable-audio-provider` (audio + settings),
`playlist-reader` (playlists), `configurable-playlist-reader` (playlists + settings), `full`.

### How the server runs it

- **Compiled once.** At installation the server compiles the component to machine code for its
  processor and keeps it (`<data>/extensions/compiled/`). Later starts load it in about a
  millisecond.
- **A few instances ready.** Calls run on a small pool of instances (up to 8 kept, more while
  many calls run at once; those unused 5 minutes are let go, but the last). **The handle must be
  enough on its own**: any instance may read it. Each instance gets the Settings values before
  anything else.
- **Limits per instance**: 64 MiB of memory, 20 s per call (network included). An instance that
  traps or overruns is dropped and replaced; the error goes to the server's logs and the console.
- **Network**: through connections the server keeps open and shares (no new TLS handshake per
  request). A `GET` sent on a connection the other side closed meanwhile is sent again once.
- **Nothing else**: no file system, no environment variables, no sockets of its own.
- **Memory never shrinks**: an instance keeps the most memory it ever used. Read a range
  straight into a buffer of its exact size (`Vec::with_capacity(end - start + 1)`, then each
  piece of the body appended) rather than collecting the body and copying it: measured, half the
  memory. Compiled code of versions other than the current and the previous one is removed.

Keep state that costs (a sign-in, a token) in the instance, between calls: it lives as long as
the instance, and the most recently used instance is taken first. **Sign in in `status()`**: an
extension with settings has `status()` called once on each new instance, in the background,
after its first call and before it is used again, so that no song waits for a sign-in.

## Write one

The example [`examples/wasm-extension`](../examples/wasm-extension) (public domain, CC0) is a
complete extension in Rust: generated audio, a Settings page with an access key and a choice of
quality, example playlists, and a request to an undeclared domain to see the refusal. Copy it
and replace the generated bytes with your source.

```sh
rustup target add wasm32-wasip2
cd examples/wasm-extension
cargo build --release --target wasm32-wasip2
musonic-server extension pack manifest.json target/wasm32-wasip2/release/example_extension.wasm
# → dev.musonic.example.generated-1.0.0.musonic
```

Network from Rust: [`wstd`](https://crates.io/crates/wstd) (`wstd::http::Client`). Any
language that builds WASI 0.2 components works (Rust, Go, C, JavaScript with `jco`, Python with
`componentize-py`…).

## Check it

```sh
musonic-server extension check my-source-1.0.0.musonic \
  --setting api-key=@/path/to/key-file \
  --provider-id <an id you serve>        # or --title … --artist …
  [--playlist https://music.example.org/playlist/123]
```

A setting value starting with `@` is read from that file (a secret stays out of the shell
history). The command runs the file as the server would: package and manifest, compilation and
exports, settings accepted, status, the audio checks of [EXTENSIONS.md](EXTENSIONS.md#check-your-extension)
(exact lengths, aligned pieces, same bytes twice…), the playlist; then the times (compilation,
first audio, playlist).

## Install, update, go back

- **Install**: Extensions → drop the file on the page (or **Add an extension** → choose it, or
  give its `https://…/name.musonic` address). The console shows its name, author, what it does
  and **the domains it may reach**, with the warning above; **Install**. If it has settings, its
  Settings page opens.
- **Update**: drop the new version of the same `id` (or **New version**; **Download again** for
  one installed from an address). Its settings are kept.
- **Go back**: **Back to <version>** puts the version before back (the two swap: pressing it
  again returns to the newer one).
- **Remove**: its files, compiled code and settings go with it.

## Compatibility promise

`musonic:extension@1.x` **only grows**: new interfaces, new optional functions in new
interfaces, new capabilities. A file built today keeps working. A breaking change would be a
`musonic:extension@2.0.0`, and the server keeps loading `@1` **for at least 24 months** after
it.

## Performance

Measured on the 2-core ARM server (December 2026, a real audio extension with an account,
against the same extension run over HTTP next to the server, the same new songs alternately):

| | Over HTTP (container) | `.musonic` (in the server) |
|---|---|---|
| First audio (resolve + 128 KiB), median | 131 / 120 ms | 121 / 122 ms |
| First audio, 95th percentile | 238 / 234 ms | **195 / 200 ms** |
| Next 1 MiB, median | 24 / 26 ms | 16 / 25 ms |

(two passes of 40 songs). The time is the network of the source; running the extension in the
server costs nothing you can measure, and saves the container. Engine alone, without network:
+0.2 ms before the first audio and +1.3 ms per 1 MiB piece against the same code built into the
server. Memory: about 6 MiB for the engine and the compiled code, plus the instances kept
ready: 12 to 16 MiB while 5 whole songs are read at once, given back 5 minutes after.
