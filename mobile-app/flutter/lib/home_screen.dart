import 'package:material_ui/material_ui.dart';

import 'dialogs.dart';
import 'home_controller.dart';
import 'protocol.dart';

const navy = Color(0xff0f4c81);
const _red = Color(0xffd32f2f);
const _green = Color(0xff388e3c);
const _muted = Colors.black54;

class HomeControlScreen extends StatelessWidget {
  const HomeControlScreen({super.key, required this.controller});
  final HomeController controller;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: controller,
    builder: (context, _) {
      final c = controller;
      return Scaffold(
        appBar: AppBar(
          title: const FittedBox(
            fit: BoxFit.scaleDown,
            child: Text('Home Appliances Control'),
          ),
          actions: [
            IconButton(
              tooltip: 'UART Serial Log',
              onPressed: () => showSerial(context, c),
              icon: const Icon(Icons.terminal),
            ),
            IconButton(
              tooltip: 'Refresh Status (STATUS?)',
              onPressed: c.active ? () => c.send(Command.status) : null,
              icon: const Icon(Icons.sync),
              disabledColor: Colors.white54,
            ),
          ],
        ),
        body: SafeArea(
          child: Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 650),
              child: SingleChildScrollView(
                key: const PageStorageKey('home'),
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  spacing: 12,
                  children: [
                    _connection(context),
                    if (c.readings.alarm == true) _alarm(),
                    _lighting(),
                    _appliances(),
                    _temperature(context),
                    _door(context),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    },
  );

  Widget _connection(BuildContext context) {
    final c = controller;
    final pending = c.state == LinkState.connecting;
    final title = switch (c.state) {
      LinkState.offline => 'Disconnected',
      LinkState.connecting => 'Connecting to HC-05...',
      LinkState.connected => 'Connected: ${c.deviceName}',
      LinkState.virtual => 'Virtual TM4C123 Mode (Testing)',
    };
    final subtitle = switch (c.state) {
      LinkState.offline => 'Tap Connect HC-05 when ready',
      LinkState.connecting => c.deviceName,
      LinkState.connected => 'Bluetooth Classic @ 9600 baud',
      LinkState.virtual => 'Simulating Base + PIR/LDR @ 9600 baud',
    };
    final color = c.virtual
        ? Colors.indigo
        : c.active
        ? _green
        : _red;
    final identity = Row(
      children: [
        InkWell(
          onTap: () => showBoard(context),
          child: CircleAvatar(
            backgroundColor: color.withValues(alpha: .24),
            child: Icon(
              c.virtual
                  ? Icons.memory
                  : c.active
                  ? Icons.bluetooth_connected
                  : Icons.bluetooth,
              color: color,
            ),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.bold,
                ),
              ),
              Text(
                subtitle,
                style: const TextStyle(fontSize: 12, color: _muted),
              ),
            ],
          ),
        ),
      ],
    );
    final connect = FilledButton.tonal(
      onPressed: c.state == LinkState.offline
          ? () => pickDevice(context, c)
          : c.disconnect,
      child: Text(
        pending
            ? 'Cancel'
            : c.active
            ? 'Disconnect'
            : 'Connect HC-05',
      ),
    );
    return _Panel(
      children: [
        if (c.virtual)
          identity
        else
          LayoutBuilder(
            builder: (context, box) => box.maxWidth < 305
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [identity, connect],
                  )
                : Row(
                    children: [
                      Expanded(child: identity),
                      connect,
                    ],
                  ),
          ),
        if (c.issue != null || c.replyIssue != null)
          Text((c.issue ?? c.replyIssue)!, style: const TextStyle(color: _red)),
        const Divider(height: 20),
        Row(
          children: [
            const Expanded(
              child: Text(
                'Virtual Hardware Simulator',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
              ),
            ),
            Switch(
              key: const Key('virtual'),
              value: c.virtual,
              onChanged: pending || c.state == LinkState.connected
                  ? null
                  : (v) => v ? c.startVirtual() : c.disconnect(),
            ),
          ],
        ),
        if (c.simulator case final board?) ...[
          const SizedBox(height: 6),
          Row(
            spacing: 6,
            children: [
              _sim('Door', Icons.sensor_door_outlined, board.toggleDoor),
              _sim('Spike °C', Icons.local_fire_department, board.spike),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            spacing: 6,
            children: [
              _sim(
                'Motion: ${c.readings.motion == true ? "ON" : "OFF"}',
                Icons.directions_walk,
                board.toggleMotion,
              ),
              _sim(
                'Room: ${c.readings.dark == true ? "DARK" : "BRIGHT"}',
                c.readings.dark == true ? Icons.dark_mode : Icons.wb_sunny,
                board.toggleDark,
              ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _sim(String label, IconData icon, VoidCallback onTap) => Expanded(
    child: OutlinedButton.icon(
      style: OutlinedButton.styleFrom(
        padding: const EdgeInsets.symmetric(horizontal: 4),
      ),
      onPressed: onTap,
      icon: Icon(icon, size: 16),
      label: Text(label, style: const TextStyle(fontSize: 12)),
    ),
  );

  Widget _lighting() {
    final c = controller;
    final r = c.readings;
    const title = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.auto_awesome, color: navy, size: 22),
        SizedBox(width: 8),
        Text(
          'Smart Lighting Control',
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
        ),
      ],
    );
    final modes = SegmentedButton<LampMode>(
      segments: const [
        ButtonSegment(
          value: LampMode.manual,
          label: Text('Manual'),
          icon: Icon(Icons.touch_app, size: 16),
        ),
        ButtonSegment(
          value: LampMode.auto,
          label: Text('Auto'),
          icon: Icon(Icons.hdr_auto, size: 16),
        ),
      ],
      style: SegmentedButton.styleFrom(
        textStyle: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500),
      ),
      emptySelectionAllowed: true,
      selected: {?r.mode},
      onSelectionChanged: !c.active
          ? null
          : (values) {
              if (values.isNotEmpty) {
                c.send(
                  values.first == LampMode.auto ? Command.auto : Command.manual,
                );
              }
            },
    );
    return _Panel(
      children: [
        LayoutBuilder(
          builder: (context, box) {
            final scale = MediaQuery.textScalerOf(context).scale(1);
            if (box.maxWidth >= 398 * scale) {
              return Row(
                children: [
                  const Expanded(
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: FittedBox(fit: BoxFit.scaleDown, child: title),
                    ),
                  ),
                  modes,
                ],
              );
            }
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Align(
                  alignment: Alignment.centerLeft,
                  child: FittedBox(fit: BoxFit.scaleDown, child: title),
                ),
                const SizedBox(height: 6),
                modes,
              ],
            );
          },
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: _sensor(
                'PIR Motion (PC4)',
                Icons.directions_walk,
                r.motion,
                'DETECTED',
                'NO MOTION',
                Colors.deepOrange,
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _sensor(
                'LDR Light (PC5)',
                r.dark == true ? Icons.nights_stay : Icons.wb_sunny,
                r.dark,
                'DARK',
                'BRIGHT',
                Colors.indigo,
              ),
            ),
          ],
        ),
        if (r.mode == LampMode.auto) ...[
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 10),
            decoration: BoxDecoration(
              color: Colors.blue.shade50,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Text(
              'Auto Rule: Lamp turns ON only when DARK AND MOTION (${r.lamp == true ? "ACTIVE -> LAMP ON" : "WAITING"})',
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: Colors.blue.shade900,
              ),
            ),
          ),
        ],
      ],
    );
  }

  Widget _sensor(
    String label,
    IconData icon,
    bool? value,
    String yes,
    String no,
    Color color,
  ) {
    final active = value == true;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: active ? color.withValues(alpha: .1) : Colors.grey.shade100,
        border: Border.all(
          color: active ? color.withValues(alpha: .45) : Colors.grey.shade300,
        ),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        children: [
          Icon(icon, size: 20, color: active ? color : Colors.grey.shade600),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: const TextStyle(color: _muted, fontSize: 11),
                ),
                Text(
                  value == null
                      ? 'WAITING'
                      : active
                      ? yes
                      : no,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.bold,
                    color: active ? color : Colors.grey.shade900,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _appliances() {
    final c = controller;
    final r = c.readings;
    Widget appliance(
      String label,
      IconData icon,
      Color color,
      bool? on,
      String pin,
      Command Function(bool) command,
    ) {
      return Expanded(
        child: _Panel(
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Flexible(
                  child: FittedBox(
                    child: Icon(
                      icon,
                      color: on == true ? color : Colors.grey,
                      size: 28,
                    ),
                  ),
                ),
                Switch(
                  key: Key(label),
                  value: on ?? false,
                  activeThumbColor: color,
                  activeTrackColor: color.withValues(alpha: .5),
                  onChanged: c.active && on != null
                      ? (v) => c.send(command(v))
                      : null,
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              label,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
            ),
            Text(
              '${on == null
                  ? "WAITING"
                  : on
                  ? "ON"
                  : "OFF"} • $pin',
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.bold,
                color: on == true ? color : _muted,
              ),
            ),
          ],
        ),
      );
    }

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 12,
      children: [
        appliance(
          '220 V Lamp',
          Icons.lightbulb,
          Colors.amber.shade800,
          r.lamp,
          r.mode == null
              ? 'PA2'
              : r.mode == LampMode.auto
              ? 'Auto (PC4 & PC5)'
              : 'Manual (PA2)',
          Command.lamp,
        ),
        appliance(
          'Power Plug',
          Icons.power,
          Colors.teal.shade700,
          r.plug,
          'Relay PA3',
          Command.plug,
        ),
      ],
    );
  }

  Widget _temperature(BuildContext context) {
    final c = controller;
    final r = c.readings;
    final color = r.alarm == true ? _red : navy;
    return _Panel(
      inset: 16,
      children: [
        Row(
          children: [
            if (MediaQuery.sizeOf(context).width > 350) ...[
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: r.alarm == true
                      ? Colors.red.shade50
                      : Colors.blue.shade50,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(Icons.thermostat, color: color, size: 34),
              ),
              const SizedBox(width: 16),
            ],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Room Temperature (LM35)',
                    style: TextStyle(fontSize: 13, color: _muted),
                  ),
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      '${r.temperature?.toStringAsFixed(1) ?? "—"} °C',
                      style: TextStyle(
                        fontSize: 30,
                        fontWeight: FontWeight.bold,
                        color: r.alarm == true ? _red : null,
                      ),
                    ),
                  ),
                  Text(
                    'Alert Limit: ${r.limit ?? "—"} °C',
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
            FilledButton.tonalIcon(
              onPressed: c.active ? () => setLimit(context, c) : null,
              icon: const Icon(Icons.tune),
              label: const Text('Limit'),
            ),
          ],
        ),
      ],
    );
  }

  Widget _alarm() {
    final r = controller.readings;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: _red,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Row(
          children: [
            const Icon(
              Icons.warning_amber_rounded,
              color: Colors.white,
              size: 30,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'HIGH TEMPERATURE ALERT!',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.bold,
                      color: Colors.white,
                    ),
                  ),
                  Text(
                    'Room temperature (${r.temperature?.toStringAsFixed(1) ?? "—"} °C) exceeded limit (${r.limit ?? "—"} °C).',
                    style: const TextStyle(color: Colors.white, fontSize: 13),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _door(BuildContext context) {
    final c = controller;
    final open = c.readings.open;
    final color = open == null
        ? _muted
        : open
        ? Colors.orange.shade800
        : _green;
    return _Panel(
      inset: 16,
      children: [
        Row(
          children: [
            Icon(Icons.door_front_door, size: 32, color: color),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Magnetic Door Sensor (PA4)',
                    style: TextStyle(fontSize: 13, color: _muted),
                  ),
                  Text(
                    open == null
                        ? 'WAITING'
                        : open
                        ? 'Door is OPEN'
                        : 'Door is CLOSED',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.bold,
                      color: color,
                    ),
                  ),
                ],
              ),
            ),
            Tooltip(
              message: 'Clear door history',
              child: TextButton.icon(
                onPressed: c.history.isEmpty
                    ? null
                    : () => clearDoors(context, c),
                icon: const Icon(Icons.delete_outline),
                label: const Text('Clear'),
              ),
            ),
          ],
        ),
        const Divider(height: 24),
        const Text(
          'Door Activity History (Phone Timestamp)',
          style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold),
        ),
        if (c.storageIssue != null)
          Text(c.storageIssue!, style: const TextStyle(color: _red)),
        const SizedBox(height: 8),
        SizedBox(
          height: 180,
          child: c.history.isEmpty
              ? const Center(
                  child: Text(
                    'No door events recorded yet.',
                    style: TextStyle(color: _muted),
                  ),
                )
              : ListView.separated(
                  primary: false,
                  itemCount: c.history.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (context, i) {
                    final e = c.history[i];
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: Row(
                        children: [
                          Icon(
                            e.open ? Icons.lock_open : Icons.lock,
                            size: 20,
                            color: e.open ? Colors.orange.shade800 : _green,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Wrap(
                              alignment: WrapAlignment.spaceBetween,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              spacing: 6,
                              children: [
                                Text(
                                  e.open ? 'DOOR OPEN' : 'DOOR CLOSED',
                                  style: const TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                if (e.virtual)
                                  const Tooltip(
                                    message: 'Virtual event',
                                    child: Icon(
                                      Icons.memory,
                                      size: 15,
                                      color: Colors.indigo,
                                    ),
                                  ),
                                Text(
                                  timestamp(e.time),
                                  style: const TextStyle(
                                    fontFamily: 'monospace',
                                    fontSize: 12,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _Panel extends StatelessWidget {
  const _Panel({required this.children, this.inset = 14});
  final List<Widget> children;
  final double inset;
  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: EdgeInsets.all(inset),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    ),
  );
}
