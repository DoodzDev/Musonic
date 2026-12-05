# Audio extensions — protocol v1

An **extension** is a small program of your own, in any language, that runs next to Musonic
Server (on the same machine or the same Docker network) and gives it audio for songs it has no
file for. Musonic Server talks to it over HTTP. You never touch or rebuild the server, and an
extension written today keeps working with later versions of the server.

| File | What it is |
|---|---|
| This page | The protocol, explained, with the rules an extension must follow |
| [`extensions/audio-v1.yaml`](extensions/audio-v1.yaml) | The same protocol as an OpenAPI 3.1 description, for code generators and validators |
| [`extensions/examples/folder_extension.py`](extensions/examples/folder_extension.py) | A complete extension in Python, standard library only |
| [`../examples/folder_extension.rs`](../examples/folder_extension.rs) | The same in Rust, on the reference implementation |
| `src/providers/extension.rs` | The server side, the reference implementation and the checks |

**Status.** Protocol v1 is frozen: what this page describes will keep working. An
administrator adds an extension from the console (**Extensions** → **Add an extension**, with
its address): the server reads its manifest and shows a token once, to give to the extension.
The server asks extensions in the order of the console, after its own providers and before the
Subsonic relay and the previews; every change applies without a restart.

## How it works

```
App ──► Musonic Server ──(1) POST /api/v1/audio/resolve──► Extension
                       ◄── 200 {sessionId, size, format, quality}  (or 204: not here)
                       ──(2) GET /api/v1/audio/sessions/{id}, Range: bytes=…──►
                       ◄── 206 + the bytes
```

1. A listener plays a song the library has no file for. Musonic Server asks its providers in
   order; your extension is one of them. It sends the song's description (title, artists,
   album, ISRC, duration, and your own id for it when it has one).
2. Your extension answers `204` if it does not have the song (the server asks the next
   provider), or `200` with a **session**: the exact size, the format and the quality of a file.
3. The server reads the file by byte ranges from that session, in pieces of up to 1 MiB, and
   keeps them in its own cache, shared by every listener. It may also import the file into the
   library (when your manifest allows it).

Everything else (one id per song, the cache, the import, tags, covers, the apps) is the
server's job. Your extension only answers "do I have it, and here are its bytes".

## The routes

| Route | Token | What it does |
|---|---|---|
| `GET /.well-known/musonic-extension.json` | no | The manifest: what the extension is |
| `GET /api/v1/health` | yes | `{"status": "ok"}`; answer within 1 s |
| `POST /api/v1/audio/resolve` | yes | `200` + a session, or `204`; answer within 2 s |
| `GET /api/v1/audio/sessions/{id}` | yes | A byte range of the file (`206`) |
| `HEAD /api/v1/audio/sessions/{id}` | yes | The size (`Content-Length`) |
| `DELETE /api/v1/audio/sessions/{id}` | yes | The server no longer needs it (`204`) |

### Authentication

Every request but the manifest carries `Authorization: Bearer <token>`. The token is a secret
shared by the server and the extension. Refuse any other value with `401` and compare it in
constant time (`hmac.compare_digest` in Python). **Read the whole request body, even to refuse
it**: the server keeps connections open, and an unread body would be taken for the next request
(the checks test it).

### The manifest

```json
{
  "manifestVersion": 1,
  "id": "dev.example.my-extension",
  "name": "My extension",
  "version": "1.0.0",
  "description": "What it does, in one sentence.",
  "author": "You",
  "homepage": "https://github.com/you/my-extension",
  "license": "MIT",
  "protocol": { "min": 1, "max": 1 },
  "capabilities": ["audio.resolve"],
  "audio": { "namespace": "mycatalogue", "imports": true }
}
```

| Field | Required | Rule |
|---|---|---|
| `manifestVersion` | yes | `1` |
| `id` | yes | Stable and unique, reverse domain form: lowercase letters, digits, dashes, at least one dot. Never change it. |
| `name` | yes | 1 to 80 characters, shown in the console |
| `version` | yes | Your extension's own version |
| `protocol` | yes | The protocol versions you speak; must include `1` |
| `capabilities` | yes | Must contain `audio.resolve` |
| `audio.namespace` | no | The catalogue whose ids you understand in `providerTrackId` |
| `audio.imports` | no | `false` if your files must never be imported into the library (default `true`) |
| `description`, `author`, `homepage`, `license` | no | Shown in the console |

### Resolve

```http
POST /api/v1/audio/resolve
Authorization: Bearer <token>
Content-Type: application/json

{
  "requestId": "4f1c…",
  "track": {
    "providerTrackId": "12345",
    "title": "Hoppípolla",
    "artists": ["Sigur Rós"],
    "album": "Takk…",
    "isrc": "GBAAA0500123",
    "durationSeconds": 268
  },
  "wanted": { "quality": "flac", "formats": ["mp3", "flac"] }
}
```

- Match on `providerTrackId` when it is there (it is your own id), then on `isrc`, then on
  title, artists and duration.
- `wanted.quality` is the best quality wanted: `mp3_128` < `mp3_320` < `flac`. Answer that one
  or a lower one, never a higher one, in one of `wanted.formats`.

