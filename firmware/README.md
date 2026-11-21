# Firmware

Target: **TM4C123GH6PM LaunchPad**. Current team toolchain: **IAR Embedded Workbench for Arm** on the teammate's Windows laptop with physical Tiva C access. Use Embedded C.

**Status:** repository skeleton only. Firmware has **NOT** yet been compiled, flashed or verified on hardware.

## First hardware checkpoint (M01)
1. Confirm the LaunchPad is detected by the teammate's Windows laptop and the debugger/power connection works.
2. Open IAR and confirm the installed edition, target device support, and working debugger/flash configuration for the TM4C123GH6PM.
3. Create a minimal project in `firmware/project/` (if project files require absolute machine paths, document setup and keep them portable).
4. Compile and flash an **onboard LED Blink** to the actual LaunchPad (no extra hardware necessary).
5. Report exact board model, IAR version, build/flash outcome, LED observed behavior, and any errors.
6. Commit only source/project settings and evidence; do **not** commit compiler output or local secrets/licenses.

## Subsequent firmware modules (not yet implemented)
- GPIO output PA2 lamp relay; PA3 plug relay
- GPIO input PA4 magnetic door switch
- ADC PE3/AIN0 LM35 temperature
- UART1 PB0 (U1Rx), PB1 (U1Tx) for HC-05, 9600 baud
- Newline-delimited ASCII protocol parser, status, alarm and events

The course PDF does **not** define the precise serialized reply to `STATUS?`. Decide and document a proposed format before integration; do not mark it as an official format.

IAR project files belong under `project/`; C source under `src/`, public headers under `include/`. Keep build outputs out of Git. See [protocol](../docs/bluetooth-protocol.md) and [pin map](../hardware/pin-mapping.md).
