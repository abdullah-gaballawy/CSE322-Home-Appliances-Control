# MYTHIC V2 — Project Phoenix | Technical Design

**Status:** engineering proposal; NOT yet implemented. **Owner:** UI/UX + simulation team. **Scope:** `interactive-demo/` only. **No real hardware communication in this release.**

## Starting point (inspected)
The existing MYTHIC HTML is a ~290 KB standalone document, currently provided as `CSE322_MYTHIC_Command_Center.html` in conversation artifacts, **not yet committed to `interactive-demo/index.html`**. It contains a centralized `window.Sim` simulation engine; state subscription is via `Sim.subscribe(listener)`, user actions include `send`, `toggleLamp`, `togglePlug`, `toggleDoor`, `toggleManual`, `setTemperature`, scenario controls, etc. It already has architecture, twin room, protocol consoles, mobile mock, a scenario player, command center and a guided tour. **Upgrade in place, not a rewrite.**

## Non-negotiable principles
- **One source of truth.** Keep `Sim` authoritative. All 2D/3D, telemetry, graphs and timeline are projections of the same state/events. New actions must go through the existing simulation actions, not separately mutate DOM/state.
- **Simulation ≠ physical truth.** Mark all emulated signals, register displays, tests, and telemetry SIMULATED, not connected to an actual board.
- **Course correctness.** Official pin map: PA2 lamp relay, PA3 plug relay, PA4 door switch, PE3/AIN0 LM35, PB0/U1Rx and PB1/U1Tx HC-05. ASCII newline lines at 9600 baud; exact status-reply serialization unspecified. Door event timestamps on mobile/phone clock. Alarm strictly when temperature > limit; clear at/below. Lamp actually illuminated when **manual switch OR lamp relay** is closed. No 220V electrical wiring tutorial.
- **Baseline survives.** Keep current offline HTML usable; avoid CDN or paid dependencies; progressive enhancement for fancy visuals; provide 2D fallback for browsers/devices without WebGL. 3D art must be original, local and optimized.
- **Scope discipline.** No real Bluetooth control (Web Bluetooth does not provide generic HC-05 Classic SPP transport). A real hardware bridge is future work behind a separate security and electrical safety review.

## Release increments

### P0 — Baseline, audit and regression protection
1. Import the supplied MYTHIC HTML to `interactive-demo/index.html` on a feature branch (use the user-owned artifact, not an invented recreation).
2. Preserve original as a commit, then add repeatable smoke and protocol checks, plus screenshot baselines for desktop (1440×900) and mobile (390×844).
3. Record existing known issues separately; test before changing core logic.
4. Add an unobtrusive SIMULATION indicator to any view that could be mistaken for live hardware.

### P1 — Premium visual system and 3D Twin
- Responsive full-bleed cinematic hero: disciplined type hierarchy, lighting, depth and animation.
- Interactive low-poly/isometric 3D home (original geometry) showing door state, lamp illumination, manual-switch override and plug power. Pointer/keyboard controls and clear interactive hotspots.
- 2D SVG twin remains immediately accessible; if 3D fails or `prefers-reduced-motion` is set, fall back gracefully.
- Target: no critical CLS, no content clipped at 390px; controls keyboard and touch accessible.
- 3D must **read** `Sim.state`, e.g. `actualLamp`, `doorOpen`, `plugPowered`; user input must call Sim actions.

### P2 — Firmware X-Ray
- Visual educational sequence: app → HC-05 → UART1 PB0/PB1 → parser → GPIO PA2/PA3, ADC PE3 → TEMP, door PA4 → DOOR messages.
- Play, pause, step, replay linked to simulation clock/event timeline.
- Register illustrations must be marked **conceptual** unless validated against exact TM4C123 register values and firmware build. Never claim instruction-by-instruction execution or true live register sampling.

### P3 — Failure Lab
- Deterministic, resettable simulations for: disconnected link, command dropped, ACK lost, duplicate command, delayed temperature report, button bounce/debounce illustration, and reconnect.
- Differentiate `sent`, `delivered`, `applied`, `acknowledged`, `stale` where meaningful.
- Add a `faultEngine` adapter using explicit simulation events; do not duplicate or bypass the centralized state machine. Faults must be scoped, cancellable, and compatible with pause/resume/seek. Before implementing, document any needed `Sim` API extension.

### P4 — Professor Mode + evidence
- Presenter-friendly tour (4–6 minute manually controlled storyline) that demonstrates each of the six requirements.
- Short overlay explainers; focus cues and a persistent progress rail.
- Resettable, repeatable demo with replayable trace and exportable **simulation-only** JSON.
- Last slide clearly lists which behaviors have **not** been validated on physical hardware.

## Design tokens / interaction quality
Near-black/navy canvas, cyan for data, violet for MCU, amber for actuation, green for healthy, red strictly for alarms/hazards. Prefer semantic use of colors over decoration. Polished transitions 160–450 ms, frame-budgeted motion, accessible contrast, font size >= 14px for primary explanatory text, no critical detail conveyed by color alone. Honor reduced motion, keyboard, touch, and low-end hardware fallback.

## Proposed architecture
```
Sim (single owner: state, event clock, messages, scenarios)
  ├─ Sim.subscribe → 3D/2D home renderer
  ├─ Sim.subscribe → architecture/firmware X-Ray
  ├─ Sim.subscribe → mobile/dashboard/telemetry
  ├─ Sim.subscribe → timeline + professor mode
  └─ optional fault adapter → defined Sim actions/events (requires design review)
```

Keep module boundaries even if final deliverable must remain a single offline HTML. No implicit additional timers for physical sensor state outside `Sim`; rendering frames may have their own RAF loop but cannot advance simulation time.

## Recommended development sequence and PR checkpoints
1. **PR-A P0 import + smoke baseline** — zero behavior regressions.
2. **PR-B P1 interactive 3D** — 2D fallback and semantics demonstrated.
3. **PR-C P2 firmware visualizer** — documentation/physics correctness.
4. **PR-D P3 fault injection** — deterministic fault tests.
5. **PR-E P4 presentation polish** — walkthrough and accessibility.

Do not merge a large one-shot rewrite. For each PR attach screenshots, test command/output, changed-files summary and known limitations.

## Out of scope for V2
Live relay control; physical 220V power switching; iPhone HC-05 SPP support; collecting real personal information; invented features of the official project. Actual hardware integration belongs to a separate, permissioned future milestone.
