# Bluetooth UART protocol

HC-05 / UART1, 9600 baud, 8 data bits, no parity, 1 stop bit. ASCII lines terminated with LF (CR is ignored by the firmware).

| App request | Board response / behavior |
|---|---|
| `STATUS?` | Current mode, lamp, plug, door, PIR, LDR, temperature, limit and alarm |
| `LAMP:1` / `LAMP:0` | If in Auto, `ACK:MODE:MANUAL` first; then matching `ACK:LAMP:1` or `ACK:LAMP:0` |
| `PLUG:1` / `PLUG:0` | Matching `ACK:PLUG:1` or `ACK:PLUG:0` |
| `LIMIT:30` | `ACK:LIMIT:30` (whole-number limit) |
| `MODE:AUTO` | `ACK:MODE:AUTO`; lamp output updated to dark AND motion |
| `MODE:MANUAL` | `ACK:MODE:MANUAL`; previous lamp state retained |

Example snapshot:
```text
MODE:AUTO,LAMP:0,PLUG:0,DOOR:CLOSED,PIR:0,LDR:BRIGHT,TEMP:25.0,LIMIT:30,ALARM:0
```

Unsolicited board messages: `DOOR:OPEN`, `DOOR:CLOSED`, `PIR:0`, `PIR:1`, `LDR:DARK`, `LDR:BRIGHT`, `TEMP:27.5`, `ALARM:1`, `ALARM:0` and `LAMP:0` / `LAMP:1` on automatic output changes. Temperature updates approximately every second. The alarm compares the unrounded temperature with the threshold; equality is not an alarm. Door events are logged using the phone's clock.
