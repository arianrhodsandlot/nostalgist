---
title: pause
---

Pause the game. You can call this even if you don't know whether the game is already paused, for example after the user interacts with RetroArch's menu. Repeated calls leave the game paused.

If the RetroArch build lacks the `_cmd_pause` export, this method throws a `TypeError`.

## Usage

```js
const nostalgist = await Nostalgist.nes('flappybird.nes')

nostalgist.pause()
```
