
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
| GET | `/api/status` | Mixer connection, on air, speakers muted, silence alarm, current scene |
| GET | `/api/scenes` | Named scenes (`number` is 1-64) |
| POST | `/api/scene/<1-64>/load` | Load a mixer scene |
| POST | `/api/radio/command` | Send a command to the configured playout software (`?command=`, JSON `{"command"}`, form or text body) |

In Bitfocus Companion, use the **Generic: HTTP Requests** module with base URL `http://127.0.0.1:8080`.

When Companion is enabled in the app (Settings → Companion), the bridge also sets these Companion
custom variables (create them in Companion first): `xair_onair`, `xair_speakers_muted`,
`xair_silence`, `xair_mixer`, `xair_scene`, `xair_scene_number`.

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
