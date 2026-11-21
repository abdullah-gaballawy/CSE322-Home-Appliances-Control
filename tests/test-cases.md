# Acceptance test plan (to execute)

| ID | Scenario | Expected result |
|---|---|---|
| T01 | App sends LAMP:1 / LAMP:0 | Lamp relay follows command and acknowledges |
| T02 | Manual lamp switch is closed while relay is open | Lamp can remain ON due to parallel contacts |
| T03 | App sends PLUG:0 | Plug socket has no power |
| T04 | Door changes state | Correct DOOR:OPEN / DOOR:CLOSED message |
| T05 | App receives a door event | Phone-time timestamp appears in history |
| T06 | Room temperature changes | TEMP value refreshed once per second |
| T07 | Temperature becomes strictly above limit | ALARM:1 |
| T08 | Temperature returns to <= limit | ALARM:0 |
| T09 | App sends STATUS? | Current lamp, plug, door, temperature, alarm state received (format to be confirmed) |
| T10 | Bluetooth disconnected | App does not falsely claim command acknowledgements (proposed safety behavior) |

Tests are plans, not executed results. Real mains verification requires qualified personnel.
