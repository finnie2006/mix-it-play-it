<p align="center">
  <img src="assets/icon.png" alt="Mix It Play It icon" width="128" height="128" />
</p>

<h1 align="center">Mix It Play It</h1>

<p align="center">
  Turn a Behringer X-Air mixer into a complete radio studio: broadcast console logic and a full
  playout in one app.
</p>

<p align="center"><sub>Formerly <b>X-Air Radio Control</b>. Not affiliated with Behringer or Music Tribe; X-Air is their trademark.</sub></p>

<p align="center">
  <a href="https://github.com/finnie2006/mix-it-play-it/actions"><img src="https://github.com/finnie2006/mix-it-play-it/workflows/Build%20Mix%20It%20Play%20It/badge.svg" alt="Build Status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg" alt="License" /></a>
  <a href="https://github.com/finnie2006/mix-it-play-it/releases"><img src="https://img.shields.io/badge/version-3.2.0-blue.svg" alt="Version" /></a>
</p>

<p align="center">
  <img src="docs/screenshots/broadcast-dashboard.png" alt="Broadcasting dashboard: on-air bar, now playing, channel and microphone meters, studio clock and output meters" />
</p>

## Overview

A Behringer X18/XR18 is a great-sounding, affordable mixer, but on its own it is a live-sound
desk. A radio studio needs more: faders that start the music, microphones that mute the speakers
and light the on-air sign, and a playout that keeps the station running, also when nobody touches
it.

Mix It Play It is a desktop app (Windows, Linux, macOS) that adds both halves. With the mixer
and one PC you get what usually takes a dedicated broadcast console **and** a separate playout
system:

- **A broadcast console.** The X-Air's faders start and stop the players, open microphones mute
  the studio speakers and switch the on-air state, and a silence alarm watches the output.
- **A full playout.** Players and a cartwall on the mixer's own USB channels, a playlist with
  automation, fixed times and fill blocks, voice tracks, internet streams, hourly news,
  dead-air protection and an as-run log for royalty reports.

| On its own, an X-Air mixer… | With Mix It Play It… |
|---|---|
| Faders only change levels | Faders start and stop the players and the cartwall |
| Opening a mic does nothing else | Open mics mute the studio speakers, show ON AIR with a mic timer, and can switch an on-air light |
| Needs separate playout software | Built-in playout: automation, fixed times, fill blocks, voice tracks, streams, news and cartwall |
| Does not know what goes on air | A silence alarm watches the output, and dead-air protection starts the next item |
| Generic mixer software | A broadcasting dashboard with studio clock, meters and now playing, also on a second screen |

Built for local and community radio, school and web radio: everything a presenter needs is on the
mixer, a Stream Deck (via Bitfocus Companion) or one screen. Prefer your own playout? The app also
drives mAirList, RadioDJ or anything with an HTTP API.

No X-Air mixer? Choose **Playout only** in the setup wizard: the app is then just the playout, for
web radio, another mixer, or preparing programmes on a second PC. The broadcasting dashboard then
shows the meters of the players, the cartwall and a microphone of your choice (*Settings* →
*Dashboard*).

## Features

