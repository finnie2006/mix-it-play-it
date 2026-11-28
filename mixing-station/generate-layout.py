#!/usr/bin/env python3
"""Generate a Mixing Station (XR18) tablet layout for X-Air Radio Control.

Writes a Mixing Station settings folder ("settings-Radio-Studio-Tablet") with:
  - layer.json   : the standard XR18 layers plus a "Radio" layer
  - layouts.json : three custom layouts (Radio Studio, Volledige mixer, Vergrendeld)
  - meta_info    : console = XR18

Channel plan (matches mixer snapshot 63; offsets are 0-based). On the XR18 a USB return
always lands on the channel with the same number, so the players sit on Ch1-4 and the
tablet puts the mics first:
  Ch1/2 Player A (USB 1/2), Ch3/4 Player B (USB 3/4), Ch5/6 Player C (USB 5/6),
  Ch7/8 Cartwall (USB 7/8), Ch9-12 Mic 1-4, Ch13/14 PC/BT, Ch15/16 Telefoon,
  Aux in (17/18) Line in.

Usage: python3 generate-layout.py [output-dir]
"""
import json
import sys
import time
import uuid
from pathlib import Path

# Mixing Station channel types (as used in its own XR layer files)
INPUT, AUX, FX_SEND, FX_RET, BUS, MAIN, DCA = 0, 1, 2, 3, 4, 6, 8

# (channel type, offset, name, start/stop button instead of mute)
MICS = [(INPUT, 8, "MIC 1", False), (INPUT, 9, "MIC 2", False),
        (INPUT, 10, "MIC 3", False), (INPUT, 11, "MIC 4", False)]
SOURCES = [(INPUT, 0, "PLAYER A", True), (INPUT, 2, "PLAYER B", True),
           (INPUT, 4, "PLAYER C", True), (INPUT, 6, "CARTWALL", True),
           (INPUT, 12, "PC / BT", False), (INPUT, 14, "TELEFOON", False),
           (AUX, 0, "LINE IN", False)]
# Mute groups 1-4 (mgrp is 0-based). MG1 is the app's default speaker-mute group.
MUTE_GROUPS = [(0, "SPEAKERS\nMG 1"), (1, "MG 2"), (2, "MG 3"), (3, "MG 4")]

ID_HOME = str(uuid.uuid4())
ID_MIXER = str(uuid.uuid4())
ID_LOCK = str(uuid.uuid4())


def uid():
    return str(uuid.uuid4())


def ui(kind, x, y, w, h, label="", **extra):
    base = {
        "pheightP": 0.0, "lxP": 0.0, "lheightP": 0.0, "vsc": 0, "px": 0, "pxP": 0.0,
        "py": 0, "pwidth": 0, "lheight": 0, "type": kind, "lx": 0, "uuid": uid(),
        "ly": 0, "minValue": 0.0, "lwidth": 0, "locked": False, "lwidthP": 0.0,
        "height": h, "lyP": 0.0, "margin": 1, "pheight": 0, "sClass": "", "pyP": 0.0,
        "maxValue": 1.0, "label": label, "posX": x, "posY": y, "v": 2, "width": w,
        "pwidthP": 0.0,
    }
    base.update(extra)
    return base


def slot(key, *actions):
    return {"actions": {"actions": list(actions)}, "key": key}


def act(key, **fields):
    return {"enable": True, "boolMode": 0, "invertOutput": False, "uuid": uid(), "key": key, **fields}


# Channel strip without a mute button, for sources that get a START/STOP button instead.
PLAYER_STRIP_ID = str(uuid.uuid4())
KNOB_EXTRA = {"knobDoubleClick": -1, "knobLongClick": -1, "knobRatios": -1, "knobClick": -1}
PLAYER_STRIP = {"name": "Radio Player", "uuid": PLAYER_STRIP_ID, "settings": {
    "autoResizeHiddenItems": False, "autoLayout": False, "items": [
        {"id": "peq", "heightP": 0.12, "height": 78.0, "extra": {}, "disableFill": False},
        {"id": "dynDiag", "heightP": 0.12, "height": 78.0, "extra": {}, "disableFill": False},
        {"id": "chBtn", "heightP": 0.08, "height": 57.0, "extra": {"c": -1, "lc": -1},
         "disableFill": False},
        {"id": "pan", "heightP": 0.04, "height": 30.0, "extra": KNOB_EXTRA, "disableFill": False},
        {"id": "fader", "heightP": 0.64, "height": 160.0, "disableFill": False,
         "extra": {"faderDoubleTap": -1, "faderTouch": -1, "grp": False, "mPos": 0,
                   "grD": False, "grG": False}},
    ]}}


