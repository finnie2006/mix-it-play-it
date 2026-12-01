## X-Air Radio Control 2.0.0

Version 2.0 turns X-Air Radio Control from a mixer controller into a complete studio app: it now
has its own playout, and studio computers can follow and operate each other's playout over the
network.

![Playout: three players, playlist, library and cartwall](https://raw.githubusercontent.com/finnie2006/mix-it-play-it/v2.0.0/docs/screenshots/playout.png)

### Built-in playout

- Two or three players and a cartwall, each on its own audio output. On Linux that can be any
  channel pair of a multichannel interface, such as the XR18's USB channels.
- Fader start: players and carts start and stop with their mixer fader, or with the channel's
  mute button (the START/STOP buttons of the Mixing Station layout). A player whose channel is
  closed keeps its track loaded, and automation skips it.
- Automation with mix points, loudness normalisation, a fade button, and fixed times (hard or soft).
- Mix editor for cue in/out, intro and start-next points on the waveform, with pre-listen.
- Voice tracks: record from any input, place the voice between the songs around it, and the
  music ducks underneath.
- A library of your music folders with tags, search and drag & drop. Ctrl+click or Shift+click
  selects several tracks to drag into the playlist at once.

### On air

- Dead-air protection: when nothing plays, or the mixer output goes silent, the next item starts.
  A fallback folder fills in when the playlist runs out.
- Crash recovery: after a crash or forced restart, what was on air carries on where it was.
- As-run log as a daily CSV, for royalty reports.
- Now playing to a text file (encoder, OBS), a webhook, or the Icecast/Shoutcast stream title.
- A connection alert when the mixer or the bridge drops out.

### Studio Sync (was: Cloud Sync)

Cloud Sync is now called Studio Sync, because it always worked on the local network only. Your
existing sync settings are kept.

- A client can follow the server's playout live in the Playout tab: players, playlist, cartwall
  and what is on air. The dashboard on a client shows the server's player labels and now-playing.
- Remote control: with **Allow clients to control the playout** switched on at the server,
  clients can start, stop and fade players, load and reorder the playlist, fire carts and switch
  automation. This is off by default, and the server shows a notice for every action a client takes.
- The server's Studio Sync window lists the connected computers.
- Studio Sync now requires an API key of at least 16 characters, set the same on the server
  and every client. A **Generate** button on the server makes one. A download keeps a backup of
  your settings, and the end-user password never leaves its own computer.

### Dashboards and integrations

- A broadcasting dashboard with an on-air bar, now playing and a status bar, also available in
  a browser at `http://<this computer>:8080/dashboard` for a studio screen or tablet.
- Bitfocus Companion / Stream Deck in both directions: buttons control the app, and the app lights
  up the buttons (on air, speakers muted, silence, scene).
- Fader start for other software now also supports any HTTP endpoint (webhooks, Home Assistant,
  an on-air light), next to mAirList and RadioDJ.
- Network access for the bridge: other computers can connect with an access token, switched on
  under **Advanced → Network Access**.

### Mixer and room

- Channel processing: view and edit EQ and dynamics, with the channel names from the mixer.
- RTA analyzer with pink noise, measurement-mic calibration, target curves, and EQ suggestions
  that can be applied to the X-Air and restored afterwards.
- Speaker mute has a "none" option: the talking indicator works without muting a bus.

### Also new

- Setup wizard that configures playout software, microphones and players in a few steps.
- Ctrl+R, F5, Ctrl+W and Ctrl+Q no longer reload or close the app, so a stray key press cannot
  stop what is on air. Closing the window while a player or cart plays asks first.
- Automatic updates from GitHub releases. The app never restarts for an update while something
  is on air.
- Windows Classic theme and a refreshed look across the app.
- The Windows installer can start the app with Windows and add a firewall rule, and asks on
  uninstall whether to keep settings, as-run logs and voice tracks.

### Upgrading from 1.0

Version 1.0 has no built-in updater, so install 2.0 by hand; updates after 2.0 arrive in the
app. Your settings are kept. If you used Cloud Sync, set a new API key of at least 16 characters
on the server and enter it on every client.

### Downloads

- Windows: `X-Air-Radio-Control-2.0.0-setup.exe` (installer) or `X-Air-Radio-Control-2.0.0-portable.exe`
- Linux: `X-Air-Radio-Control-2.0.0.AppImage` (make it executable: `chmod +x X-Air-Radio-Control-2.0.0.AppImage`)

Works with Behringer X-Air 16 and X-Air 18, on Windows 10/11 and Linux.

**Full changelog**: https://github.com/finnie2006/mix-it-play-it/compare/v1.0.0...v2.0.0
