## Mix It Play It

Controls the built-in playout of [Mix It Play It](https://github.com/finnie2006/mix-it-play-it) from a Stream Deck,
and shows what plays on the buttons. No custom variables or HTTP settings are needed in Companion.

### Connection

| Setting | Value |
| --- | --- |
| Host | `127.0.0.1` when Companion runs on the studio computer, otherwise that computer's IP address |
| Port | `8080`, or the port shown in Mix It Play It under **Settings → Companion** (8082-8090 when 8080 is taken) |
| Access token | Only from another computer: turn on **Advanced → Network Access** in the app and copy its token |

The connection turns red with *Access denied* when the token is missing or wrong, and shows a warning while the
bridge runs but the app itself is closed.

### Presets

Drag ready-made buttons from **Presets → Mix It Play It**:

- **Players**: play/pause with the time left (green loaded, red playing, yellow the last 10 seconds, orange paused),
  title, fade, stop, Next and Automation
- **Carts**: one button per cart with its name and time left, and Stop all carts
- **Studio**: on air light, speakers muted, silence alarm, app and mixer status
- **Mute groups**: mute groups 1-4 of the mixer, red while active
- **Scenes**: the mixer's named scenes

### Actions

- Player: play / pause, play, pause, stop, fade out (A, B, C)
- Next: start the next ready player
- Cart: start or stop a cart by number (left to right, row by row); stop all carts
- Automation: on, off or toggle
- Mixer: load a scene (1-64)
- Mixer: mute group 1-4 on, off or toggle
- Radio software: send a command to mAirList, RadioDJ or a custom HTTP endpoint set in the app

A button the app refuses (for example *Nothing is loaded in player B*) is written to the connection's log.

### Feedbacks

Player status, player ending soon, player fading, player that Next starts, cart status, automation on, on air,
speakers muted, silence alarm, mixer connected, scene loaded, mute group active, app running.

### Variables

| Variable | Value |
| --- | --- |
| `deck_a_status` | `playing`, `paused`, `ready`, `empty` or `error` (also `deck_b_…`, `deck_c_…`) |
| `deck_a_title`, `deck_a_artist` | What is loaded (a stream: what it plays now) |
| `deck_a_label` | Title and artist for a button, or `A: empty` |
| `deck_a_remaining`, `deck_a_remaining_seconds` | Time left, `3:07` and in seconds |
| `next` | The player Next starts (`A`, `B`, `C`) |
| `automation` | `1` while automation is on |
| `cart_1`, `cart_1_title`, `cart_1_remaining` | `playing`, `ready` or `empty`; its name; time left while it plays |
| `cart_1_label` | Its name for a button, or `Cart 1` |
| `on_air`, `speakers_muted`, `silence`, `mixer`, `app` | `1` or `0` |
| `scene`, `scene_number` | The mixer's current scene |
| `mutegroup_1` … `mutegroup_4` | `1` active, `0` off |

Mute groups need Mix It Play It 3.2.0 or later.

Use them as `$(label:deck_a_remaining)`, where *label* is the name of this connection.
