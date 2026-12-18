# Smart Home — Home Appliances Control

**CSE322 / CSE411s · Fall 2026 · Faculty of Engineering, Ain Shams University**

An embedded home-appliance controller built around the Tiva C TM4C123GH6PM LaunchPad. The Android app exchanges commands, relay states, temperature and door events through an HC-05 Bluetooth Classic link. A PIR motion sensor and an LDR module extend the base requirements with automatic lighting.

![Complete wiring diagram](hardware/diagrams/Smart_Home_Wiring_Complete.png)

## Project deliverables

| Deliverable | Location |
|---|---|
| Technical report | [Smart_Home_Engineering_Report.pdf](docs/report/Smart_Home_Engineering_Report.pdf) |
| Final embedded C firmware | [firmware/src/main.c](firmware/src/main.c) |
| Android application | [Original APK and installation](mobile-app/README.md) |
| Editable Flutter project | [mobile-app/flutter](mobile-app/flutter/) |
| Hardware and connection diagrams | [Complete wiring PDF](hardware/diagrams/Smart_Home_Wiring_Complete.pdf) · [Pin mapping](hardware/pin-mapping.md) |
| Maquette photographs | [hardware/photos](hardware/photos/) |
| Project demonstration | [Google Drive folder](https://drive.google.com/drive/folders/10W4H6WyWrKPGD2rnA7UsaC-kctTIzkHy) |
| Optional browser simulator | [interactive-demo/index.html](interactive-demo/index.html) |
| Team contributions | [docs/team-contributions.md](docs/team-contributions.md) |

## Functionality

- Bluetooth control of the lamp and socket; an independent wall switch also operates the lamp.
- LM35 measurements refreshed approximately every second; configurable temperature alarm.
- Magnetic door contact and phone-timestamped door history.
- Automatic lamp control when darkness and motion are both detected; manual app commands override the automatic mode.

## Get the project files

Clone the repository or download its source ZIP. From the extracted repository root, run:

```sh
python mobile-app/apk/assemble.py
python tools/build_submission.py
```

The first command restores the original signed `mobile-app/apk/app-release.apk` byte for byte and checks its SHA-256. The second creates `dist/Smart_Home_Project_Files.zip` containing firmware, Flutter source, APK, report and hardware documentation. To include the actual five-minute live prototype video in the submission archive, use `--demo path/to/demo.mp4`. The linked Drive folder is the location for the team's final video.

## Build and use

- [Firmware setup (IAR / TM4C123)](firmware/README.md)
- [Android APK and Flutter build](mobile-app/README.md)
- [Bluetooth protocol](docs/bluetooth-protocol.md)
- [Hardware connections and electrical safety](hardware/power-and-safety.md)
- [Validation and physical acceptance checklist](tests/README.md)

The source archive includes the supplied firmware and the original Android APK. Editable Flutter sources are a compatible reconstruction, with their own Android application ID. The included host tests exercise firmware logic using simulated inputs; the actual board, physical Bluetooth connection, appliances and live video still need final acceptance in the team's laboratory. The browser simulator is an optional teaching tool.

## Team

| Student | ID |
|---|---|
| Mina Kerolos Sobhy | 2300635 |
| Abdullah Mahmoud Hamed | 2300187 |
| Abdelrahman Khaled Abdelaziz | 2300415 |
| Omar eldeeb Abdalawal Ibrahim | 2300357 |
| Youssef Ehab Fathallah | 2300667 |
| Anas Mohamed Fawzy | 2300074 |
