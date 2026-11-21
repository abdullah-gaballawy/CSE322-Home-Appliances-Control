# Implementation plan / gates

## Current team setup
- Tiva C LaunchPad **and IAR Embedded Workbench for Arm** are on a teammate's Windows PC.
- Other required hardware is not yet purchased.
- The team collaborates in parallel via Discord and this shared GitHub repo.
- Parallel tasks must use separate branches and pull requests. A GitHub invitation is not sufficient until the collaborator accepts it.

## M01 — Repo foundation and board bring-up
- [x] GitHub repository created
- [x] README initialized
- [x] Project scaffolding and requirements documentation committed
- [x] Toolchain plan revised to match actual **IAR** ownership
- [ ] Teammates accept invitations and can access the repo
- [ ] IAR installation, TM4C device/debugger configuration verified on hardware owner's PC
- [ ] LaunchPad identified by host and power LED verified
- [ ] Onboard LED Blink compiled, flashed and observed on the actual board
- [ ] Bring-up evidence recorded in `docs/` (date, tool versions, result)

## Independent software work while hardware is limited
- [ ] Build **simulation-only** command/telemetry demonstration using official newline-delimited protocol
- [ ] Draft mobile app UI states, including disconnected/pending/acknowledged status
- [ ] Review and agree proposed STATUS? serialization before actual integration
- [ ] Use `interactive-demo/` for standalone HTML visualizations

## M02 — Isolated low-voltage firmware tests
- [ ] GPIO: relay control logic and door input
- [ ] UART1: newline-delimited ASCII parser, 9600 baud
- [ ] ADC: LM35 sample conversion and 1-second reporting
- [ ] Host-side unit tests for pure parser / state logic

## M03 — Hardware + integration
- [ ] Acquire and verify external components
- [ ] Wire low-voltage devices per official pin map
- [ ] Integrate HC-05 and validate command/acknowledgement behavior
- [ ] Professionally review mains-side safety before use

## M04 — Android mobile client
- [ ] Create Android Studio project, Bluetooth Classic client
- [ ] Implement appliance controls, telemetry, alerts, door history and status
- [ ] Integration tests with actual firmware

## M05 — Final handover
- [ ] Verify all six required behaviors on the real prototype
- [ ] Record five-minute demo video
- [ ] Complete one PDF report with all required sections
- [ ] Package compressed archive by end of Week 13

A checked box must reflect an actually completed action. The HTML simulation does not substitute for hardware validation.
