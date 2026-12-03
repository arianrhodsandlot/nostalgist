---
title: resume
---

Resume the game. You can call this even if you don't know whether the game is paused, for example after the user interacts with RetroArch's menu. Repeated calls leave the game running.

If the RetroArch build lacks the `_cmd_unpause` export, this method throws a `TypeError`.

## Usage

```js
const nostalgist = await Nostalgist.nes('flappybird.nes')

nostalgist.pause()
await new Promise((resolve) => setTimeout(resolve, 1000))
nostalgist.resume()
```
