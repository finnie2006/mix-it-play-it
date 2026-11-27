<p align="center">
  <img src="assets/icon.png" alt="X-Air Radio Control icon" width="128" height="128" />
</p>

<h1 align="center">X-Air Radio Control</h1>

<p align="center">
  🎙️ Control and monitoring software for Behringer X-Air mixers, built for radio studios.
</p>

<p align="center">
  <a href="https://github.com/finnie2006/mix-it-play-it/actions"><img src="https://github.com/finnie2006/mix-it-play-it/workflows/Build%20X-Air%20radio%20App/badge.svg" alt="Build Status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg" alt="License" /></a>
  <a href="https://github.com/finnie2006/mix-it-play-it/releases"><img src="https://img.shields.io/badge/version-1.0.0-blue.svg" alt="Version" /></a>
</p>

<img width="1917" height="1080" alt="X-Air Radio Control dashboard" src="https://github.com/user-attachments/assets/976d5293-3ac5-4ad3-a7bc-c4c0f9a3d9b0" />

## 🎯 Overview

X-Air Radio Control is a desktop app (Electron) for Behringer X-Air 16/18 digital mixers. It turns
the mixer into the heart of a radio studio: faders start and stop your playout software, open
microphones mute the studio speakers, a silence alarm watches the output, and a Stream Deck can
drive it all through Bitfocus Companion.

## ✨ Features

### Mixer
- 🎛️ **Real-time control** of X-Air 16/18 over OSC
- 📊 **VU meters** with peak hold, plus a configurable bus meter (e.g. CRM) and Main LR
- 📈 **Dynamics meters**: live gate and compressor gain reduction
- 🎬 **Scenes**: load, save and quick-switch mixer snapshots
- 🎚️ **Processing**: view and edit channel EQ, dynamics and other processing
- 📝 **Channel names and colours**, plus copying and swapping whole channels
- 🎧 **Monitor control** for studio speakers and headphones

### Radio
- 📻 **Fader start**: a fader moving up or down (or a mute) sends a command to your playout software
- 🔇 **Speaker mute**: studio speakers mute while a microphone is open (bus, mute group, or indicator only)
- 🔊 **Silence alarm** on Main LR, a bus or chosen channels
- 🕐 **Broadcast clock** for on-air timing
- 🧭 **Setup wizard** that configures software, microphones and players in a few steps

### Room analysis
- 📐 **RTA analyzer** with pink noise, measurement-mic calibration and target curves
- 🪄 **Mixer EQ suggestions** that can be applied to the X-Air and restored afterwards.
  See [RTA_ANALYZER_GUIDE.md](RTA_ANALYZER_GUIDE.md).

### Studio operation
- 🖥️ **Fullscreen mode** (F11) with optional password-protected exit
- 🔐 **Password protection** for settings
- 🎨 **Colour schemes**, including a Windows Classic theme
- 🌐 **Cloud sync** of settings between studio computers

## 🔌 Integrations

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

Set this up under **Settings → Companion**. It works in both directions:

- **Buttons control the app.** Add Companion's *Generic: HTTP Requests* module with base URL
  `http://127.0.0.1:8080`, then use POST actions such as `/api/scene/3/load` or
  `/api/radio/command?command=PLAYER%201-1%20START`.
- **The app lights up the buttons.** The app sets Companion custom variables
  (`xair_onair`, `xair_speakers_muted`, `xair_silence`, `xair_mixer`, `xair_scene`,
  `xair_scene_number`). Create them in Companion first, then use them in button feedbacks,
  e.g. a red button while a microphone is open.

All endpoints, the access rules and remote use (with a token) are in
[bridge-server/README.md](bridge-server/README.md#http-api-companion--stream-deck).

## 🚀 Quick Start

### For end users

1. **Download** the latest release from the [Releases](https://github.com/finnie2006/mix-it-play-it/releases) page:
   - Windows: installer (`…-setup.exe`) or portable (`…-portable.exe`)
   - Linux: `….AppImage`
2. **Install** and launch the app.
3. **Connect** the mixer: enter the X-Air's IP address (OSC port 10024) and click *Connect*.
4. **Run the setup wizard** to choose your playout software, microphones and players.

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

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| **F11** | Toggle fullscreen |
| **Esc** | Exit fullscreen (asks for the password if one is set) |

## 🖥️ System Requirements

- **OS**: Windows 10/11 or Linux (AppImage). macOS builds are possible but untested.
- **Network**: a stable connection to the mixer; wired Ethernet is recommended in the studio.
- **Display**: 1280×720 or higher (1920×1080 recommended for the dashboards).

**Compatible mixers:** Behringer X-Air 16 and X-Air 18. Other X-Air models are untested but should work.

## 📖 Documentation

- [bridge-server/README.md](bridge-server/README.md): the OSC ↔ WebSocket bridge, its HTTP API and environment variables
- [RTA_ANALYZER_GUIDE.md](RTA_ANALYZER_GUIDE.md): measuring the room and applying EQ
- [WORKFLOW_SETUP.md](WORKFLOW_SETUP.md): CI build workflow
- [RELEASE_NOTES_v1.0.0.md](RELEASE_NOTES_v1.0.0.md)

### Bridge server

The OSC bridge runs inside the app and by default only accepts connections from this computer
(`127.0.0.1:8080`). To let other computers in (a second studio PC, or Companion on another
machine), turn on **Advanced → Network Access**. The app generates an access token that the other
computers must send. The change takes effect immediately, and turning it off or changing the
token disconnects remote clients at once. For headless use, `BRIDGE_HOST` / `BRIDGE_TOKEN` still
work and take precedence over the app setting. See [bridge-server/README.md](bridge-server/README.md).

## 🏗️ Building from Source

```bash
npm run electron:build:current   # current platform
npm run electron:build:win       # Windows (installer + portable)
npm run electron:build:linux     # Linux AppImage
npm run electron:build:mac       # macOS (untested)
npm run electron:portable        # Windows portable only
```

Builds are written to `dist-electron/`.

### App icon

The icon is generated by a script, so every size stays consistent:

```bash
python3 scripts/generate-icons.py   # needs Pillow
```

This writes `assets/icon.svg`, `assets/icon.png` (1024 px, Linux/macOS/window),
`assets/icon.ico` (16–256 px, Windows), and `public/favicon.svg` / `public/favicon.ico`.

## 🤝 Contributing

Contributions are welcome:
- Report bugs or request features via [GitHub Issues](https://github.com/finnie2006/mix-it-play-it/issues)
- Submit pull requests (please run `npm run check` first)
- Fork the project for your own use (attribution required per the MIT License)

## 📝 License

This project is licensed under the MIT License. See [LICENSE](LICENSE).

Copyright (c) 2024 - 2025 Mix It Play It

Behringer and X-Air are trademarks of their respective owner. This project is not affiliated
with or endorsed by Behringer.

## 🙏 Acknowledgments

- Built with [Electron](https://www.electronjs.org/), [React](https://react.dev/) and [Vite](https://vite.dev/)
- UI components from [Radix UI](https://www.radix-ui.com/), styled with [Tailwind CSS](https://tailwindcss.com/)
- OSC communication via [osc](https://www.npmjs.com/package/osc)

---

**Made with ❤️ for radio broadcasters by Mix It Play It**
