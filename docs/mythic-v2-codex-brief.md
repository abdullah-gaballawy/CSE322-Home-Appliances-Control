# CODEX IMPLEMENTATION BRIEF — MYTHIC V2 PROJECT PHOENIX

You are the technical lead implementing MYTHIC V2 inside `abdullah-gaballawy/CSE322-Home-Appliances-Control`.

**READ FIRST:** `docs/mythic-v2-architecture.md`, `docs/mythic-v2-acceptance-tests.md`, `docs/project-requirements.md`, `docs/bluetooth-protocol.md`, `hardware/pin-mapping.md`.

**Important source:** The actual previously built artifact is `CSE322_MYTHIC_Command_Center.html`, supplied by the owner as a file. It is NOT yet checked into `interactive-demo/index.html`. Before implementation, IMPORT THE EXACT ARTIFACT, do not recreate it from a summary. If the source file is not present in your workspace, report that blocker and do not claim an implemented upgrade; you may still set up test scaffolding.

## Your mission
Take the already functional standalone MYTHIC HTML and incrementally produce a visually exceptional but technically honest, accessible, offline-first engineering Digital Twin. Preserve existing `window.Sim` as the sole authoritative event/state engine, all six official requirements, and existing interactions.

## Execution order
1. Inspect actual MYTHIC HTML DOM, styles, Sim API, event clock and rendering path. Record architecture and a short review of risks.
2. Import as `interactive-demo/index.html` on `feature/mythic-v2-import`; capture screenshots and run basic browser smoke tests before code changes.
3. Add repeatable automated tests, especially lamp OR manual switch, temperature strict-threshold, connection/ack, door timestamp and reset/replay.
4. Implement P1 3D/isometric smart home view (progressive enhancement, original offline assets, 2D fallback, `Sim.subscribe` mirror, events go through `Sim` API); validate tests.
5. Add P2 Firmware X-Ray grounded in exact pin/protocol map; ensure visualized registers are marked conceptual, not live hardware.
6. Add P3 Failure Lab using designed deterministic fault-state extension **without** bypassing `Sim`. Tests must assert no phantom ACK on lost link or lost ACK.
7. Add P4 Presenter Mode, speed/seek/reset controls, coherent story covering all six course requirements, clear educational vs physical distinction.
8. Test offline/no external requests, console, desktop/mobile screenshots, keyboard and reduced motion, 2D fallback, memory/timer leaks and correctness; fix regressions.
9. Produce GitHub PRs per milestone; include test evidence. Do not silently merge or push direct to `main`.

## Design quality target
Apple-like clarity, premium engineering instrumentation, purposeful micro-interactions, subtle cinematic depth, precise typography. The visual result must feel unmistakably upgraded but not at the cost of readability, performance or event correctness. No hollow flashy placeholders.

## Requirements you must not change
Pin map: PA2 lamp relay, PA3 plug relay, PA4 door switch, PE3/AIN0 LM35, HC-05 TX→PB0/U1Rx and RX←PB1/U1Tx. Bluetooth serial: 9600 baud ASCII newline lines, official commands `LAMP:0/1`, `PLUG:0/1`, `LIMIT:<integer>`, `STATUS?`; events `TEMP:...`, `DOOR:OPEN/CLOSED`, `ALARM:0/1`, ACK example `ACK:LAMP:1`. The course does not define `STATUS?` wire reply serialization. Door log timestamps belong to the phone clock. Alarm is strictly > limit. Parallel manual switch means relay OFF does not guarantee the lamp is OFF. This is a simulation; real Bluetooth and mains power integration are outside scope.

## Deliverables
- Improved `interactive-demo/index.html` (must open offline)
- `interactive-demo/README.md` with precise controls, limitations and reproduction steps
- Browser-based acceptance/regression checks and any test runner config, if needed; don't require npm for the **final HTML viewer**
- Before/after screenshot evidence and short performance/accessibility report
- One or more PRs with exact changed files, test results (pass/fail), known limitations and screenshots
- Explicitly state what was actually run and what was not verified.

**Start with P0 and stop at a validated PR, rather than generating one giant unreviewed rewrite.**