def ch_strip(x, y, w, h, ch_type, offset, strip_setting=None):
    """A channel strip (name, meter, fader, ...) fixed to one channel."""
    return {"ui": ui("chStrip", x, y, w, h, chStripSetting=strip_setting),
            "actionSlots": [slot("main", act("chSelect", offset=offset, sof=False, type=ch_type))]}


def selected_strip(x, y, w, h):
    """Channel strip that follows the selected channel."""
    return {"ui": ui("chStrip", x, y, w, h, chStripSetting=None),
            "actionSlots": [slot("main", act("dynChSelect", offset=0, offset2=0, SoF=False, chSrc=1))]}


def button(x, y, w, h, label, click=(), long_click=(), style="", size=14):
    return {"ui": ui("btn", x, y, w, h, label, img=False, showLabel=True, behave=0, tpos=0,
                     sClass=style, onImg=None, textFormat=0, OffImg=None, tSizeDp=size),
            "actionSlots": [slot("click", *click), slot("longClick", *long_click),
                            slot("touch"), slot("momentary"), slot("color")]}


def start_stop(x, y, w, h, ch_type, offset):
    """Toggles the channel on/off (mix.on). X-Air Radio Control turns that into START/STOP:
    for the built-in playout when the player's fader start has "Mute button works as
    start/stop" on (the default), and for mAirList when the fader mapping has "Listen to
    mute button" on. Lit = channel on = playing (while the fader is open)."""
    return button(x, y, w, h, "START\nSTOP", style="", size=16, click=[
        act("fixedCH", path="mix.on", offset=offset, SoF=False, type=ch_type)])


def open_layout(layout_id):
    return act("openLayout", col=-1, lo=None, id=layout_id, windowId=0)


def label(x, y, w, h, text, size=14):
    return {"ui": ui("lbl", x, y, w, h, text, margin=0, tpos=0, colorMode=0, textFormat=0,
                     tSizeDp=size, style=0),
            "actionSlots": [slot("main"), slot("color")]}


def simple(kind, x, y, w, h, **extra):
    return {"ui": ui(kind, x, y, w, h, **extra), "actionSlots": []}


def layout(layout_id, name, items):
    return {"orientation": 0, "modelVersion": 0, "pItems": [], "tid": -1, "lItems": items,
            "gridSize": 4, "readonly": False, "name": name, "id": layout_id, "behavior": 0,
            "showMixerMenu": False, "snap": True}


# ---------------------------------------------------------------- Radio Studio
TOP = 0.10      # meter bridge height
HEAD = 0.05     # group label height
STRIP_W = 0.80 / (len(MICS) + len(SOURCES))  # all strips over 80% of the width

home = [
    simple("meterbar", 0.0, 0.0, 0.80, TOP, label="[label]"),
    button(0.80, 0.0, 0.10, TOP, "MIXER", click=[open_layout(ID_MIXER)]),
    button(0.90, 0.0, 0.10, TOP, "LOCK", click=[open_layout(ID_LOCK)]),
    label(0.0, TOP, STRIP_W * len(MICS), HEAD, "MICROFOONS"),
    label(STRIP_W * len(MICS), TOP, STRIP_W * len(SOURCES), HEAD, "BRONNEN"),
]
BTN_H = 0.12  # START/STOP button height
for i, (ch_type, offset, _name, has_start) in enumerate(MICS + SOURCES):
    x, y = STRIP_W * i, TOP + HEAD
    if has_start:
        home.append(ch_strip(x, y, STRIP_W, 1.0 - y - BTN_H, ch_type, offset, PLAYER_STRIP_ID))
        home.append(start_stop(x, 1.0 - BTN_H, STRIP_W, BTN_H, ch_type, offset))
    else:
        home.append(ch_strip(x, y, STRIP_W, 1.0 - y, ch_type, offset))

