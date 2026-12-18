# Embedded firmware

The final firmware is [src/main.c](src/main.c), the supplied Smart_Home_SysTick.c source. It uses direct TM4C123GH6PM peripheral register access.

## IAR build
1. Use the course's existing IAR Embedded Workbench for ARM project targeting TM4C123GH6PM.
2. Include `tm4c123gh6pm.h`, the correct device startup/vector table, linker configuration and C runtime from the installed device support package.
3. Compile the source using the project's normal toolchain configuration. The final program expects a 16 MHz system clock. Its UART1 divisors and SysTick reload are based on that clock.
4. Ensure the SysTick exception vector points to `SysTick_Handler` and interrupts are enabled. Enable floating-point formatting for the C library's `snprintf` if required by the project configuration.
5. Download to the LaunchPad using the supported debugger. Verify low-voltage signals before connecting loads.

The team-specific IAR workspace, project and device support package are not included. The host test is not a target build.

## Runtime
- 16 MHz system clock; 1 ms SysTick interrupt; wrap-safe unsigned interval calculation.
- UART1 on PB0/PB1: 9600 baud, 8-N-1.
- ADC0 sample sequencer 3 on PE3/AIN0 for LM35.
- Lamp and plug relays are active-low. Default lamp mode is Auto; default temperature limit is 30 °C.
- Door changes are debounced for 30 ms, PIR/LDR changes for 20 ms.
- Auto means dark AND motion. A LAMP command switches to Manual; MODE:AUTO resumes sensor-based control.

See [protocol](../docs/bluetooth-protocol.md), [pin map](../hardware/pin-mapping.md) and [tests](../tests/README.md).