### Broadcast console
- Fader start: the players and the cartwall start and stop with their mixer fader (see
  [Playout](#playout)); for other software a fader moving up or down (or a mute) sends a command
  to mAirList, RadioDJ or any HTTP endpoint
- Speaker mute: studio speakers mute while a microphone is open (bus, mute group, or indicator only)
- On air: a red ON AIR bar with the open microphones and a running mic timer; Companion and
  webhooks can follow it to switch an on-air light
- Silence alarm on Main LR, a bus or chosen channels
- Broadcast clock for on-air timing
- Setup wizard that finds the mixer on the network and configures software, microphones, players,
  audio outputs (with a test tone) and music folders in a few steps

### Playout
- Two or three players plus a cartwall, each on its own audio output. On Linux that can
  be any channel pair of a multichannel interface such as the XR18's USB channels
- Fader start: the players and the cartwall start and stop with their mixer fader, or with
  the channel's mute button (the START/STOP buttons of the Mixing Station layout). A player whose
  channel is closed keeps its track loaded; automation simply skips it
- Automation: the playlist runs by itself, alternating players or through one player,
  with mix points, loudness normalisation and a fade button
- Mix editor to set cue in/out, intro and start-next points on the waveform, with pre-listen
- Voice tracks: record from any input (on Linux a single XR18 USB channel), then place the
  voice between the songs around it in the voice track editor. The music ducks underneath it
- Fixed times (24-hour clock), hard (the item on air fades out) or soft (it follows the item on
  air, at most a set time late)
- Studio clock with backtime: time to the top of the hour, and whether the playlist is too long or
  too short for the next fixed time. Every cued item shows its expected start
- Fill blocks: items marked "fill" right before a fixed-time item start early enough to end
  exactly on that time, e.g. ads and a jingle before the news
- Linked items: a jingle into a song, or an ad block, plays through by itself, also without
  automation
- Internet streams as playlist items, for relaying a programme: they play live for a set length,
  reconnect when they drop, and hand over to the next item when they stay silent. The stream's
  own title goes to now playing
- News files that are replaced every hour: the new length is picked up by itself, and a warning
  shows when the file is too old. The app can download it itself from a web server (with a login),
  put it on air every hour by itself, and leave out a bulletin that is too old
- Library of your music folders with tags, search and drag & drop; Ctrl+click or Shift+click
  selects several tracks to drag at once
- Database of everything in the library: labels in eight columns you can rename and extend (kind,
  genre, target group, rotation, decade, language, tempo, line-up), filters with counts, grouping,
  saved views, play history and CSV export. Edit one track, many at once or a whole folder. It also keeps planning
  data per track (separation, hours of the week, season), which the format planner keeps to
- Format planner: hour formats say line by line what kind of track comes there (wanted, alternative and
  unwanted labels, a fixed track or a stream, shuffle groups, fill), and the planner chooses tracks that
  keep to separation, title and artist repeats, hours and season. Puts a planned hour in the playlist
- Day formats say which hour format starts when, and on which weekdays. Plan days ahead, up to six months,
  and look back at what was planned. When switched on, automation puts every planned hour in the playlist
  half an hour ahead, and tomorrow is planned by itself at 23:45 when nobody did
- Saved playlists: prepare an hour or a day, save it under a name and put it in when needed. Also
  imports and exports M3U
- Plays MP3, WAV, FLAC, OGG/Opus, M4A/AAC and WebM

<p align="center">
  <img src="docs/screenshots/playout.png" alt="Playout: three players, playlist, library and cartwall" />
</p>

### On air
- Dead-air protection: when nothing plays (or the mixer output goes silent) the next item
  starts, with a fallback folder for when the playlist runs out
- Crash recovery: after a crash or forced restart, what was on air continues where it was
- Failing files: automation skips a file that cannot be read or stops moving
- Audio output recovery: an unplugged interface is reported, and used again once it is back
- Daily backup of all settings and the playout, the last 14 kept; playlist undo
- As-run log: every item that went on air, as a daily CSV for royalty reports
- Now playing: to a text file (encoder, OBS), a webhook, or the Icecast/Shoutcast stream title
- Connection alert when the mixer or the bridge drops out
- Stays awake: while something is on air or automation runs, the computer does not go to sleep
- One app per computer: starting it again brings the running app to the front, and a bridge
  port taken by another program is reported instead of failing silently

### Mixer
- Real-time control of X-Air 16/18 over OSC
- VU meters with peak hold, plus a configurable bus meter (e.g. CRM) and Main LR
- Dynamics meters: live gate and compressor gain reduction
- Scenes: load, save and quick-switch mixer snapshots
- Processing: view and edit channel EQ, dynamics and other processing
- Channel names and colours, plus copying and swapping whole channels
- Monitor control for studio speakers and headphones

### Room analysis
- RTA analyzer with pink noise, measurement-mic calibration and target curves
- Mixer EQ suggestions that can be applied to the X-Air and restored afterwards.
  See [RTA_ANALYZER_GUIDE.md](RTA_ANALYZER_GUIDE.md).

### Studio operation
- Fullscreen mode (F11) with optional password-protected exit
- Password protection for settings
- Three colour schemes: Graphite (dark), Slate (blue-grey mid tone) and Paper (light)
- English and Dutch (follows the system language; switch under **Advanced → Language**)
- Dashboard window: the broadcasting dashboard fullscreen on a second screen, reopened at the next start
- Studio Sync between studio computers on the local network (see below)
- Automatic updates from GitHub releases (Windows installer and AppImage). The app never restarts
  for an update while something is on air

<p align="center">
  <img src="docs/screenshots/mixer-dashboard.png" alt="Mixer dashboard with fader mappings" width="800" />
</p>

## Studio Sync

Studio Sync connects studio computers on the same network. One computer runs as the server
(**Studio Sync → Server**), the others connect to it as clients with the server's address and
the same API key.

- **Settings**: a client uploads its configuration to the server or downloads another studio's.
  The end-user password always stays on its own computer, and a download keeps a backup you can
  restore.
- **Playout**: on a client the *Playout* tab shows the server's playout live: players,
  playlist, cartwall and what is on air. The dashboard uses the server's player labels and
  now-playing when the client has no playout of its own.
- **Remote control**: with **Allow clients to control the playout** switched on at the server,
  clients can start, stop and fade players, load and reorder the playlist, fire carts and switch
  automation. It is off by default. The server shows a notice for every action a client takes.
- The server's Studio Sync window lists the connected clients.

Studio Sync works on the local network only; there is no cloud service involved.

## Integrations

### Playout software

Set this up under **Settings → Radio Software**. Each fader mapping then sends its command to:

| Software | How |
| --- | --- |
| **mAirList** | Remote control HTTP API (`/execute`), optional basic auth |
| **RadioDJ** | REST plugin (`/opt`), with auth key |
| **Custom HTTP** | Any HTTP request: a webhook, Home Assistant, an on-air light, your own script |

With **Custom HTTP** you set a URL template, method, optional body and headers. `{command}` is
replaced by the fader mapping's command, for example:

```text
URL template:  http://homeassistant.local:8123/api/webhook/{command}
Method:        POST
Fader up:      mic1_on      →  POST …/api/webhook/mic1_on
Fader down:    mic1_off     →  POST …/api/webhook/mic1_off
```

A command that is itself a full `http://` or `https://` URL is called as-is.

### Bitfocus Companion / Stream Deck

The easiest way is the Companion module in [companion-module/](companion-module/README.md): import its package
in Companion, add a **Mix It Play It** connection and drag ready-made buttons from the presets. Players, carts,
automation, mute groups, on air and scenes then work and light up without further setup.

Without the module, set it up by hand under **Settings → Companion**. It works in both directions:

- **Buttons control the app.** Add Companion's *Generic: HTTP Requests* module with base URL
  `http://127.0.0.1:8080`, then use POST actions such as `/api/scene/3/load`, `/api/mutegroup/1/toggle`, or for the
  built-in playout `/api/playout/deck/a/toggle`, `/api/playout/next`, `/api/playout/cart/1`
  and `/api/playout/automation/toggle`.
- **The app lights up the buttons.** The app sets Companion custom variables
  (`xair_onair`, `xair_speakers_muted`, `xair_silence`, `xair_mixer`, `xair_scene`,
  `xair_scene_number`, and for the playout per player its status, title and time left, per cart
  whether it plays). Create the ones you use in Companion first, then use them in button
  feedbacks and texts, e.g. a red button with a countdown while player A is on air.

All endpoints, the access rules and remote use (with a token) are in
[bridge-server/README.md](bridge-server/README.md#http-api-companion--stream-deck).

## Quick Start

### For end users

1. **Download** the latest release from the [Releases](https://github.com/finnie2006/mix-it-play-it/releases) page:
   - Windows: installer (`…-setup.exe`) or portable (`…-portable.exe`)
   - Linux: `….AppImage` (make it executable: `chmod +x Mix-It-Play-It-*.AppImage`)
   - macOS (experimental): `…-mac-arm64.dmg` for Apple Silicon, `…-mac-x64.dmg` for Intel. The
     app is not signed, so macOS refuses the first start: right-click the app → *Open*, or run
     `xattr -cr "/Applications/Mix It Play It.app"`. Updates on macOS are downloaded by hand.
2. **Install** and launch the app. The Windows installer asks:
   - for **only you** or **all users** (all users needs administrator rights)
   - the install folder
   - whether to **start with Windows**, handy on a dedicated studio PC
   - whether to add a **Windows Firewall rule**, so the remote dashboard and tablets can reach
     the app (only for an all-users install)

   On uninstall it asks whether to keep your settings, as-run logs and voice tracks.
3. **Connect** the mixer: enter the X-Air's IP address (OSC port 10024) and click *Connect*.
4. **Run the setup wizard** to choose your playout software (the built-in playout, mAirList,
   RadioDJ or Custom HTTP), microphones and players.
5. **Playout**: if you chose the built-in playout, the wizard has set the music folders, outputs and
   mixer channels. Change them later in the *Playout* tab (*Settings*).

Your computer and the mixer must be on the same network. You can find the mixer's IP address in
X-Air Edit or in your router's DHCP client list.

### For developers

```bash
git clone https://github.com/finnie2006/mix-it-play-it.git
cd mix-it-play-it

npm install
cd bridge-server && npm install && cd ..

npm run electron:dev   # Vite dev server + Electron (the bridge starts inside Electron)
npm run dev:all        # alternative: Vite + standalone bridge, for working in a browser
npm run check          # lint, typecheck, tests and production build
```

On Linux under Wayland the window manager draws no title bar for Electron apps, so the app draws
its own. `MIPI_OZONE_PLATFORM=x11 npm run electron:dev` runs it through XWayland instead.

## ⌨Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| **F11** | Toggle fullscreen |
| **Esc** | Exit fullscreen (asks for the password if one is set) |

Reload and close shortcuts (Ctrl+R, Ctrl+Shift+R, F5, Ctrl+W, Ctrl+Q) are switched off in the
installed app, so a stray key press cannot stop what is on air. Close the app with the window's
close button; while a player or cart is playing it asks first.

| In the library | |
|----------|--------|
| **Ctrl+click** | Add a track to the selection, or take it out |
| **Shift+click** | Select every track between the last click and this one |
| **Right-click** | Menu for the track; on the column headers: choose the columns |
| **Ctrl+A** | Select all tracks shown |
| **Ctrl+M** | Edit the selected tracks |
| **Ctrl+C** | Copy artist and title |
| **Ctrl+F** | Go to the search field |

## System Requirements

- **OS**: Windows 10/11 or Linux (AppImage). macOS (Apple Silicon and Intel) is built but experimental: not signed, and multichannel audio routing (PipeWire) is Linux only.
- **Audio**: any sound card or USB interface. Choosing single channel pairs of a multichannel
  interface (XR18 USB) needs Linux with PipeWire; on Windows you choose from the devices the
  driver offers.
- **Network**: a stable connection to the mixer; wired Ethernet is recommended in the studio.
- **Display**: 1280×720 or higher (1920×1080 recommended for the dashboards).

**Compatible mixers:** Behringer X-Air 16 and X-Air 18. Other X-Air models are untested but should work.

## Documentation

- [bridge-server/README.md](bridge-server/README.md): the OSC ↔ WebSocket bridge, its HTTP API and environment variables
- [mixing-station/README.md](mixing-station/README.md): the Mixing Station tablet layout (START/STOP for the players)
- [companion-module/README.md](companion-module/README.md): the Bitfocus Companion module (Stream Deck buttons with feedback)
- [RTA_ANALYZER_GUIDE.md](RTA_ANALYZER_GUIDE.md): measuring the room and applying EQ
- [WORKFLOW_SETUP.md](WORKFLOW_SETUP.md): CI build workflow
- Release notes: [v2.8.0](docs/release-notes/v2.8.0.md), [v2.7.0](docs/release-notes/v2.7.0.md), [v2.6.0](docs/release-notes/v2.6.0.md), [v2.5.0](docs/release-notes/v2.5.0.md), [v2.4.0](docs/release-notes/v2.4.0.md), [v2.3.0](docs/release-notes/v2.3.0.md), [v2.2.0](docs/release-notes/v2.2.0.md), [v2.1.1](docs/release-notes/v2.1.1.md), [v2.1.0](docs/release-notes/v2.1.0.md), [v2.0.1](docs/release-notes/v2.0.1.md), [v2.0.0](docs/release-notes/v2.0.0.md), [v1.0.0](docs/release-notes/v1.0.0.md)

### Bridge server

The OSC bridge runs inside the app and by default only accepts connections from this computer
(`127.0.0.1:8080`). When another program already uses port 8080, the bridge moves to the first free
port from 8082 to 8090, says so on screen and keeps that port from then on (`BRIDGE_PORT` fixes
the port instead). To let other computers in (a second studio PC, or Companion on another
machine), turn on **Advanced → Network Access**. The app generates an access token that the other
computers must send. The change takes effect immediately, and turning it off or changing the
token disconnects remote clients at once. For headless use, `BRIDGE_HOST` / `BRIDGE_TOKEN` still
work and take precedence over the app setting. See [bridge-server/README.md](bridge-server/README.md).

## Building from Source

```bash
npm run electron:build:current   # current platform
npm run electron:build:win       # Windows (installer + portable)
npm run electron:build:linux     # Linux AppImage
npm run electron:build:mac       # macOS dmg + zip, arm64 and x64 (experimental)
npm run electron:portable        # Windows portable only
```

Builds are written to `dist-electron/`. The Windows installer's extra pages (start with Windows,
firewall rule, keeping data on uninstall) are in [assets/installer.nsh](assets/installer.nsh).
Publishing a GitHub release builds Windows, Linux and macOS in GitHub Actions and attaches the
installers and update files (`latest.yml`, `latest-linux.yml`) that the built-in updater reads. The release
tag must match the version in `package.json` (e.g. `v1.1.0`).

### App icon

The icon is generated by a script, so every size stays consistent:

```bash
python3 scripts/generate-icons.py   # needs Pillow
```

This writes `assets/icon.svg`, `assets/icon.png` (1024 px, Linux/macOS/window),
`assets/icon.ico` (16–256 px, Windows), and `public/favicon.svg` / `public/favicon.ico`.

## Contributing

Contributions are welcome:
- Report bugs or request features via [GitHub Issues](https://github.com/finnie2006/mix-it-play-it/issues)
- Submit pull requests (please run `npm run check` first)
- Fork the project for your own use (attribution required per the MIT License)

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).

Copyright (c) 2024 - 2026 Mix It Play It

Behringer and X-Air are trademarks of their respective owner. This project is not affiliated
with or endorsed by Behringer.

## Acknowledgments

- Built with [Electron](https://www.electronjs.org/), [React](https://react.dev/) and [Vite](https://vite.dev/)
- UI components from [Radix UI](https://www.radix-ui.com/), styled with [Tailwind CSS](https://tailwindcss.com/)
- OSC communication via [osc](https://www.npmjs.com/package/osc)
- Updates via [electron-updater](https://www.electron.build/auto-update)