# Right column: speaker mute groups (2x2) and Main LR
home.append(label(0.80, TOP, 0.20, HEAD, "SPEAKER MUTE"))
for i, (mgrp, text) in enumerate(MUTE_GROUPS):
    col, row = i % 2, i // 2
    home.append(button(0.80 + 0.10 * col, TOP + HEAD + 0.13 * row, 0.10, 0.13, text,
                       click=[act("mutegroup", col=-1, lo=None, mgrp=mgrp)], style="red", size=16))
main_y = TOP + HEAD + 0.26
home.append(label(0.80, main_y, 0.20, HEAD, "MAIN LR"))
home.append(ch_strip(0.85, main_y + HEAD, 0.10, 1.0 - main_y - HEAD, MAIN, 0))

# ------------------------------------------------------------- Volledige mixer
mixer = [
    button(0.0, 0.0, 0.075, 0.10, "TERUG", click=[open_layout(ID_HOME)]),
    simple("meterbar", 0.075, 0.0, 0.775, 0.10, label="[label]"),
    simple("mixer", 0.0, 0.10, 0.85, 0.90, margin=0, chStripSetting=None, chOffset=0,
           layerOffset=0, visibleChannels=-1),
    simple("layerBar", 0.85, 0.0, 0.075, 0.45, margin=0),
    simple("sofBar", 0.85, 0.45, 0.075, 0.55, margin=0),
    ch_strip(0.925, 0.0, 0.075, 0.45, MAIN, 0),
    selected_strip(0.925, 0.45, 0.075, 0.55),
]

# ------------------------------------------------------------------ Vergrendeld
lock = [
    label(0.15, 0.20, 0.70, 0.30, "STUDIO VERGRENDELD", size=60),
    button(0.35, 0.60, 0.30, 0.15, "Lang indrukken\nom te ontgrendelen",
           long_click=[open_layout(ID_HOME)], size=18),
]

layouts = {"chStripSettings": [PLAYER_STRIP], "modelVersion": 2, "layouts": [
    layout(ID_HOME, "Radio Studio", home),
    layout(ID_MIXER, "Volledige mixer", mixer),
    layout(ID_LOCK, "Vergrendeld", lock),
]}


# ---------------------------------------------------------------------- Layers
def layer(name, channels):
    return {"layerType": 0, "visible": True, "color": 0, "name": name, "colorMode": 0,
            "items": [{"mixID": -99, "channel": {"offset": o, "type": t}, "type": 0}
                      for t, o in channels]}


layers = {"intDcas": [], "modelVersion": 3, "layers": [
    layer("Radio", [(t, o) for t, o, *_ in MICS + SOURCES] + [(MAIN, 0)]),
    layer("Ch 1-16", [(INPUT, o) for o in range(16)]),
    layer("Aux/FxRet", [(AUX, 0)] + [(FX_RET, o) for o in range(4)]),
    layer("Bus/FxSnd", [(BUS, o) for o in range(6)] + [(FX_SEND, o) for o in range(4)]),
    layer("Main/DCA", [(MAIN, 0)] + [(DCA, o) for o in range(4)]),
]}

# Same fields Mixing Station 3.2.4 writes itself; missing ones give "Error while reading metadata".
meta = {"consoleId": 2, "screenWidth": 2560, "consoleModelId": 3, "consoleModel": "XR18",
        "screenHeight": 1600, "extF": [], "version": "3.2.4", "platform": "pc",
        "versionCode": 797, "rawScaling": 1.0, "name": "Radio Studio Tablet",
        "screenDensity": 1.0, "timestamp": str(int(time.time()))}

out = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent / "settings-Radio-Studio-Tablet")
out.mkdir(parents=True, exist_ok=True)
for fname, data in (("layouts.json", layouts), ("layer.json", layers), ("meta_info", meta)):
    (out / fname).write_text(json.dumps(data, indent="\t"))
print(f"Written to {out}")
