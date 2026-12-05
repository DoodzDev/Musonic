#!/usr/bin/env python3
"""A Musonic Server audio extension (protocol v1) in plain Python, no dependency.

Serves the MP3 and FLAC files of a folder. A track is found by its providerTrackId (the file
name without its extension), or by "<first artist> - <title>" matching a file name, case
ignored. The same behaviour as examples/folder_extension.rs, to copy and adapt.

    MUSONIC_EXTENSION_TOKEN=<secret> python3 folder_extension.py /path/to/folder [8090]

Check it:
    MUSONIC_EXTENSION_TOKEN=<secret> musonic-server extension check http://127.0.0.1:8090 \\
        --provider-id <file name without extension>

Reference: apps/server/docs/EXTENSIONS.md and docs/extensions/audio-v1.yaml.
Licence: CC0-1.0 (public domain), copy it freely.
"""

import hmac
import json
import os
import re
import sys
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PROTOCOL = 1
MANIFEST = {
    "manifestVersion": 1,
    "id": "dev.musonic.example.folder-python",
    "name": "Folder (Python example)",
    "version": "1.0.0",
    "description": "Serves the MP3 and FLAC files of a folder.",
    "license": "CC0-1.0",
    "protocol": {"min": PROTOCOL, "max": PROTOCOL},
    "capabilities": ["audio.resolve"],
    "audio": {"imports": True},
}
# Qualities from lowest to highest: answer the one wanted or a lower one.
QUALITIES = ["mp3_128", "mp3_320", "flac"]
FORMATS = {".mp3": ("mp3", "mp3_320", "audio/mpeg"), ".flac": ("flac", "flac", "audio/flac")}
RANGE = re.compile(r"^bytes=(\d+)-(\d*)$")


class Folder:
    def __init__(self, folder: Path):
        self.files = {
            p.stem.lower(): p
            for p in folder.iterdir()
            if p.is_file() and p.suffix.lower() in FORMATS
        }
        self.sessions = {}  # session id -> (path, size, mime)
        self.lock = threading.Lock()

    def find(self, track: dict):
        if track.get("providerTrackId"):
            return self.files.get(track["providerTrackId"].lower())
        artists = track.get("artists") or []
        if not artists:
            return None
        return self.files.get(f"{artists[0]} - {track.get('title', '')}".lower())


def handler(folder: Folder, token: str):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"  # keep connections open: the server reuses them

        def log_message(self, fmt, *args):
            pass

        def send_json(self, status, body):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def send_error_body(self, status, code, message):
            self.send_json(status, {"error": {"code": code, "message": message}})

        def send_empty(self, status, headers=()):
            self.send_response(status)
            for name, value in headers:
                self.send_header(name, value)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def authorized(self):
            given = self.headers.get("Authorization", "")
            if given.startswith("Bearer ") and hmac.compare_digest(given[7:], token):
                return True
            self.send_error_body(401, "unauthorized", "bad token")
            return False

        def session(self):
            sid = self.path.rsplit("/", 1)[-1]
            with folder.lock:
                found = folder.sessions.get(sid)
            if found is None:
                self.send_error_body(404, "not_found", "no such session")
            return sid, found

        def do_GET(self):
            if self.path == "/.well-known/musonic-extension.json":
                return self.send_json(200, MANIFEST)  # no token for the manifest
            if not self.authorized():
                return
            if self.path == "/api/v1/health":
                return self.send_json(200, {"status": "ok"})
            if not self.path.startswith("/api/v1/audio/sessions/"):
                return self.send_error_body(404, "not_found", "unknown route")
            _, found = self.session()
            if found is None:
                return
            path, size, mime = found
            spec = self.headers.get("Range")
            start, end = 0, size - 1
            if spec is not None:
                m = RANGE.match(spec)
                start = int(m.group(1)) if m else size
                end = min(int(m.group(2)), size - 1) if m and m.group(2) else size - 1
                if start > end:
                    return self.send_empty(416, [("Content-Range", f"bytes */{size}")])
            with open(path, "rb") as f:
                f.seek(start)
                data = f.read(end - start + 1)
            self.send_response(206 if spec is not None else 200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            if spec is not None:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            self.wfile.write(data)

        def do_HEAD(self):
            if not self.authorized():
                return
            _, found = self.session()
            if found is not None:
                _, size, mime = found
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(size))
                self.send_header("Accept-Ranges", "bytes")
                self.end_headers()

        def do_DELETE(self):
            if not self.authorized():
                return
            sid = self.path.rsplit("/", 1)[-1]
            with folder.lock:
                folder.sessions.pop(sid, None)
            self.send_empty(204)

        def do_POST(self):
            # Read the body first, even to refuse the request: left unread on a kept-open
            # connection, it would be taken for the next request.
            body = self.rfile.read(int(self.headers.get("Content-Length", "0") or 0))
            if not self.authorized():
                return
            if self.path != "/api/v1/audio/resolve":
                return self.send_error_body(404, "not_found", "unknown route")
            try:
                req = json.loads(body)
                track, wanted = req["track"], req["wanted"]
            except (ValueError, KeyError, TypeError) as e:
                return self.send_error_body(400, "bad_request", str(e))
            path = folder.find(track)
            if path is None:
                return self.send_empty(204)  # not here: Musonic asks its next provider
            fmt, quality, mime = FORMATS[path.suffix.lower()]
            if fmt not in wanted.get("formats", ["mp3", "flac"]):
                return self.send_empty(204)
            if wanted.get("quality") not in QUALITIES or (
                QUALITIES.index(quality) > QUALITIES.index(wanted["quality"])
            ):
                return self.send_empty(204)
            size = path.stat().st_size
            sid = uuid.uuid4().hex
            with folder.lock:
                folder.sessions[sid] = (path, size, mime)
            self.send_json(
                200, {"sessionId": sid, "size": size, "format": fmt, "quality": quality}
            )

    return Handler


def main():
    if len(sys.argv) < 2:
        sys.exit("usage: folder_extension.py <folder> [port]")
    token = os.environ.get("MUSONIC_EXTENSION_TOKEN", "")
    if not token:
        sys.exit("set MUSONIC_EXTENSION_TOKEN")
    folder = Folder(Path(sys.argv[1]))
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8090
    print(f"{len(folder.files)} audio files, listening on http://127.0.0.1:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), handler(folder, token)).serve_forever()


if __name__ == "__main__":
    main()
