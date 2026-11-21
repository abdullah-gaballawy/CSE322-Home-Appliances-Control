# Electrical domains and safety gates

## Low voltage
- TM4C123 LaunchPad runs on its USB power.
- External regulated 5V, at least 1A per course requirements, is intended for external modules.
- A common reference ground is required between the low-voltage module supply and board.
- Check logic-level compatibility between 3.3V TM4C123 signals, HC-05 breakout, and relay control inputs.
- Verify the physical pinout and supply requirements of the purchased LM35 and other devices.

## 220V mains — mandatory safety gate
The course specifies lamp and socket switching using relays. Never place 220V on a breadboard, exposed relay wiring, sensor pins or the LaunchPad. Have a qualified electrician or laboratory supervisor choose and inspect correct ratings, isolation, fusing/protection, earthing, enclosures and wiring before energizing.

No wiring diagrams in this repo constitute instructions to implement unsafe mains connections.

## Simulation
The planned interactive demo is not real wiring validation or evidence of electrical safety.
