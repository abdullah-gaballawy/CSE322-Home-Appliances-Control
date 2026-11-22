# MYTHIC V2 · Project Phoenix

Open `index.html` directly in a modern browser. The viewer is a single offline file with inline HTML, CSS, SVG and JavaScript.

## Phoenix review base

The `feature/mythic-v2-complete` branch starts at P0 commit `205ab6931e916b5d36e7967e87ce847ff8add1ac`. [PR #7](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/pull/7) was open when V2 started. The V2 PR targets the P0 branch for review, with P0 integration and a later retarget to `main` handled through the normal review process.

The [architecture](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/blob/002b89622c02dc6a5ed5f375d944ba96db01a30f/docs/mythic-v2-architecture.md) and [acceptance matrix](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/blob/002b89622c02dc6a5ed5f375d944ba96db01a30f/docs/mythic-v2-acceptance-tests.md) come from draft PR #3. For contributors, `npm run build` inlines the enabled local modules into `index.html`. `npm run build:check` verifies the checked-in HTML matches them.

## Controls

- **Digital twin.** Choose Interactive 3D for the cutaway, orbit by dragging or using the arrow keys, and zoom by pinching or using +/−. Use the component inspector to trace a pin or operate its device. The original 2D room is the default and remains available when WebGL fails, a graphics context is lost, or reduced motion is enabled.
- **Firmware X-Ray.** Choose lamp, plug, door or temperature. Play and pause the shared clock or use Step forward and Step back to inspect actual simulated events. Click the registers and peripherals to see their pin mappings and conceptual values.
- **Failure Lab.** Run a repeatable experiment or inject a one-shot fault in free play. Compare created, delivered, executed and confirmed work against the last phone observation. Delay and debounce controls affect the selected replay. Use Reconnect / request status to inspect recovery.
- **Professor Mode.** Select Start presentation for an eight-scene demonstration with five minutes of simulated time. Use the scene rail to cue any chapter, open Presenter notes for talking points, or enter fullscreen. The JSON export contains the simulated timeline and phone-side door receipts.
- Use the Command Center and room to operate the lamp relay, plug relay, door and wall switch. The wall switch can keep the lamp lit with the relay off.
- Use the phone mockup or protocol lab to send commands. Watch the terminal for transmission and acknowledgment separately. The phone logs the receipt time of each door message.
- Select a scenario to play, pause, reset or step through its event sequence. Use the speed selector for 0.5×, 1× or 2× playback.
- Open Quick actions from the header or the Sections menu. Ctrl+K, Command+K and / open it from the keyboard. Use ↑ and ↓ to select a result, Enter to activate it and Escape to close the palette. Start the guided tour from the opening screen or the palette.

## Reproduce browser checks

From this directory, use Node.js 20 or later.

```sh
npm ci
npx playwright install chromium
npm test
```

The runner loads the viewer through `file://` in an offline browser context. The install commands are only for test tooling. To use an installed Microsoft Edge, set `MYTHIC_BROWSER_CHANNEL=msedge` before running the tests. The screenshot test writes its images under `test-results/`. See [P0 evidence](evidence/README.md) for the recorded comparison and measurements.

Use a separate run for screenshot and frame-timing capture. The second argument is a copy of `interactive-demo/index.html` from P0 commit `205ab69`.

```sh
node scripts/capture-v2.mjs index.html path/to/p0-index.html test-results/v2
```

The V2 tests use a software WebGL adapter in headless Chromium. The [V2 release report](evidence/v2/README.md) includes browser counts, screenshots at all four reference sizes, resource observations and accessibility limits.

## Provenance and behavior

The import commit contains the exact 296,100-byte `interactive-demo/index.html` from the owner-supplied `CSE322_MYTHIC_GitHub_Ready.zip`. Its SHA-256 is `d93ff0a97ccf1c7f7f40701252c4029bde233325717034e18997afaca4a4c58b`. Subsequent P0 changes are limited to verified defects, simulation labeling and regression protection.

`window.Sim` owns device state, scheduled events and the virtual clock. The cockpit, room, phone, protocol lab and scenario UI render that state. A relay may switch before the phone receives its ACK. A lost connection invalidates pending delivery through that connection. Reconnecting leaves the app's board status stale until it receives the five conceptual `STATUS?` fields. The limit stays at its last acknowledged value on the phone until another limit ACK arrives. The assignment leaves the status reply's wire encoding open.

`src/simulation.js` defines bounded, one-shot transport faults, a modeled PA4 contact and the existing course protocol. Fault traces distinguish attempted delivery, board execution and phone receipt. A delayed temperature line can reach the terminal after a newer observation without rolling the phone display backward. The presenter and X-Ray use the same scenario executor. Rewind replays from the scenario's start, and direct device actions end the choreography while allowing an in-flight packet to complete normally. The WebGL renderer owns camera and drawing resources only. Switching to 2D releases its graphics buffers and event subscription.

The [course requirements](../docs/project-requirements.md), [pin map](../hardware/pin-mapping.md) and [protocol](../docs/bluetooth-protocol.md) govern the exhibit. The demo simulates Bluetooth, sampling, electrical state and the phone clock. Its traces are educational. The team has the LaunchPad and IAR with the hardware teammate. Remaining hardware and electrical integration still require validation on the real system.
