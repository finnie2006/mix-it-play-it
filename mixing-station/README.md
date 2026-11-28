# Mixing Station tablet layout

A landscape tablet layout for Mixing Station (XR18) that matches X-Air Radio Control.

| Layout | Contents |
| --- | --- |
| **Radio Studio** | Meter bridge, Mic 1-4 (Ch9-12), Player A (Ch1/2, USB 1/2), Player B (Ch3/4, USB 3/4), Player C (Ch5/6, USB 5/6), Cartwall (Ch7/8, USB 7/8), PC/BT (Ch13/14), Phone (Ch15/16), Line in (Aux in), mute groups 1-4 (MG1 = speaker mute), Main LR |
| **Volledige mixer** (full mixer) | Standard mixer with layers, Sends on Fader, the selected channel and Main LR |
| **Vergrendeld** (locked) | Lock screen. Long-press the button to unlock |

Matches mixer snapshot 63 "Radio Tablet" (names, colours, links, USB returns). On the XR18 USB return N
always lands on channel N; the tablet just puts the mics first.
A **Radio** layer is also added with the same channels.

The **START/STOP** buttons under the players and cartwall switch the channel on/off (mix.on).
X-Air Radio Control turns that into start/stop: in the built-in **Playout** (fader start on, with
"Mute button works as start/stop", the default; START only plays while the fader is open, STOP runs
the fader-down action) and for mAirList (fader mapping with "Listen to mute button"). A muted player
counts as closed, so automation skips it.

Regenerate after changing the channel plan (`MICS` / `SOURCES` in the script):

```bash
python3 mixing-station/generate-layout.py
```

Loading: in Mixing Station (XR18) open **Settings → Load** and pick "Radio Studio Tablet".
Note: loading a settings set replaces your current layouts and layers.
