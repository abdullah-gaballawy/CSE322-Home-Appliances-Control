# CSE322 Smart Home

Editable Flutter reconstruction for Android and the TM4C123GH6PM with a paired HC-05. The Dart and Java files were written anew from APK evidence and the supplied firmware. The original APK is preserved separately; this source project has its own package identity.

## Run the controller

Use Flutter 3.50.3 with Dart 3.14.3, a JDK 21 installation, Android SDK Platform 36, Build Tools 36.0.0, Android NDK 28.2.13676358 and Android platform-tools. Use a short writable directory on Windows. Configure `JAVA_HOME`, put Flutter and platform-tools on `PATH`, and set `ANDROID_HOME` to the SDK root. Android Studio can supply the Android SDK. The first build downloads packages, Gradle and Maven artifacts. The project targets Android API 36 and requires API 24 or later.

```sh
cd mobile-app/flutter
flutter doctor -v
flutter pub get
flutter analyze
flutter test
flutter devices
flutter run -d DEVICE_ID
flutter build apk --release
```

Replace `DEVICE_ID` with an Android device ID. Flutter writes `android/local.properties` for the local SDK. On Unix, use `chmod +x android/gradlew` if the ZIP extractor removed executable permissions. The output is `build/app/outputs/flutter-apk/app-release.apk`. Install with `adb install -r build/app/outputs/flutter-apk/app-release.apk` on a device you control, or transfer the delivered APK and open it on Android.

The application ID is `com.example.smart_home_tm4c.reconstructed` so the supplied app and the rebuild can coexist. The release configuration uses the local Android debug signing identity for classroom testing. Configure a private release signing key before distribution. A different developer machine will normally generate a different certificate. An update over a differently signed copy will fail. Uninstalling a copy deletes its local history.

## Try it without hardware

1. Launch the app. Like the original APK, it opens in **Virtual TM4C123 Mode (Testing)** with **Manual** selected. Both relay switches start off. The real C firmware starts in Auto. No phone startup action changes a physical board.
2. Select **Auto**, then tap **Motion: OFF** and **Room: BRIGHT**. The sensor indicators change to DETECTED and DARK. Both conditions must hold for the automatic lamp to turn on.
3. Tap the lit lamp switch. The firmware-compatible override turns it off and selects **Manual**. Toggle motion twice to verify that this persists. Select **Auto** again to restore automatic control. Toggle the **Power Plug** independently.
4. Tap **Limit**, select a whole number from 15–50 °C with the slider and tap **Apply Limit**. At the default 30 °C limit, **Spike °C** triggers an alert. Simulated temperature follows a repeatable 26.5–27.2 °C cycle with 7 °C added for six samples. These values approximate the observed behavior. No simulation commands are sent over Bluetooth.
5. Tap **Door** twice and scroll to the history. An indigo chip icon identifies virtual entries. **Clear** asks for confirmation before deleting saved events. The terminal icon opens the serial log. Use **Send STATUS?** to compare a request with its response. Tap the connection icon in the first card for a board pin reference.
6. Disable **Virtual Hardware Simulator** before using a real module. The virtual board uses the same encoder and parser and never opens a Bluetooth socket.

## Use the HC-05

1. Use the provided firmware in the team's existing Tiva toolchain, including the device header and startup files. This Flutter repository does not replace that toolchain. The board UART1 settings in the C file are 9600 baud, 8 data bits, no parity and 1 stop bit. RFCOMM does not set the module's UART baud rate.
2. Pair in Android Bluetooth Settings first. Use the PIN configured on the module. The original app suggests 1234 or 0000. Pairing and any changes to module configuration are outside the app.
3. Tap **Connect HC-05** and grant Nearby devices on Android 12 or later. Choose the paired address. The picker prioritizes HC-05 names while supporting renamed modules. It does not actively discover, advertise or bond devices.
4. The Android bridge cancels discovery and opens a Classic RFCOMM socket to `00001101-0000-1000-8000-00805F9B34FB`. The app requests `STATUS?` once connected. Confirm all readings before sending a relay command.
5. Check **UART Serial Log** if a field stays unknown. Check module power, pairing, whether another phone owns the connection, baud rate and board firmware. Use the sync icon to request status. Disconnect before selecting another module.
6. Use an isolated low-voltage bench setup to verify outputs. This app and its tests do not establish electrical safety or provide a safety alarm. The app displays the board's alarm and posts an Android local notification when it first reports ALARM:1. ALARM:0 re-arms the next alert; repeated ALARM:1 and temperature updates do not repeat it. Allow notifications on Android 13+ and enable the Temperature alerts channel. Sound, vibration and heads-up presentation are subject to Android settings. Virtual spikes produce a notification explicitly marked TEST. There is no background Bluetooth service; notifications require the running app and incoming board data. This is not a safety-critical alarm.

