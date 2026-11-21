# Official Bluetooth serial protocol

Transport: **HC-05 → UART1**, **9600 baud**, ASCII text lines, each ending with a newline (`\n`).

## App to board
| Message | Meaning |
|---|---|
| `LAMP:1`, `LAMP:0` | Lamp relay ON/OFF |
| `PLUG:1`, `PLUG:0` | Plug relay ON/OFF |
| `LIMIT:30` | Set whole-number temperature limit to 30 °C (example) |
| `STATUS?` | Request lamp, plug, door, temperature, alarm states |

## Board to app
| Message | Meaning |
|---|---|
| `TEMP:27.5` | Temperature °C, sent every second (example value) |
| `DOOR:OPEN`, `DOOR:CLOSED` | Sent on every door transition |
| `ALARM:1`, `ALARM:0` | Alarm on above limit / off at or below limit |
| `ACK:LAMP:1` | Example acknowledgement echoing the received command |

## Specification boundaries
- The official handout does **not** define the exact serialized response shape to `STATUS?`. Agree a format with the team/course staff before implementing it; label proposals as proposals.
- The handout gives one ACK example: `ACK:LAMP:1`. Other ACK samples are illustrative unless verified.
- The **mobile app** timestamps received door events using the **phone clock**, not a board RTC.
- Retries, unknown-command errors, disconnected behavior and cold-start state are engineering decisions, not official protocol commands.
