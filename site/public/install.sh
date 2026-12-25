#!/bin/sh
# Installs or updates Musonic Server on a Linux machine with systemd (x86_64 or ARM64):
#
#   curl -fsSL https://musonic.doodz.dev/install.sh | sudo sh
#
# It downloads the program from the GitHub releases, installs ffmpeg, asks for the music
# folder and the first account, and starts a service at every boot. Run again, it updates the
# program and keeps everything else. The same steps by hand, explained:
# https://musonic.doodz.dev/docs/install/binary/
#
# Answers given in advance (nothing is asked for them):
#   MUSONIC_MUSIC_DIR   the music folder
#   MUSONIC_ADMIN       the name of the first account, with MUSONIC_PASSWORD its password
#   MUSONIC_BIND        address and port, for example 127.0.0.1:4533
#   MUSONIC_VERSION     a given version, for example 1.14.0
#
# @author DoodzProg
# @license CC-BY-NC-4.0

set -eu

REPO=DoodzDev/Musonic
SITE=https://musonic.doodz.dev
APP=/opt/musonic-server
CONFIG=/etc/musonic-server/config.toml
DATA=/var/lib/musonic-server
UNIT=/etc/systemd/system/musonic-server.service
FIRST_PORT=4533

say() { printf '%s\n' "$*"; }
step() { printf '\n==> %s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
fail() {
  printf '\nError: %s\n' "$*" >&2
  exit 1
}
has() { command -v "$1" >/dev/null 2>&1; }

# The script itself comes through the standard input: questions go to the terminal.
can_ask() { (: </dev/tty) 2>/dev/null; }
ask() { # question, default: the answer in $answer
  if [ -n "$2" ]; then printf '%s [%s]: ' "$1" "$2" >/dev/tty; else printf '%s: ' "$1" >/dev/tty; fi
  IFS= read -r answer </dev/tty || fail 'no answer.'
  [ -n "$answer" ] || answer=$2
}
ask_secret() { # question: the answer in $answer, not shown
  stty -echo </dev/tty
  printf '%s: ' "$1" >/dev/tty
  IFS= read -r answer </dev/tty || answer=
  stty echo </dev/tty
  printf '\n' >/dev/tty
}

check_machine() {
  [ "$(uname -s)" = Linux ] || fail "Musonic Server runs on Linux. See $SITE/docs/start/how-it-works/"
  [ "$(id -u)" = 0 ] || fail "run it as root: curl -fsSL $SITE/install.sh | sudo sh"
  [ -d /run/systemd/system ] || fail "this machine does not use systemd. Use Docker instead: $SITE/docs/install/docker/"
  case $(uname -m) in
    x86_64 | amd64) arch=x86_64 ;;
    aarch64 | arm64) arch=aarch64 ;;
    *) fail "no version for this machine ($(uname -m)): a 64-bit system is needed (x86_64 or ARM64)." ;;
  esac
  # An ARM64 kernel can run a 32-bit system: the program would not start.
  [ "$(getconf LONG_BIT 2>/dev/null || echo 64)" = 64 ] || fail 'this system is 32-bit: install its 64-bit version.'
  for tool in curl tar runuser; do has $tool || fail "\"$tool\" is missing: install it, then run this again."; done
}

find_version() {
  version=${MUSONIC_VERSION:-}
  if [ -z "$version" ]; then
    # The repository also has releases of the apps: only the server's, the newest first.
    version=$(curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=100" | tr ',' '\n' |
      sed -n 's/.*"tag_name": *"server-v\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)".*/\1/p' |
      sort -t. -k1,1nr -k2,2nr -k3,3nr | sed -n 1p) || true
  fi
  if [ -z "$version" ]; then
    # GitHub limits the requests above per address, which many machines can share: read the tags.
    version=$(curl -fsSL "https://github.com/$REPO/info/refs?service=git-upload-pack" | tr -d '\000' |
      sed -n 's|.*refs/tags/server-v\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$|\1|p' |
      sort -t. -k1,1nr -k2,2nr -k3,3nr | sed -n 1p) || true
  fi
  case $version in
    '' | *[!0-9.]*) fail 'could not read the newest version from GitHub. Try again in a few minutes.' ;;
  esac
}