## Firmware contract

ASCII with a single LF after each request. Received CRs are ignored. The firmware command buffer is 64 bytes including the terminator. A received full status line is longer. The client buffers up to 256 bytes per incoming frame and discards a corrupt frame through its LF.

| Request | Response and effect |
| --- | --- |
| `STATUS?` | One nine-field snapshot as shown below |
| `MODE:AUTO` | `ACK:MODE:AUTO`, then `LAMP:0` or `LAMP:1` only on an output change |
| `MODE:MANUAL` | `ACK:MODE:MANUAL`, retaining the current lamp |
| `LAMP:0` or `LAMP:1` | If previously Auto, `ACK:MODE:MANUAL` first. Then `ACK:LAMP:0` or `ACK:LAMP:1`. Even requesting the existing state enters Manual. |
| `PLUG:0` or `PLUG:1` | Matching `ACK:PLUG` with the value. No mode change. |
| `LIMIT:n` | `ACK:LIMIT:n`. The original UI slider covers 15–50 °C. The encoder accepts signed 32-bit integers. The C parser uses `atoi` without a specified application range. |

```text
MODE:AUTO,LAMP:0,PLUG:0,DOOR:CLOSED,PIR:0,LDR:BRIGHT,TEMP:25.0,LIMIT:30,ALARM:0
```

The board emits `DOOR:OPEN/CLOSED`, `PIR:0/1` and `LDR:DARK/BRIGHT` on startup and changes. In Auto the board alone evaluates darkness AND motion. The physical app waits for lamp reports. It does not mirror the logic by sending lamp commands, which would disable Auto. `TEMP` is sent about once per firmware second. `ALARM:1` or `ALARM:0` is sent on an edge. The comparison uses the unrounded sample strictly above the limit, even when the displayed one-decimal number equals that limit. Changes to the limit affect the next sample. The phone does not invent acknowledgements or assume an alarm from rounded text.

| Board pins | Firmware meaning |
| --- | --- |
| PA2 / PA3 | Active-low lamp and plug relay outputs |
| PA4 | Magnetic switch with pull-up, high means open |
| PC4 / PC5 | High means motion / high means dark for this firmware |
| PE3 | LM35 on AIN0 |
| PB0 / PB1 | UART1 receive from / transmit to the HC-05 |

## Code and local data

- `lib/protocol.dart` contains typed requests, stream framing and atomic validation of status, ACK and sensor frames.
- `lib/virtual_board.dart` holds independent simulated device state. Its test controls never enter the physical transport.
- `lib/home_controller.dart` manages connection sessions, partial reads, timers and the two logs. A missing reply is reported after 3 seconds. For a missing command ACK the client requests status once without retransmitting the command. A silent connection clears stale readings after 6 seconds.
- `lib/board_link.dart` and `android/app/src/main/java/com/example/smart_home_tm4c/MainActivity.java` implement the platform channel. Blocking connect and reads run on worker threads. Writes are serialized. The connection timeout is 15 seconds. The app ignores stale callbacks after session changes.
- `lib/main.dart`, `lib/home_screen.dart` and `lib/dialogs.dart` provide the dashboard and dialogs. `assets/board.json` supplies the pin reference.
- The final C source is in `../../firmware/src/main.c`. The five launcher files are in Android mipmap resources. `test/fixtures/uart.json` is generated from C using host stubs. None of the original executable code is bundled as app logic.

The first door reading establishes a baseline. A change, including one observed on refresh, records the phone's local receipt time. Timestamps are stored as UTC and rendered in phone local time. Android private SharedPreferences retains up to 200 events, newest first, across sessions. The application does not migrate history from the original package. The serial monitor keeps 250 entries in memory, newest first. The app does not run a background Bluetooth service. Android process termination closes the session.

## Reproduce the checks

The release build uses Flutter SDK sources and material_ui. The Android bridge uses Java and the Android SDK directly, without Bluetooth or storage plugins. The Dart suite runs with `flutter test` and needs no hardware or C compiler. To regenerate its captured fixtures, use Python 3.10+ and GCC on the host.

```sh
python tool/firmware_oracle.py --cc gcc
flutter test test/protocol_test.dart
```

The harness uses original function bodies and the temperature alarm block, with stubbed registers, samples and UART output. Its input script defines sensor edges directly. It cannot verify electrical timing, debounce, the ADC, UART transport or relay actuation. 

For a physical acceptance test, check permission denial and grant, pairing and reconnect, the startup snapshot, all four PIR/LDR combinations, manual ON and OFF while in Auto, plug independence, threshold equality, alarm recovery, door transitions, persistence after force-stop and loss of the module mid-command. Compare the monitor with the device UART and measured outputs. No automated test replaces these steps.
