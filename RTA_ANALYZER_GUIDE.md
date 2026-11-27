# RTA Analyzer – Room & Speaker Analysis

The **RTA Analyzer** tab measures how your speakers sound in the room and tells you what to change: EQ settings for the X-Air, speaker placement and acoustic treatment.

## What you need

- A **measurement microphone** (e.g. Behringer ECM8000, miniDSP UMIK-1/2) on a stand. Condenser mics on the X-Air need **48 V phantom power**.
- Optional but recommended: the mic's **calibration file** (`.txt` / `.cal`, one `frequency dB` pair per line).

## Measuring step by step

1. **Measurement mic** – pick the input device and click *Start mic input*. With a multichannel interface (X18 USB: 18 inputs), choose the **channel** the measurement mic is on. Load the calibration file.
2. **Noise floor (optional)** – keep the room quiet, pink noise off, and click *Capture noise floor*. Bands that are less than 10 dB above the noise are then excluded from the analysis.
3. **Test signal** – choose the output device and speaker (*Left*, *L + R*, *Right*), then start the pink noise. Raise the level until the status bar turns green:
   - mic level between **−35 and −15 dBFS**
   - at least **15 dB** above the noise floor
   - no clipping
4. **Capture positions** – put the mic at ear height at the listening position, pointing at the speakers, and capture **3–5 positions** 30–50 cm apart. The positions are power-averaged.

The live status bar coaches you throughout: no signal, clipping, input too low, pink noise too quiet, or ready to measure.

## Reading the results

- **Spectrum** view: live 1/3-octave bands (dBFS), the averaged measurement, the target curve with a ±3 dB tolerance band and the noise floor. Pink noise through a perfect system is a flat line.
- **Deviation from target** view: green ≤ 3 dB, amber 3–6 dB, red > 6 dB. The dashed line predicts the response after the suggested EQ.
- **Verdict**: RMS deviation, number of bands within ±3 dB, usable range (−6 dB points) and overall tilt.
- **What to do**: each problem with its likely cause and concrete actions, most severe first:
  - *Room resonance / bass build-up* → EQ cut, move speakers away from walls and corners, bass traps
  - *Narrow dip (cancellation)* → **no EQ boost**; move the speaker or listening position, treat the reflecting surface
  - *Boxy midrange, harsh presence, bright treble* → EQ plus reflection and aiming advice
  - *Overall too bright / dull* → one shelf instead of many narrow bands
  - *Limited bass extension* → high-pass suggestion, consider a subwoofer
- **Suggested EQ**: a 6-band parametric EQ (matches the X-Air bus/Main LR EQ) including a low cut where useful, and the equivalent **31-band GEQ** settings. *Copy* puts them on the clipboard.

Apply EQ on the **bus or Main LR feeding the speakers**, not on the mic channels, and re-measure after every change.

## Target curves

| Curve | Use |
| --- | --- |
| Flat (reference) | Near-field studio monitors, mixing |
| House curve (room) | Room playback: gentle bass lift, treble tilt |
| Speech / talkback | Voice monitoring and talkback speakers: rolled-off lows |

## Design rules of the EQ advice

- Cuts up to −12 dB; boosts are limited to +4 dB.
- Narrow dips and the speaker's own roll-off at the edges of the usable range are never boosted.
- At most one filter per frequency and at most 6 filters.

## Technical notes

- FFT size 16384 (≈ 2.9 Hz resolution at 48 kHz), Blackman window, energy summed per IEC 61260 1/3-octave band (31 bands, 20 Hz – 20 kHz).
- Browser echo cancellation, noise suppression and automatic gain control are disabled for the mic input.
- Analysis code lives in `src/lib/rta/` and is covered by unit tests (`npm test`).
- Leaving the tab stops the mic and the pink noise. Captured measurements are kept for the session.
