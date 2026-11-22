# MYTHIC interactive engineering demo

Open `index.html` directly in a modern browser. The viewer is a single offline file with inline HTML, CSS, SVG and JavaScript.

## Phoenix review base

The `feature/mythic-v2-complete` branch starts at P0 commit `205ab6931e916b5d36e7967e87ce847ff8add1ac`. [PR #7](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/pull/7) was open when V2 started. The V2 PR targets the P0 branch for review, with P0 integration and a later retarget to `main` handled through the normal review process.

The [architecture](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/blob/002b89622c02dc6a5ed5f375d944ba96db01a30f/docs/mythic-v2-architecture.md) and [acceptance matrix](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/blob/002b89622c02dc6a5ed5f375d944ba96db01a30f/docs/mythic-v2-acceptance-tests.md) come from draft PR #3. For contributors, `npm run build` inlines the enabled local modules into `index.html`. `npm run build:check` verifies the checked-in HTML matches them.

## Controls

- Use the Command Center and room to operate the lamp relay, plug relay, door and wall switch. The wall switch can keep the lamp lit with the relay off.
- Use the phone mockup or protocol lab to send commands. Watch the terminal for transmission and acknowledgment separately. The phone logs the receipt time of each door message.
- Select a scenario to play, pause, reset or step through its event sequence. Use the speed selector for 0.5×, 1× or 2× playback.
- Open Quick actions from the header or the Sections menu. Ctrl+K, Command+K and / open it from the keyboard. Use ↑ and ↓ to select a result, Enter to activate it and Escape to close the palette. Start the guided tour from the opening screen or the palette.

## Reproduce P0 browser checks

From this directory, use Node.js 20 or later.

```sh
npm ci
npx playwright install chromium
npm test
```

The runner loads the viewer through `file://` in an offline browser context. The install commands are only for test tooling. To use an installed Microsoft Edge, set `MYTHIC_BROWSER_CHANNEL=msedge` before running the tests. The screenshot test writes its images under `test-results/`. See [P0 evidence](evidence/README.md) for the recorded comparison and measurements.

For matched screenshots and sampled performance data, run the capture tool separately from the test suite.

```sh
node scripts/capture-evidence.mjs index.html test-results/visual
```

## Provenance and behavior

The import commit contains the exact 296,100-byte `interactive-demo/index.html` from the owner-supplied `CSE322_MYTHIC_GitHub_Ready.zip`. Its SHA-256 is `d93ff0a97ccf1c7f7f40701252c4029bde233325717034e18997afaca4a4c58b`. Subsequent P0 changes are limited to verified defects, simulation labeling and regression protection.

`window.Sim` owns device state, scheduled events and the virtual clock. The cockpit, room, phone, protocol lab and scenario UI render that state. A relay may switch before the phone receives its ACK. A lost connection invalidates pending delivery through that connection. Reconnecting leaves the app's board status stale until it receives the five conceptual `STATUS?` fields. The limit stays at its last acknowledged value on the phone until another limit ACK arrives. The assignment leaves the status reply's wire encoding open.

The [course requirements](../docs/project-requirements.md), [pin map](../hardware/pin-mapping.md) and [protocol](../docs/bluetooth-protocol.md) govern the exhibit. The demo simulates Bluetooth, sampling, electrical state and the phone clock. Its traces are educational. The team has the LaunchPad and IAR with the hardware teammate. Remaining hardware and electrical integration still require validation on the real system.
