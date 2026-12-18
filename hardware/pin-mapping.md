# LaunchPad pin mapping

| Component | Module signal | TM4C123 pin | Direction / active state |
|---|---|---|---|
| Lamp relay | IN1 | PA2 | Output, active-low |
| Plug relay | IN2 | PA3 | Output, active-low |
| Magnetic door switch | Contact | PA4 | Input with internal pull-up; LOW closed |
| LM35 | OUT | PE3 / AIN0 | Analog input |
| HC-05 | TXD | PB0 / U1RX | UART receive |
| HC-05 | RXD | PB1 / U1TX | UART transmit |
| PIR | OUT | PC4 | Input; HIGH motion |
| LDR module | DO | PC5 | Input; HIGH dark in final firmware |

The contact's second wire goes to common low-voltage ground. Confirm the physical module pin labels and logic-voltage compatibility before connection. See [complete wiring PDF](diagrams/Smart_Home_Wiring_Complete.pdf).
