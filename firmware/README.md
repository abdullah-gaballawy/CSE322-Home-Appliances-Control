# Firmware

Target: **TM4C123GH6PM LaunchPad**. Planned toolchain: Code Composer Studio with compatible TM4C/TivaWare device support, Embedded C.

**Status:** skeleton only. Firmware has NOT been compiled or verified on hardware.

After the toolchain is working, implement modules for:
- GPIO output PA2 lamp relay; PA3 plug relay
- GPIO input PA4 magnetic door switch
- ADC PE3/AIN0 LM35 temperature
- UART1 PB0 (U1Rx), PB1 (U1Tx) for HC-05, 9600 baud
- Newline-delimited ASCII protocol parser, status, alarm and events

Do not invent the precise STATUS? reply frame; the PDF describes requested fields but does not provide the serialized format.

CCS project files will live in `project/`; firmware source in `src/`, public headers in `include/`. Build artifacts must not be committed. See [protocol](../docs/bluetooth-protocol.md) and [pin map](../hardware/pin-mapping.md).
