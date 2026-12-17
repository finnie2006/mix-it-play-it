# Companion module for Mix It Play It

A [Bitfocus Companion](https://bitfocus.io/companion) module (Companion 4.0 or later) for the app's built-in
playout: player, cart, automation and scene buttons, feedback colours and variables, and ready-made presets.
It reads the bridge's HTTP API, so nothing has to be set up in Companion beyond the connection.
What it offers is described in [companion/HELP.md](companion/HELP.md).

## Build

```bash
cd companion-module
npm install
npm test
npm run package   # writes mix-it-play-it-<version>.tgz
```

## Install in Companion

1. In Companion open **Modules**, choose **Import module package** and pick the `.tgz` file.
2. Under **Connections** add **Mix It Play It**: host `127.0.0.1` and the bridge port (8080, or what the app shows
   under Settings → Companion). From another computer, use the studio computer's IP address and the token from
   **Advanced → Network Access**.
3. Drag buttons from **Presets → Mix It Play It** onto a page.

For development, point Companion's *Developer modules path* at the folder that holds `companion-module`.
