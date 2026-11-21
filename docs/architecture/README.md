# System architecture

```text
Mobile app
  <-- Bluetooth Classic / HC-05 / ASCII 9600 baud -->
TM4C123 UART1 PB0/PB1
  |-- GPIO PA2 --> lamp relay --> lamp/manual switch function
  |-- GPIO PA3 --> plug relay --> power socket
  |-- GPIO PA4 <-- magnetic door switch
  |-- ADC  PE3 <-- LM35 analog output
```

LaunchPad USB power; external 5V supply for the specified modules; shared ground on low-voltage side.

This is a **logical functional diagram**. It does not represent a safe physical 220V installation.

The manual lamp switch and relay contacts are **parallel**. Therefore the lamp can be lit with the relay disabled if the manual switch is closed.
