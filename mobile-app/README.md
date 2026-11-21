# Mobile application

**Status:** not yet implemented. The Android Studio project will be created under `android/` after the baseline firmware and protocol contract are checked.

Proposed stack: native Android Kotlin, Bluetooth Classic SPP communication with HC-05. Validate permissions and Android OS version against the actual test phone.

Screens / responsibilities:
- Bluetooth connection and truthful connected/acknowledged states
- Lamp relay and plug relay commands
- Door state and door opening/closing event list timestamped using **phone clock**
- Temperature updated from board telemetry once per second
- Whole-number limit setting and alert indicators

The interactive HTML under `interactive-demo/` is educational and does **not** replace the required mobile app.
