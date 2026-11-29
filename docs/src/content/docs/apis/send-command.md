---
title: sendCommand
---

Queue a command for RetroArch to process. `sendCommand(command)` returns immediately. Pass `{ expectReply: true }` to receive a `Promise<string>`.

## Since

`0.9.0`

## Usage

```js
const nostalgist = await Nostalgist.nes('flappybird.nes')

nostalgist.sendCommand('SHOW_MSG Loaded save state')
nostalgist.sendCommand('SET_SHADER /home/web_user/retroarch/userdata/config/global.glslp')
nostalgist.sendCommand('SHADER_TOGGLE') // Toggle the active shader.
nostalgist.sendCommand('MENU_TOGGLE') // Toggle RetroArch's RGUI menu.
nostalgist.sendCommand('SAVE_FILES')
```

`SET_SHADER` expects a preset file already in RetroArch's virtual filesystem.

## Commands

| Group                                        | Commands                                                                                                                                                                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Always available · Session and playback      | `CLOSE_CONTENT`, `QUIT`, `RESET`, `PAUSE_TOGGLE`, `FRAMEADVANCE`, `FAST_FORWARD`, `FAST_FORWARD_HOLD`, `SLOWMOTION`, `SLOWMOTION_HOLD`, `REWIND`                                                                                                                    |
| Always available · Audio and display         | `MUTE`, `VOLUME_UP`, `VOLUME_DOWN`, `FULLSCREEN_TOGGLE`, `FPS_TOGGLE`, `STATISTICS_TOGGLE`, `SCREENSHOT`, `SHADER_NEXT`, `SHADER_PREV`, `SHADER_TOGGLE`, `SHADER_HOLD`, `OVERLAY_NEXT`                                                                              |
| Always available · States, saves and replays | `LOAD_STATE`, `SAVE_STATE`, `STATE_SLOT_MINUS`, `STATE_SLOT_PLUS`, `SAVE_FILES`, `LOAD_FILES`, `PLAY_REPLAY`, `RECORD_REPLAY`, `HALT_REPLAY`, `SAVE_REPLAY_CHECKPOINT`, `PREV_REPLAY_CHECKPOINT`, `NEXT_REPLAY_CHECKPOINT`, `REPLAY_SLOT_PLUS`, `REPLAY_SLOT_MINUS` |
| Always available · Discs and cheats          | `DISK_EJECT_TOGGLE`, `DISK_NEXT`, `DISK_PREV`, `CHEAT_TOGGLE`, `CHEAT_INDEX_MINUS`, `CHEAT_INDEX_PLUS`                                                                                                                                                              |
| Always available · Menu and input            | `MENU_TOGGLE`, `MENU_UP`, `MENU_DOWN`, `MENU_LEFT`, `MENU_RIGHT`, `MENU_A`, `MENU_B`, `OSK`, `TURBO_FIRE_TOGGLE`, `GAME_FOCUS_TOGGLE`, `GRAB_MOUSE_TOGGLE`, `UI_COMPANION_TOGGLE`                                                                                   |
| Always available · Recording and runloop     | `RECORDING_TOGGLE`, `STREAMING_TOGGLE`, `VRR_RUNLOOP_TOGGLE`, `RUNAHEAD_TOGGLE`, `PREEMPT_TOGGLE`                                                                                                                                                                   |
| Argument-taking                              | `SHOW_MSG <text>`, `SET_SHADER <preset path>`, `LOAD_STATE_SLOT <slot number>`                                                                                                                                                                                      |
| Reply-based · Use `expectReply: true`        | `VERSION`, `GET_STATUS`, `GET_CONFIG_PARAM`, `READ_CORE_MEMORY`, `WRITE_CORE_MEMORY`, `READ_CORE_RAM`, `WRITE_CORE_RAM`                                                                                                                                             |

RetroArch recognizes the bare command names above. Their effects depend on the loaded core, build features, and runtime settings. For example, rewinding requires rewind to be enabled.

## Timing

RetroArch processes one queued string per runloop poll, roughly one per frame. Within a string, `\n` separates commands. A multiline string is parsed in one poll, so latched inputs within that string share the same frame.

Send a `_TOGGLE` command once for each toggle. Hold commands such as `FAST_FORWARD_HOLD`, `SLOWMOTION_HOLD`, `SHADER_HOLD`, and `REWIND` act for one frame and must be sent again each frame to stay held.

With `Nostalgist.prepare()`, you can queue commands before `start()`. RetroArch applies them once the runloop starts. Operations such as `switchDisc()` take several frames because ejecting, moving between disc indices, and closing the tray are queued separately.

## Reading replies

Pass `{ expectReply: true }` with a single reply-producing command. The promise resolves with the reply after removing one final LF or CRLF line ending. All other whitespace is preserved.

```js
const version = await nostalgist.sendCommand('VERSION', { expectReply: true })
console.log(version)

const status = await nostalgist.sendCommand('GET_STATUS', { expectReply: true })
console.log(status)
```

- Each emulator accepts one reply request at a time. Use `await` before sending the next request. The reply queue is shared, so send reply-producing commands through this option exclusively when using it.
- The promise rejects after one second. The timer starts when you call `sendCommand`, including when you call it before `start()`.
- After a timeout, the next request can proceed once the late reply is available to discard. If the command never replies, use a fresh emulator instance for future reply requests.

Call `_cmd_undo_load_state`, `_cmd_undo_save_state`, and `_cmd_reload_config` as exports on `nostalgist.getEmscriptenModule()`. The reload export only calls `config_load()`, leaving driver initialization and core options as they were.
