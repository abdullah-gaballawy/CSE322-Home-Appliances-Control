# Official TM4C123 pin mapping

The course requires a fixed pin map so teams use the same grading setup.

| Component | Module signal | LaunchPad pin |
|---|---|---|
| Lamp relay | IN | **PA2** |
| Plug relay | IN | **PA3** |
| Magnetic door switch | One wire (other to ground) | **PA4** |
| LM35 | OUT | **PE3 / AIN0** |
| HC-05 | TXD | **PB0 / U1Rx** |
| HC-05 | RXD | **PB1 / U1Tx** |

The LaunchPad is USB-powered. The external regulated 5V (>=1A) supply powers the modules as required by the course handout, with low-voltage ground common to the board. Check every physical breakout's power and 3.3V GPIO compatibility before making connections.

**Never connect 220V to GPIO, a low-voltage breadboard or unprotected logic wiring.**
