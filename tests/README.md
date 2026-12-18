# Validation

Host-side C logic tests use simulated GPIO register values, temperature samples and UART output to exercise the actual firmware's functions. The generated UART fixture is used by the Flutter protocol tests.

From the repository root:
```sh
python tests/firmware-unit/check_firmware.py
```

This requires Python 3.10+ and GCC. It compares freshly generated firmware UART responses to the checked-in fixture and checks the SysTick reload, rollover, all four lighting combinations and manual override. Flutter unit tests can be run from `mobile-app/flutter` with `flutter pub get` and `flutter test`.

See [acceptance tests](test-cases.md) for physical checks. Host software tests do not establish physical sensor accuracy, electrical safety or real Bluetooth integration.
