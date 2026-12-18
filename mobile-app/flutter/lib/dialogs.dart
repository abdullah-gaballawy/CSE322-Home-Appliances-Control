import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import 'board_link.dart';
import 'home_controller.dart';
import 'protocol.dart';

Future<void> pickDevice(BuildContext context, HomeController c) async {
  final result = await showDialog<Device>(
    context: context,
    builder: (_) => _Picker(c.link),
  );
  if (context.mounted && result != null) await c.connect(result);
}

class _Picker extends StatefulWidget {
  const _Picker(this.link);
  final BoardLink link;
  @override
  State<_Picker> createState() => _PickerState();
}

class _PickerState extends State<_Picker> with WidgetsBindingObserver {
  List<Device>? devices;
  String? error;
  bool permissions = false, loading = false, launched = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _refresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (launched && state == AppLifecycleState.resumed) {
      launched = false;
      _refresh();
    }
  }

  Future<void> _refresh() async {
    if (loading) return;
    setState(() {
      loading = true;
      error = null;
      permissions = false;
      devices = null;
    });
    try {
      devices = await widget.link.devices();
    } catch (e) {
      error = describeError(e);
      permissions = e is PlatformException && e.code == 'permission';
    }
    if (mounted) {
      setState(() {
        loading = false;
      });
    }
  }

  Future<void> _settings() async {
    try {
      launched = true;
      await widget.link.settings(permissions: permissions);
    } catch (e) {
      launched = false;
      if (mounted) {
        setState(() {
          error = describeError(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    scrollable: true,
    title: const Text('Select Paired HC-05 Module'),
    content: SizedBox(
      width: 380,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (loading) const LinearProgressIndicator(),
          if (error != null)
            Text(
              error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          if (devices?.isEmpty ?? false)
            const Text(
              'Pair HC-05 (PIN: 1234 or 0000) in Android Bluetooth Settings first.',
            ),
          for (final d in devices ?? <Device>[])
            ListTile(
              leading: const Icon(Icons.bluetooth),
              title: Text(d.name),
              subtitle: Text(d.address),
              contentPadding: EdgeInsets.zero,
              onTap: () => Navigator.pop(context, d),
            ),
          const SizedBox(height: 10),
          TextButton.icon(
            onPressed: loading ? null : _settings,
            icon: const Icon(Icons.settings_bluetooth),
            label: Text(
              permissions
                  ? 'Open app permissions'
                  : 'Open Android Bluetooth Settings',
            ),
          ),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      TextButton(
        onPressed: loading ? null : _refresh,
        child: const Text('Refresh'),
      ),
    ],
  );
}

Future<void> setLimit(BuildContext context, HomeController c) async {
  var value = (c.readings.limit ?? 30).clamp(15, 50).toDouble();
  final picked = await showDialog<int>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (context, refresh) => AlertDialog(
        scrollable: true,
        title: const Text('Set Temperature Alert Limit'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '${value.round()} °C',
              style: const TextStyle(
                fontSize: 32,
                color: Color(0xff0f4c81),
                fontWeight: FontWeight.bold,
              ),
            ),
            Slider(
              value: value,
              min: 15,
              max: 50,
              divisions: 35,
              onChanged: (v) => refresh(() => value = v),
            ),
            const SizedBox(height: 8),
            Text(
              c.virtual
                  ? 'Sends LIMIT:<whole number> to the virtual TM4C123.'
                  : 'Sends LIMIT:<whole number> to TM4C123 over Bluetooth.',
              style: const TextStyle(fontSize: 12, color: Colors.black54),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, value.round()),
            child: const Text('Apply Limit'),
          ),
        ],
      ),
    ),
  );
  if (context.mounted && picked != null && c.active) {
    await c.send(Command.limit(picked));
  }
}

Future<void> clearDoors(BuildContext context, HomeController c) async {
  final clear = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Clear door history?'),
      content: const Text(
        'This removes all saved door events from this phone.',
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx, false),
          child: const Text('Cancel'),
        ),
        TextButton(
          onPressed: () => Navigator.pop(ctx, true),
          child: const Text('Clear'),
        ),
      ],
    ),
  );
  if (clear == true) c.clearHistory();
}

Future<void> showSerial(BuildContext context, HomeController c) =>
    showDialog<void>(
      context: context,
      builder: (ctx) => ListenableBuilder(
        listenable: c,
        builder: (context, _) => AlertDialog(
          title: const Text('UART Serial Monitor (9600 baud)'),
          content: Container(
            width: 400,
            height: 300,
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: const Color(0xff202022),
              borderRadius: BorderRadius.circular(8),
            ),
            child: ListView.builder(
              itemCount: c.serial.length,
              itemBuilder: (context, i) => Text(
                c.serial[i],
                style: const TextStyle(
                  fontSize: 12,
                  color: Colors.greenAccent,
                  fontFamily: 'monospace',
                ),
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: c.active ? () => c.send(Command.status) : null,
              child: const Text('Send STATUS?'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Close'),
            ),
          ],
        ),
      ),
    );

Future<void> showBoard(BuildContext context) async {
  final board =
      jsonDecode(await rootBundle.loadString('assets/board.json'))
          as Map<String, dynamic>;
  final pins = board['pins'] as Map<String, dynamic>;
  if (!context.mounted) return;
  await showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      scrollable: true,
      title: Text(board['model'] as String),
      content: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('${board["module"]} · ${board["interface"]}'),
          const Divider(),
          for (final e in pins.entries)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  SizedBox(
                    width: 46,
                    child: Text(
                      e.key,
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                  ),
                  Expanded(child: Text(e.value as String)),
                ],
              ),
            ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx),
          child: const Text('Close'),
        ),
      ],
    ),
  );
}
