## X-Air Radio Control 2.0.1

Fixes for the mixer connection status and the automatic cue out.

### Fixes

- After the mixer comes back (for example after a network cable was unplugged), the app shows it
  as connected again. Before, the red "Mixer connection lost" bar and "Mixer Unvalidated" could
  stay up after a refresh, even though fader start worked again.
- A lost mixer is noticed within a few seconds. Before, it could take up to about 40 seconds
  before the red bar appeared, and a mixer that simply went quiet was not always noticed.
- The automatic cue out no longer cuts off the soft end of a track. It now waits for the last
  sound down to -55 dB and adds a second of margin. Tracks analysed before are analysed again
  in the background, so their cue outs improve too. Mix points set by hand do not change.
