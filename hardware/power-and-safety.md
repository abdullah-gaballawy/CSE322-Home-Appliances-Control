# Power and safety

Use the course-specified separate external regulated 5 V supply for the supported relay and sensor breakout modules and USB for the LaunchPad. The low-voltage modules share the LaunchPad ground; check each module's voltage requirements and output level before connection to the 3.3 V MCU.

The lamp and socket circuit involves mains voltage. Treat the wiring diagram as an engineering record, not a certification of the physical enclosure or its wiring. Keep the mains circuit isolated and enclosed, and have qualified laboratory personnel inspect the setup before energizing it. Disconnect power before making changes. Perform initial functional tests using isolated low-voltage loads.

The app reports the controller's relay state; the independent wall switch may leave the lamp illuminated while the lamp relay is off.