Answers:

| Status | When | Body |
|---|---|---|
| `200` | You have it | `{"sessionId": "…", "size": 7190567, "format": "flac", "quality": "flac"}` |
| `204` | You do not have it: not an error | none |
| `400` | The request could not be read | error |
| `401` | Wrong token | error |
| `429` | Too many requests (`rate_limited`); may carry `Retry-After` | error |
| `503` | Your own account or key no longer works (`credentials_expired`): the server shows an alert to its administrator. Or you are down (`unavailable`). | error |

`sessionId`: 1 to 128 letters, digits, `-` or `_`. `size`: the exact size in bytes, at most
2 GiB.

### Read a session

```http
GET /api/v1/audio/sessions/4f1c…
Authorization: Bearer <token>
Range: bytes=0-131071
```

→ `206 Partial Content`, `Content-Range: bytes 0-131071/7190567`, exactly those bytes.

- The server always sends `Range: bytes=<start>-<end>`, both inclusive. Starts are multiples of
  128 KiB (131072). For a song never played it asks for the first 128 KiB alone (the first
  audio waits for nothing more), then the rest of the first MiB, then 1 MiB pieces.
- Ranges come in any order, several at a time.
- Without `Range`, answer the whole file with `200`. A range starting past the end: `416` with
  `Content-Range: bytes */<size>`. Unknown session: `404`.

### Errors

```json
{ "error": { "code": "credentials_expired", "message": "The API key was revoked." } }
```

Codes: `unauthorized`, `bad_request`, `not_found`, `credentials_expired`, `rate_limited`,
`unavailable`. The server reads an unknown code as a failure and tries its next provider.

## The rules

1. **Same bytes for the whole session.** The size never changes, and a range read twice gives
   the same bytes. Keep a session at least **10 minutes after its last request**.
2. **Exact lengths.** A range `a-b` returns exactly `b - a + 1` bytes.
3. **Playable bytes.** The file as an app would play it: MP3 or FLAC, nothing to decode on the
   server's side.
4. **Fast answers.** Health within 1 s, resolve within 2 s, a range within 15 s. Keep
   connections open (HTTP/1.1 keep-alive): the server reuses them.
5. **Nothing more than asked.** An extension receives the description of one song. It has no
   access to the server's database, files or accounts.
6. **Your sources are your responsibility.** Use only sources you have the right to use.

## Compatibility promise

- While the path is `/api/v1/`, the protocol **only grows**: new optional fields, new
  capabilities, new error codes. Ignore fields you do not know; the server does the same with
  yours.
- Nothing optional becomes required; no field changes meaning.
- New features arrive as **capabilities** the server and the extension both declare, never as
  a version test.
- A breaking change would be a `/api/v2/`, and Musonic Server keeps speaking v1 **for at least
  24 months** after it (or two major versions, whichever is longer).

## Check your extension

```sh
MUSONIC_EXTENSION_TOKEN=<token> musonic-server extension check http://127.0.0.1:8090 \
  --provider-id <an id you serve>
# or: --title "<title>" --artist "<artist>" [--album …] [--isrc …] [--duration <seconds>]
```

With Docker: `docker compose exec -e MUSONIC_EXTENSION_TOKEN=<token> musonic-server
musonic-server extension check http://my-extension:8090 --provider-id …`.

The token is read from the environment only (never on the command line, which ends up in the
shell history). The command prints each check, then `All 15 checks passed.` or the number of
failures, and exits with an error code when one fails:

```
ok    manifest is valid
ok    health answers "ok" within 1 s
ok    a wrong token is refused with 401
ok    the connection still works after a refused request
ok    unknown track gives Ok(None)
ok    known track opens
ok    size is not zero
ok    first segment has the exact length
ok    the first 128 KiB, then the rest of the first segment, match it
ok    last segment is clamped to the size
ok    the same range gives the same bytes
ok    HEAD gives the size
ok    a range past the end gives 416
ok    DELETE frees the session (then 404)
ok    resolves within 2 s (10 times)
All 15 checks passed.
```

Use a song of more than 1 MiB, so that the segment checks read several pieces.

## Examples

Both examples serve the MP3 and FLAC files of a folder: a song is found by its
`providerTrackId` (the file name without its extension), or by `<first artist> - <title>`
matching a file name. They are public domain (CC0): copy them and replace the folder with your
source.

**Python**, standard library only:

```sh
MUSONIC_EXTENSION_TOKEN=change-me python3 docs/extensions/examples/folder_extension.py /path/to/folder 8090
```

**Rust**, built on `musonic_server::providers::extension::reference`, which turns any
`AudioProvider` into an extension:

```sh
MUSONIC_EXTENSION_TOKEN=change-me cargo run --release --example folder_extension -- /path/to/folder 127.0.0.1:8090
```

## Performance

Measured on a 2-core ARM server (December 2026, `examples/extension_bench.rs`): an extension on
the same machine adds **about 0.5 ms** before the first audio of a song, against a provider
built into the server, and about 1.7 ms per further 1 MiB piece. The network time of your
source (often 100 to 300 ms) is what counts.