download() {
  step "Downloading Musonic Server $version ($arch)"
  name=musonic-server-$version-linux-$arch
  curl -fL --progress-bar -o "$tmp/server.tar.gz" \
    "https://github.com/$REPO/releases/download/server-v$version/$name.tar.gz" || fail 'the download failed.'
  tar -xzf "$tmp/server.tar.gz" -C "$tmp" || fail 'the downloaded file is damaged. Run this again.'
  [ -x "$tmp/$name/musonic-server" ] || fail 'the downloaded file is not what was expected.'
}

install_ffmpeg() {
  has ffmpeg && return
  step 'Installing ffmpeg'
  if has apt-get; then
    # A machine just started is often busy with its own updates: wait for them.
    tries=0
    until { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ffmpeg; } >"$tmp/ffmpeg.log" 2>&1; do
      tries=$((tries + 1))
      if [ $tries -ge 36 ] || ! grep -qi 'lock' "$tmp/ffmpeg.log"; then break; fi
      [ $tries -gt 1 ] || say 'The system is installing something else: waiting for it.'
      sleep 5
    done
  elif has dnf; then
    dnf install -y -q ffmpeg-free >"$tmp/ffmpeg.log" 2>&1 || dnf install -y -q ffmpeg >"$tmp/ffmpeg.log" 2>&1
  elif has pacman; then
    pacman -S --noconfirm --needed ffmpeg >"$tmp/ffmpeg.log" 2>&1
  elif has zypper; then
    zypper --non-interactive install ffmpeg >"$tmp/ffmpeg.log" 2>&1
  else
    false
  fi || true
  has ffmpeg && return
  tail -n 3 "$tmp/ffmpeg.log" >&2 2>/dev/null || true
  warn 'ffmpeg could not be installed. Music plays, but songs cannot be made lighter for mobile data. Install ffmpeg later, then restart the server.'
}

choose_music() {
  music=${MUSONIC_MUSIC_DIR:-}
  if [ -z "$music" ]; then
    can_ask || fail 'no terminal to ask for the music folder: set MUSONIC_MUSIC_DIR.'
    home=
    [ -z "${SUDO_USER:-}" ] || home=$(getent passwd "$SUDO_USER" | cut -d: -f6)
    suggested=/srv/music
    if [ -n "$home" ]; then
      [ ! -d "$home/Music" ] || suggested=$home/Music
      # Its name in the language of the system ("Musique", "Musik"...).
      own=$(sed -n 's|^XDG_MUSIC_DIR=".HOME/\(.*\)"$|\1|p' "$home/.config/user-dirs.dirs" 2>/dev/null) || own=
      [ -z "$own" ] || [ ! -d "$home/$own" ] || suggested=$home/$own
    fi
    while :; do
      ask 'Folder with your music' "$suggested"
      music=$answer
      problem=$(music_problem)
      if [ -n "$problem" ]; then
        say "$problem"
        continue
      fi
      [ ! -d "$music" ] || return 0
      # A typing mistake would give an empty library.
      ask "$music does not exist. Create it, empty? [y/N]" ''
      case $answer in [yYoO]*) return 0 ;; esac
    done
  fi
  problem=$(music_problem)
  [ -z "$problem" ] || fail "$problem"
}

