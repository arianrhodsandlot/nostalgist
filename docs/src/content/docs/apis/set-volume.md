---
title: setVolume
---

Set the running emulator's volume using a linear gain from `0` (silence) to `1` (original volume). `0.5` halves the signal amplitude, which does not necessarily sound half as loud.

## Usage

```js
const nostalgist = await Nostalgist.nes({ rom: 'flappybird.nes', volume: 0.5 })

nostalgist.setVolume(0.25)
nostalgist.setVolume(0)
nostalgist.setVolume(1)
```

Values outside `0..1`, `NaN`, and infinities throw a `RangeError`. A RetroArch build without the `_cmd_set_volume` export throws an error.

This controls gain independently of RetroArch's mute switch. If audio is muted separately, setting a positive volume does not unmute it.

RetroArch's `VOLUME_UP` and `VOLUME_DOWN` commands use its stored decibel setting, which this method does not update. Mixing those commands with `setVolume()` can cause volume jumps. Reloading RetroArch's config can also restore its configured volume.
