# CSE322 official requirements — course handout summary

Source: **CSE322-CSE411s Project Description.pdf**, CSE322 Introduction to Embedded Systems, Fall 2026, `Home Appliances Control`.

This is a faithful summary, not a substitute for the original document.

## Team and deadline
- A team of **4–6 members**.
- Submit one compressed file by the **end of Week 13**.

## Functional requirements
1. Mobile app toggles a 220V lamp using relay contacts **in parallel with the existing manual switch**. The manual switch must remain functional. With parallel contacts, relay OFF cannot force the lamp OFF if the manual switch is ON.
2. App toggles a switched power plug. With the plug relay OFF, the socket must have **no power**.
3. App displays door status OPEN/CLOSED from magnetic switch.
4. App displays room temperature from LM35, **refreshed every second**.
5. App sets any whole-number temperature limit; alert above limit, clear at or below limit.
6. App saves and displays every door-opening/closing time using the **phone's clock**.

## Required hardware
TM4C123GH6PM LaunchPad, HC-05, LM35, magnetic door switch and magnet (or pushbutton), 5V two-channel relay module, external 5V supply at least 1A, 220V lamp/manual switch, switched power plug, mounting panel with concealed wires, phone.

## Exact pin map and protocol
See [pin mapping](../hardware/pin-mapping.md) and [Bluetooth protocol](bluetooth-protocol.md).

## Submission
One compressed file containing:
- TM4C123 firmware source and mobile app project
- Five-minute video of all requirements working on the **real prototype**
- One PDF report with individual contributions, main flowcharts, components/wiring diagrams, prototype photographs, and problems encountered/solutions
