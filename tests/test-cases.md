# Acceptance checklist

| Test | Expected behavior |
|---|---|
| Bluetooth connect / refresh | Status snapshot matches actual hardware |
| Lamp command | Relay switches; mode becomes Manual for explicit lamp commands |
| Local switch | Lamp responds independently of relay state |
| Socket command | Socket relay switches independently of lighting mode |
| Temperature | LM35 updates approximately every second |
| Temperature alert | Alarm active only above configured limit |
| Door open/close | Both transitions received and phone timestamps recorded |
| Auto: bright, no motion | Lamp relay off |
| Auto: bright, motion | Lamp relay off |
| Auto: dark, no motion | Lamp relay off |
| Auto: dark, motion | Lamp relay on |
| Manual override and resume Auto | Explicit lamp command selects Manual; Auto resumes current sensor rule |
| Reconnect | Status request refreshes phone state |
| Timing | Verify approximately one-second measurements on actual board |

These are expected behaviors for physical acceptance. Use isolated low-voltage bench testing under appropriate supervision. See [firmware validation](README.md).
