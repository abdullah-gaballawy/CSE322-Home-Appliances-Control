# MYTHIC V2 release evidence

The viewer builds on commit `205ab6931e916b5d36e7967e87ce847ff8add1ac` from [P0 PR #7](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/pull/7). V2 targets the P0 branch for review while that PR is open. The staged implementation follows the [Phoenix blueprint](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/pull/3) and addresses [Issue #5](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/issues/5) and [Issue #6](https://github.com/abdullah-gaballawy/CSE322-Home-Appliances-Control/issues/6).

## Acceptance checks

From `interactive-demo/`, use the locked Playwright dependencies and local Edge.

```powershell
$env:MYTHIC_BROWSER_CHANNEL = 'msedge'
npm ci
npm run build:check
npm test
```

The final offline Edge run passed **47 tests** in 3.8 minutes. It retained the 26 P0 cases and added 21 V2 checks. There were zero uncaught page or browser console errors and zero HTTP or HTTPS requests. The simulator clock drove replay assertions, including the 300-second presenter trace. Real browser events exercised pointer input and WebGL context loss. See the [complete test output](browser-test-run.txt).

| Area | What the suite exercises |
| --- | --- |
| P0 baseline | All 26 original tests for offline use, six course behaviors, UART commands, conceptual status, session isolation, timing, playback, focus and responsive layout |
| 3D and 2D | All four lamp contact cases, plug and door parity, timestamped door history, temperature and alarm, keyboard zoom and orbit, touch, repeated teardown, offscreen drawing, unavailable WebGL and real context loss |
| Firmware X-Ray | Shared event stepping and rewind, UART1 to parser to GPIO and ACK, correct pin labels, conceptual registers and ADC threshold |
| Failure Lab | Seven experiments, stale labels, delivered vs executed vs confirmed, late observation protection, reset and deterministic pause/replay |
| Presenter | Cold boot, scene cue and playback, manual override, all six course behaviors, 300-second deterministic finish, keyboard, fullscreen, offline JSON export and cancellation when leaving a scripted scene |
| Browser and layout | `file://`, offline context, error and request checks, unique navigation targets, four required viewport sizes and reduced-motion fallback |

## Screenshot review

Each frame is an actual Edge viewport. The active scenes show an acknowledged lamp with an open door in the 3D room, a parsed lamp line in X-Ray, a lost acknowledgment in the Failure Lab, and the lamp chapter in Professor Mode. The corresponding [V1 desktop](../after/desktop-landing.png) and [V1 mobile](../after/mobile-landing.png) landing captures are retained with P0.

| Viewport | Landing | Command Center | 3D room | Firmware X-Ray | Failure Lab | Professor |
| --- | --- | --- | --- | --- | --- | --- |
| 1440 × 900 | [Open](desktop-hero.jpg) | [Open](desktop-command-center.jpg) | [Open](desktop-3d-room.jpg) | [Open](desktop-firmware-xray.jpg) | [Open](desktop-failure-lab.jpg) | [Open](desktop-professor.jpg) |
| 1366 × 768 | [Open](laptop-hero.jpg) | [Open](laptop-command-center.jpg) | [Open](laptop-3d-room.jpg) | [Open](laptop-firmware-xray.jpg) | [Open](laptop-failure-lab.jpg) | [Open](laptop-professor.jpg) |
| 390 × 844 | [Open](mobile-hero.jpg) | [Open](mobile-command-center.jpg) | [Open](mobile-3d-room.jpg) | [Open](mobile-firmware-xray.jpg) | [Open](mobile-failure-lab.jpg) | [Open](mobile-professor.jpg) |
| 360 × 740 | [Open](small-mobile-hero.jpg) | [Open](small-mobile-command-center.jpg) | [Open](small-mobile-3d-room.jpg) | [Open](small-mobile-firmware-xray.jpg) | [Open](small-mobile-failure-lab.jpg) | [Open](small-mobile-professor.jpg) |

Visual inspection caught tight initial camera framing and presenter actions below the main scene. The final build opens the room at a wider angle and places the presenter actions above the preview. The 360 px pages fit the viewport. See the [viewport and request observations](visuals.json).

## Performance observations

Captured in headless Edge 157.0.4341.60 on Windows build 10.0.26200 with a 13th Gen Intel(R) Core(TM) i7-1355U host. P0 and V2 ran the same full demo in the Command Center with matching default browser flags. The 3D orbit used ANGLE SwiftShader and repeated camera inputs. Each figure summarizes three separate two-second requestAnimationFrame windows. Heap is used V8 heap at the sampled points. The table compares the same Command Center workload across the versions, while the 3D orbit measures a separate workload.

| Viewport and workload | Mean rAF FPS | Longest measured frame | Peak sampled V8 heap |
| --- | ---: | ---: | ---: |
| 1440 × 900 · P0 Command Center | 55.33 | 216.6 ms | 3.51 MiB |
| 1440 × 900 · V2 Command Center | 59.16 | 66.7 ms | 3.63 MiB |
| 1440 × 900 · V2 WebGL orbit | 12.94 | 333.3 ms | 8.09 MiB |
| 390 × 844 emulated touch · P0 Command Center | 59.50 | 33.4 ms | 3.88 MiB |
| 390 × 844 emulated touch · V2 Command Center | 59.83 | 33.3 ms | 3.81 MiB |
| 390 × 844 emulated touch · V2 WebGL orbit | 42.50 | 166.7 ms | 8.24 MiB |

The first observed 3D frame took 3308 ms on the desktop viewport and 698 ms on the emulated touch viewport in these runs. The canvas drew zero frames during the one-second idle window and zero after an offscreen state change. After repeated view switches, teardown recorded no renderer, pending frame or room subscription.

Post-GC V8 heap at 0, 4 and 8 full presenter replay/reset cycles was 1.29, 1.63, 1.65 MiB. The simulator returned to clock zero, its single idle event and an empty command queue at each sample.

These short samples describe this host. GPU memory and native phone performance remain unmeasured. See the [raw frame timing, per-window p95, heap and initialization data](performance.json).

## Accessibility and remaining validation

- Keyboard checks covered the view toggle, camera arrows, firmware replay controls, presenter shortcuts and fullscreen. A separate browser smoke check exercised the hero shortcut, keyboard zoom and pointer-drag orbit. Touch checks covered room controls and the palette. State readouts pair text with color, and the renderer releases its graphics context when it falls back to SVG.
- Reduced motion keeps the 2D room and all device controls available. Context loss and unavailable WebGL keep the room usable in the SVG view.
- Browser tests use desktop Edge and emulated touch sizes. Screen-reader conformance, native mobile GPU performance, Firefox and Safari remain unverified. Short browser heap samples can detect large regressions in the exercised paths. A full memory audit would require longer runs and target devices.
- The exhibit uses simulated transport, idealized sensor and contact behavior, and conceptual register values. The course hardware prototype still requires validation of Bluetooth pairing, pin-level behavior, sensor calibration, relay isolation and power. The faculty deliverable demonstrating the real prototype is separate.

Keep V2 stacked on P0 for review. After the P0 changes land on `main`, retarget V2 and rerun the offline regression suite against the resulting base.
