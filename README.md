# CSE322 — Home Appliances Control

**Fall 2026 · TM4C123GH6PM (Tiva C LaunchPad) · Embedded C · Bluetooth Classic**

## Overview

This university embedded-systems project controls and monitors home appliances through a mobile application, an HC-05 Bluetooth module, and the TM4C123GH6PM LaunchPad.

**Official source of truth:** `CSE322-CSE411s Project Description.pdf` (course handout). The files under `docs/` summarize its requirements; consult the original PDF if anything is unclear.

## Required features

1. Bluetooth lamp relay control; the manual switch continues to work because relay contacts are in parallel with it.
2. Power socket relay control; relay OFF means socket de-energized.
3. Magnetic door switch OPEN/CLOSED display.
4. LM35 temperature reporting every second.
5. Whole-number temperature limit and alert **above** the limit.
6. Door opening/closing history with timestamps from the **phone clock**.

## Repository layout

- `firmware/` — Embedded C, TM4C123 firmware and IAR Embedded Workbench project (planned; IAR is installed on the hardware owner's PC).
- `mobile-app/` — Android application and Bluetooth client (planned).
- `interactive-demo/` — Offline HTML educational simulation; **not** a hardware controller.
- `hardware/` — Component checklist, fixed pin map and electrical safety guidance.
- `docs/` — Requirements, architecture, protocol, report and demo preparation.
- `tests/` — Test cases, future unit tests and integration evidence.
- `.github/` — GitHub issue templates and eventual CI workflows.

## Current status

- [x] TM4C123GH6PM LaunchPad available
- [ ] Additional project hardware purchased
- [ ] Development toolchain configured
- [ ] On-board LED blink validated on hardware
- [ ] GPIO / ADC / UART firmware implemented
- [ ] Mobile app implemented
- [ ] Full physical prototype verified
- [ ] Technical report and five-minute demonstration video submitted

See [implementation plan](docs/implementation-plan.md).

## Safety

**220V AC is hazardous.** Never connect mains voltage to a breadboard or directly to the microcontroller. Qualified personnel must verify mains-side wiring, isolation, enclosures, protective devices and component ratings before energizing. Simulations are not electrical safety validation.

## Submission

The course calls for one compressed package by the end of Week 13 containing firmware source, mobile app project, a five-minute real-prototype demo video, and a PDF technical report with contributions, flowcharts, component/wiring diagrams, photos and problems/solutions.
