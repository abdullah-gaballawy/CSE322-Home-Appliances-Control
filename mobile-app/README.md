# Android application

## Original supplied APK

Download the repository and run this from its root (Python 3.10+):

```sh
python mobile-app/apk/assemble.py
```

The script verifies each stored segment and restores the exact original signed file at `mobile-app/apk/app-release.apk`. The [SHA-256 manifest](apk/manifest.json) records its original checksum. Transfer the resulting APK to an Android device you control or use Android platform-tools to install it. The segmented representation accommodates the repository upload path's per-request file size constraint.

Pair the HC-05 first in Android settings, disable the Virtual Hardware Simulator, connect to the paired device and request status. Use the original APK for the prototype demonstration.

## Editable project

[flutter/](flutter/) contains the reconstructed Flutter/Dart and native Android Java sources, Gradle configuration, resources and tests. It uses a separate Android application ID. This editable project is compatible with the firmware's text protocol, including manual override. See its [build instructions](flutter/README.md). Prior emulator/build checks were performed on that reconstructed project; physical Bluetooth and appliance integration require hardware acceptance.
