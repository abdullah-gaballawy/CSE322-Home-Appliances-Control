# System architecture

The Android controller sends newline-delimited text through Bluetooth Classic to the HC-05. The module bridges the serial link to UART1 on the LaunchPad. The TM4C123 collects door, motion and light inputs through GPIO and samples the LM35 through ADC0. GPIO outputs control the lamp and socket relay channels. The SysTick interrupt maintains a millisecond counter for delays, debouncing and periodic temperature measurements. Door events are timestamped by the Android phone. The manual wall switch operates independently of the lamp relay state.

See the [full wiring diagram](../../hardware/diagrams/Smart_Home_Wiring_Complete.pdf) and [report](../report/Smart_Home_Engineering_Report.pdf) for the architecture and main-program flowcharts.
