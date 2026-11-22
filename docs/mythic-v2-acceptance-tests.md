# MYTHIC V2 — Acceptance and Regression Tests

**Status:** executable checklist, not passed-test results. Run after importing the existing MYTHIC HTML.

## Gate 0: existing features retained
- [ ] Offline double-click opens the standalone HTML; no server, npm or external CDN needed.
- [ ] No uncaught browser JS errors on landing or main user workflows.
- [ ] Original architecture explorer, 2D twin, mobile mock, protocol consoles, scenarios, command palette, and guided tour remain accessible.
- [ ] Every new component reflects the same `window.Sim` state, without a second physics/state clock.
- [ ] Data on mobile and dashboard is labeled as **simulation** until a real hardware connection exists.

## Functional protocol invariants
| Test | Action | Expected |
|---|---|---|
| F01 | Connect and send `LAMP:1` | PA2/relay simulated ON; lamp on; ACK once appropriately delivered |
| F02 | Turn relay OFF while manual switch closed | Physical simulated lamp stays ON via parallel switch |
| F03 | `PLUG:0` | Plug simulated power OFF |
| F04 | Toggle door OPEN then CLOSED | `DOOR:OPEN` and `DOOR:CLOSED` events; app records **phone-side** timestamps |
| F05 | Change room temp 26→34, limit 30 | `ALARM:1` only after temp >30; alarm clears at exactly 30 with `ALARM:0` |
| F06 | Wait one simulated second | TEMP messages refresh at correct simulated cadence (not an arbitrary UI-only timer) |
| F07 | Send `STATUS?` | Show lamp, plug, door, temperature, alarm fields; never claim invented official wire format |
| F08 | Disconnect then command | No false ACK and confirmed state is not silently changed |
| F09 | Reconnect and request status | App state becomes fresh only after simulated status response |
| F10 | Pause/resume/reset current scenario | Deterministic replay, no orphaned tasks |
| F11 | Set 0.5× and 2× | Scenario advances at selected simulation speed without breaking ordering |
| F12 | Navigate away during active animation | No leaked timers or state corruption; return view stays in sync |

## V2 new feature acceptance
- [ ] 3D house and existing 2D view show the same lamp, door, plug and temperature states throughout scenario replay.
- [ ] 3D interactions invoke existing `Sim` actions and never directly force confirmed device states.
- [ ] 3D has visual/manual-switch controls, keyboard alternatives and a 2D fallback when WebGL unavailable.
- [ ] Failure Lab can simulate command dropped / ACK lost / Bluetooth disconnect and identifies pending vs delivered vs confirmed vs stale.
- [ ] Fault runs replay reproducibly with same initial state/seed and can reset completely.
- [ ] Firmware visualizer labels conceptual microcontroller states and shows correct PA2/PA3/PA4/PE3/PB0/PB1.
- [ ] Presenter mode covers all six official functional requirements and explains what is simulated.
- [ ] Exported trace cannot be misconstrued as physical-hardware evidence.

## Visual / accessibility / performance
- [ ] Review desktop 1440×900, laptop 1366×768, mobile 390×844, small mobile 360×740.
- [ ] No horizontal body overflow at these sizes; complex diagrams may scroll in their own labeled panel.
- [ ] Keyboard navigation, visible focus, descriptive controls; touch targets near 44px.
- [ ] Respect `prefers-reduced-motion`, hide only decoration, not meaningful state.
- [ ] 2D fallback visible if 3D/WebGL is unsupported.
- [ ] Record average FPS and memory sampling on actual target browsers; don't claim performance without measurement.

## Safety and truthful status
- [ ] 220V mains shown as conceptual isolated domain; no novice mains assembly tutorial.
- [ ] Current prototype status: LaunchPad + IAR with teammate; remaining hardware not yet acquired/verified.
- [ ] No fake physical readings, true UART register snapshots, or real Bluetooth connection claims.

## Required PR evidence
Actual test commands, browser screenshots, before/after comparison, identified regressions, measured performance numbers when claimed, and any failing cases/limitations.