# What is wrong with the folder given, if anything.
music_problem() {
  case $music in
    *\"* | *\\*) echo 'The folder cannot have " or \ in its name.' ;;
    /*) [ ! -e "$music" ] || [ -d "$music" ] || echo "$music is not a folder." ;;
    *) echo "Give the whole path of the folder, starting with /: $music" ;;
  esac
}

# The server runs as the owner of the music, never as root.
choose_user() {
  user=
  if [ -d "$music" ]; then user=$(stat -c %U "$music"); fi
  case $user in '' | root | UNKNOWN | nobody) user=${SUDO_USER:-} ;; esac
  case $user in
    '' | root)
      user=musonic
      id "$user" >/dev/null 2>&1 ||
        useradd --system --user-group --home-dir "$DATA" --shell "$(command -v nologin || echo /bin/false)" "$user"
      ;;
  esac
  if [ ! -d "$music" ]; then
    mkdir -p "$music"
    chown "$user:" "$music"
    say "Created $music: put your music there, the server finds it on its own."
  fi
  runuser -u "$user" -- test -r "$music" -a -x "$music" ||
    fail "the user \"$user\" cannot read $music. Give it access, or choose another folder."
}

port_used() { # port
  hex=$(printf '%04X' "$1")
  cat /proc/net/tcp /proc/net/tcp6 2>/dev/null | awk -v p=":$hex" '$4 == "0A" && substr($2, length($2) - 4) == p { found = 1 } END { exit !found }'
}

# The machine's address on its network, if it has one.
own_address() {
  ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | sed -n 1p
}

# At home, phones must reach the server: it listens to the network. On a machine with a public
# address, only to the machine itself: without HTTPS, passwords would cross the Internet in clear.
choose_bind() {
  address=$(own_address)
  bind=${MUSONIC_BIND:-}
  if [ -z "$bind" ]; then
    port=$FIRST_PORT
    while port_used "$port"; do port=$((port + 1)); done
    [ "$port" = "$FIRST_PORT" ] || say "Port $FIRST_PORT is taken by another program: using $port."
    case $address in
      10.* | 192.168.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].* | \
        100.6[4-9].* | 100.[7-9][0-9].* | 100.1[01][0-9].* | 100.12[0-7].*) bind=0.0.0.0:$port ;;
      *) bind=127.0.0.1:$port ;;
    esac
  fi
}

write_files() {
  mkdir -p "$(dirname "$CONFIG")"
  cat >"$CONFIG" <<EOF
# Musonic Server: every setting is described at $SITE/docs/admin/configuration/
# Address and port. 0.0.0.0: reachable from your network; 127.0.0.1: only from this machine.
bind = "$bind"
# Database, caches, backups.
data_dir = "$DATA"
# Your music folder.
music_dir = "$music"
EOF
  cat >"$UNIT" <<EOF
[Unit]
Description=Musonic Server
Wants=network-online.target
After=network-online.target

[Service]
User=$user
Environment=MUSONIC_CONFIG=$CONFIG
ExecStart=$APP/musonic-server
StateDirectory=musonic-server
StateDirectoryMode=0700
Restart=always
RestartSec=3
KillSignal=SIGINT
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
}

# The version in use is kept in $APP.old, to go back to it.
put_program() {
  rm -rf "${APP:?}.new"
  cp -R "$tmp/$name" "$APP.new"
  chown -R root:root "$APP.new"
  chmod -R u=rwX,go=rX "$APP.new"
  systemctl stop musonic-server 2>/dev/null || true
  if [ -d "$APP" ]; then
    rm -rf "${APP:?}.old"
    mv "$APP" "$APP.old"
  fi
  mv "$APP.new" "$APP"
}

start() {
  step 'Starting the server'
  systemctl daemon-reload
  systemctl enable --quiet musonic-server
  systemctl restart musonic-server
  bind=$(sed -n 's/^ *bind *= *"\(.*\)".*/\1/p' "$CONFIG" | sed -n 1p)
  port=${bind##*:}
  [ -n "$port" ] || port=$FIRST_PORT
  tries=0
  # A big database can take a while to be updated.
  until curl -fs -o /dev/null --max-time 2 "http://127.0.0.1:$port/health"; do
    tries=$((tries + 1))
    [ $tries -lt 60 ] || {
      journalctl -u musonic-server -n 15 --no-pager >&2 || true
      fail 'the server does not answer. Its last messages are above.'
    }
    sleep 1
  done
}

add_account() {
  admin=${MUSONIC_ADMIN:-}
  password=${MUSONIC_PASSWORD:-}
  if [ -z "$admin" ] || [ -z "$password" ]; then
    can_ask || {
      warn "the server has no account yet: open the address below now, and create the administrator."
      return
    }
    step 'Your administrator account'
  fi
  while :; do
    while [ -z "$admin" ]; do
      ask 'Name' "${SUDO_USER:-}"
      admin=$answer
    done
    while [ -z "$password" ]; do
      ask_secret 'Password (at least 8 characters, not shown)'
      password=$answer
      if [ "${#password}" -lt 8 ]; then
        say 'Too short.'
        password=
        continue
      fi
      ask_secret 'The same password again'
      [ "$password" = "$answer" ] || {
        say 'The two passwords are different.'
        password=
      }
    done
    # Through the standard input: on a command line, other users could read it.
    if printf '%s\n' "$password" | runuser -u "$user" -- env -u MUSONIC_PASSWORD MUSONIC_CONFIG="$CONFIG" \
      "$APP/musonic-server" user add "$admin" --admin >"$tmp/account.log" 2>&1; then
      say "Account \"$admin\" created."
      return
    fi
    sed 's/^Password for [^:]*: *//' "$tmp/account.log" >&2
    if [ -n "${MUSONIC_ADMIN:-}" ] || ! can_ask; then fail "the account was not created. See $SITE/docs/install/first-start/"; fi
    admin=
    password=
  done
}

firewall_hint() {
  if has ufw && ufw status 2>/dev/null | grep -q '^Status: active'; then
    say "The firewall of this machine is on. To let your network in: sudo ufw allow $port/tcp"
  elif has firewall-cmd && firewall-cmd --state >/dev/null 2>&1; then
    say "The firewall of this machine is on. To let your network in:"
    say "  sudo firewall-cmd --permanent --add-port=$port/tcp && sudo firewall-cmd --reload"
  fi
}

finish() {
  step "Musonic Server $version is running"
  case $bind in
    127.* | localhost:*)
      say "It only answers on this machine: http://127.0.0.1:$port"
      say 'From your computer, open a tunnel, then http://localhost:'"$port"' in your browser:'
      say "  ssh -L $port:127.0.0.1:$port ${SUDO_USER:-user}@${address:-this-machine}"
      say "To reach it from everywhere, with HTTPS: $SITE/docs/install/https/"
      ;;
    *)
      say "Open: http://${address:-127.0.0.1}:$port"
      firewall_hint
      ;;
  esac
  [ "$1" = update ] || say "Next (web player, apps, invitations): $SITE/docs/install/first-start/"
}

# Read whole before it starts: a download cut short does nothing.
main() {
  umask 022
  check_machine
  tmp=$(mktemp -d)
  trap 'if can_ask; then stty echo </dev/tty; fi; rm -rf "${tmp:?}"' EXIT
  trap 'exit 130' INT TERM
  find_version
  if [ -f "$UNIT" ] && [ -f "$CONFIG" ]; then
    download
    address=$(own_address)
    put_program
    start
    finish update
    return
  fi
  if [ -e "$UNIT" ] || [ -e "$CONFIG" ]; then
    fail "an unfinished install is there. Look at $UNIT and $CONFIG, then see $SITE/docs/install/binary/"
  fi
  choose_music
  choose_user
  choose_bind
  download
  install_ffmpeg
  put_program
  write_files
  # Data left by an earlier install: its accounts are there.
  known=
  [ ! -f "$DATA/musonic.db" ] || known=1
  start
  [ -n "$known" ] || add_account
  finish install
}

main "$@"
