## X-Air Radio Control 2.0.1

A fix for the mixer connection status.

### Fixes

- After the mixer comes back (for example after a network cable was unplugged), the app shows it
  as connected again. Before, the red "Mixer connection lost" bar and "Mixer Unvalidated" could
  stay up after a refresh, even though fader start worked again.
- A lost mixer is noticed within a few seconds. Before, it could take up to about 40 seconds
  before the red bar appeared, and a mixer that simply went quiet was not always noticed.
