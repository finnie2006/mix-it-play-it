
# X-Air OSC-WebSocket Bridge

This bridge server enables web applications to communicate with Behringer X-Air mixers via OSC (Open Sound Control) protocol.

## Installation

```bash
cd bridge-server
npm install
```

## Usage

```bash
# Start with default settings (mixer at 192.168.1.10)
npm start

# Or with custom mixer IP
MIXER_IP=192.168.1.100 npm start

# Custom ports
MIXER_IP=192.168.1.100 MIXER_PORT=10024 BRIDGE_PORT=8080 npm start
```

## Environment Variables

- `MIXER_IP`: IP address of your X-Air mixer (default: 192.168.1.10)
- `MIXER_PORT`: OSC port of the mixer (default: 10024)
- `BRIDGE_PORT`: WebSocket port for web clients (default: 8080)

## Protocol

The bridge accepts WebSocket connections and converts messages between WebSocket JSON and UDP OSC:

### WebSocket to OSC
```json
{
  "type": "osc",
  "address": "/ch/01/mix/fader",
  "args": [0.75]
}
```

### OSC to WebSocket
```json
{
  "type": "osc",
  "address": "/ch/01/mix/fader",
  "args": [0.75],
  "timestamp": 1640995200000
}
```

### Status Messages
```json
{
  "type": "status",
  "connected": true,
  "mixerIP": "192.168.1.10",
  "mixerPort": 10024
}
```

## HTTP API (Companion / Stream Deck)

The bridge also answers plain HTTP on the same port, under `/api/`. Same access rules as the
WebSocket: callers on this computer are allowed, other computers need the access token
(header `X-Bridge-Token` or `?token=`), and requests from foreign web origins are refused.
Actions are POST-only.

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/status` | Mixer connection, on air, speakers muted, silence alarm, current scene, mute groups (`muteGroups`: four times `true`, `false` or `null` while not read) |
| GET | `/api/scenes` | Named scenes (`number` is 1-64) |
| POST | `/api/scene/<1-64>/load` | Load a mixer scene |
| POST | `/api/mutegroup/<1-4>/<on\|off\|toggle>` | Switch one of the mixer's mute groups (`503` while the mixer is not connected) |
| POST | `/api/radio/command` | Send a command to the configured playout software (`?command=`, JSON `{"command"}`, form or text body) |
| GET | `/api/playout` | The app's built-in playout: players, carts, automation, the player "next" starts |
| POST | `/api/playout/deck/<a\|b\|c>/<play\|pause\|stop\|fade\|toggle>` | Operate a player; `toggle` plays, or pauses while it plays |
| POST | `/api/playout/next` | Start the next ready player; what is on air fades out (unless it is already past its start-next point) |
| POST | `/api/playout/cart/<1-99>` | Start a cart by its number on the cartwall (left to right, row by row); a playing cart stops |
| POST | `/api/playout/carts/stop` | Stop all carts |
| POST | `/api/playout/automation/<on\|off\|toggle>` | Switch automation |

The playout buttons go to the app, which checks them like its own buttons: a refused button answers
`409` with the reason (`{"ok": false, "error": "Nothing is loaded in player B"}`), `503` while the app
is not running and `504` when it does not answer within 3 seconds.

In Bitfocus Companion, use the **Generic: HTTP Requests** module with base URL `http://127.0.0.1:8080`.

When Companion is enabled in the app (Settings → Companion), the bridge also sets these Companion
custom variables (create them in Companion first): `xair_onair`, `xair_speakers_muted`,
`xair_silence`, `xair_mixer`, `xair_scene`, `xair_scene_number`, and `xair_mutegroup_1` to `_4`
(`1` while that mute group is active).

For the built-in playout (`xair_` is the prefix set in the app):

| Variable | Value |
| --- | --- |
| `xair_automation` | `1` while automation is on |
| `xair_next` | The player `next` starts now (`A`, `B`, `C`, or empty) |
| `xair_deck_a_status` | `playing`, `paused`, `ready`, `empty` or `error` (also `deck_b_…`, `deck_c_…`) |
| `xair_deck_a_title`, `xair_deck_a_artist` | What is loaded (a stream: what it plays now) |
| `xair_deck_a_remaining` | Time left, `3:07` |
| `xair_cart_1` | `playing`, `ready` or `empty` (also `cart_2`, …) |
| `xair_cart_1_title`, `xair_cart_1_remaining` | Its name, and the time left while it plays |
| `xair_cart_1_color` | Its colour on the cartwall: `grey`, `red`, `orange`, `yellow`, `green`, `teal`, `blue` or `purple` |

Only create the variables you use. A variable Companion refuses (not created, or Companion not
running) is left alone for 30 seconds before the bridge tries it again.

### Example: a Stream Deck page for the playout

In Companion, add a **Generic: HTTP Requests** connection with base URL `http://127.0.0.1:8080`
(the port shown in the app under Settings → Companion). Then per button:

| Button | Action (POST) | Text | Feedback (Internal: Variable: Check value / expression) |
| --- | --- | --- | --- |
| Player A | `/api/playout/deck/a/toggle` | `A\n$(custom:xair_deck_a_remaining)` | `$(custom:xair_deck_a_status) == 'playing'` → red |
| Next | `/api/playout/next` | `NEXT $(custom:xair_next)` | |
| Fade A | `/api/playout/deck/a/fade` | `FADE A` | |
| Cart 1 | `/api/playout/cart/1` | `$(custom:xair_cart_1_title)` | `$(custom:xair_cart_1) == 'playing'` → orange |
| Stop carts | `/api/playout/carts/stop` | `STOP CARTS` | |
| Automation | `/api/playout/automation/toggle` | `AUTO` | `$(custom:xair_automation) == '1'` → green |


## Broadcasting dashboard in a browser

The bridge serves the app's broadcasting dashboard on its own, view only, at:

- `http://localhost:8080/dashboard` on the studio computer (no token needed)
- `http://<studio pc>:8080/dashboard?token=<token>` from other computers (turn on Network Access first)

The page shows what the app's dashboard shows: the app sends its dashboard state
(`dashboard_state`) to the bridge, which passes it on together with the live meters. The
page's connection (`?view=dashboard`) can only watch; any other message from it is ignored.
It needs the built app (`npm run build`); the packaged app includes it.

## Custom HTTP playout commands

With radio software type **Custom HTTP**, each fader command becomes an HTTP request:
`{command}` in the URL template is replaced (URL-encoded), `{command}` in the body template is
replaced (JSON-escaped for JSON bodies), and a command that is a full `http(s)://` URL is called as-is.

## Network access

By default the bridge listens on `127.0.0.1` only. The app can open it to other computers at
runtime (**Advanced → Network Access**): it then listens on `0.0.0.0` and requires the token
(at least 16 characters). Only a connection from this computer can change this setting. When access
is turned off or the token changes, remote connections are dropped immediately.

If `BRIDGE_HOST`, `BRIDGE_TOKEN` or a `bridge` section in `bridge-settings.json` is set, that
configuration is used and the app setting is ignored. The app shows this as "set by the environment".
