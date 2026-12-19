import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import 'board_link.dart';
import 'protocol.dart';
import 'virtual_board.dart';

String describeError(Object error) =>
    error is PlatformException ? error.message ?? error.code : error.toString();

String timestamp(DateTime time) =>
    time.toLocal().toIso8601String().substring(0, 19).replaceFirst('T', ' ');

class DoorEvent {
  const DoorEvent(this.time, this.open, this.virtual);
  final DateTime time;
  final bool open, virtual;
  Map<String, Object> toJson() => {
    'timestamp': time.toUtc().toIso8601String(),
    'open': open,
    'virtual': virtual,
  };
  DoorEvent.fromJson(Map<String, dynamic> row)
    : time = DateTime.parse(row['timestamp'] as String).toLocal(),
      open = row['open'] as bool,
      virtual = row['virtual'] as bool;
}

enum LinkState { offline, connecting, connected, virtual }

class HomeController extends ChangeNotifier {
  HomeController(
    this.link, {
    DateTime Function()? now,
    this.notifyTemperature,
  })
    : _now = now ?? DateTime.now {
    link.listen(
      (id, data) {
        if (id == _id && _physical) _receive(data);
      },
      (id, message) {
        if (id == _id && _physical) _lost(message);
      },
    );
  }
  final BoardLink link;
  final Future<bool> Function(String title, String body)? notifyTemperature;
  bool _alarmReported = false;
  final DateTime Function() _now;
  final history = <DoorEvent>[];
  final serial = <String>[];
  Readings readings = Readings();
  LineFramer _frames = LineFramer();
  VirtualBoard? simulator;
  LinkState state = LinkState.offline;
  String? issue, storageIssue, replyIssue;
  final _expected = <String, Timer>{};
  String deviceName = '';
  int _id = 0;
  Timer? _clock, _silence;
  bool _disposed = false;
  bool get _physical =>
      state == LinkState.connected || state == LinkState.connecting;
  bool get active => state == LinkState.connected || state == LinkState.virtual;
  bool get virtual => state == LinkState.virtual;

  Future<void> initialize() async {
    try {
      final data = jsonDecode(await link.load()) as List<dynamic>;
      for (final row in data.take(200)) {
        try {
          history.add(DoorEvent.fromJson(row as Map<String, dynamic>));
        } catch (_) {
          storageIssue = 'Skipped an unreadable door event.';
        }
      }
    } catch (_) {
      storageIssue = 'Could not load saved door history.';
    }
    _update();
  }

  void _update() {
    if (!_disposed) notifyListeners();
  }

  Future<void> _save() async {
    try {
      await link.save(jsonEncode(history));
      storageIssue = null;
    } catch (_) {
      storageIssue = 'Could not save door history.';
    }
    _update();
  }

  void clearHistory() {
    history.clear();
    unawaited(_save());
    _update();
  }

  void clearSerial() {
    serial.clear();
    _update();
  }

  void _log(String message) {
    serial.insert(0, '[${timestamp(_now()).substring(11)}] $message');
    if (serial.length > 250) serial.removeLast();
  }

  Future<void> connect(Device device) async {
    if (state != LinkState.offline || _disposed) return;
    final session = ++_id;
    state = LinkState.connecting;
    deviceName = device.name;
    issue = null;
    _update();
    try {
      await link.connect(session, device.address);
      if (session != _id) return;
      state = LinkState.connected;
      _log('SYS: Connected to $deviceName');
      _watch();
      _update();
      await send(Command.status);
    } catch (e) {
      if (session == _id) _lost(describeError(e));
    }
  }

  void startVirtual() {
    if (_disposed || state != LinkState.offline) return;
    state = LinkState.virtual;
    issue = null;
    _log('SIM: Virtual TM4C123GH6PM started (Base + PIR/LDR)');
    simulator = VirtualBoard.demo(_receive)..start();
    unawaited(send(Command.status));
    _clock = Timer.periodic(
      const Duration(seconds: 1),
      (_) => simulator?.tick(),
    );
    _update();
  }

  void disconnect() {
    final old = _id;
    final close = _physical;
    _reset();
    issue = null;
    _log('SYS: Disconnected manually');
    if (close) unawaited(_close(old));
    _update();
  }

  Future<void> _close(int id) async {
    try {
      await link.disconnect(id);
    } catch (e) {
      if (_disposed) return;
      _log('ERR: ${describeError(e)}');
      _update();
    }
  }

  void _lost(String message) {
    final old = _id;
    _reset();
    unawaited(_close(old));
    issue = message;
    _log('ERR: $message');
    _update();
  }

  void _reset() {
    ++_id; // Invalidate late callbacks and partial frames from this connection.
    state = LinkState.offline;
    _clock?.cancel();
    _silence?.cancel();
    for (final timer in _expected.values) {
      timer.cancel();
    }
    _expected.clear();
    replyIssue = null;
    simulator = null;
    readings = Readings();
    _alarmReported = false;
    _frames = LineFramer();
    deviceName = '';
  }

  void _watch() {
    _silence?.cancel();
    _silence = Timer(const Duration(seconds: 6), () {
      issue = 'No board data for 6 seconds. Check UART and refresh status.';
      readings = Readings();
      _update();
    });
  }

  Future<void> send(Command command) async {
    if (!active) return;
    final session = _id;
    _log('TX -> ${command.line}');
    if (virtual) {
      simulator!.receive(command.bytes);
    } else {
      // A healthy stream of TEMP samples does not prove a command arrived.
      // Ask for a fresh snapshot once. Never replay a relay command.
      final expected = command == Command.status
          ? 'STATUS'
          : 'ACK:${command.line}';
      _expected.remove(expected)?.cancel();
      _expected[expected] = Timer(const Duration(seconds: 3), () {
        _expected.remove(expected);
        replyIssue =
            'No reply to ${command.line}. Check UART and refresh status.';
        _log('ERR: $replyIssue');
        if (command != Command.status && !_expected.containsKey('STATUS')) {
          unawaited(send(Command.status));
        }
        _update();
      });
      try {
        await link
            .write(session, command.bytes)
            .timeout(const Duration(seconds: 5));
      } catch (e) {
        if (session == _id) _lost(describeError(e));
      }
    }
    _update();
  }

  Future<void> _notifyAlarm(String title, String body) async {
    final notify = notifyTemperature;
    if (notify == null) return;
    try {
      if (!await notify(title, body) && !_disposed) {
        _log('SYS: Notifications disabled; allow notifications in Android settings.');
        _update();
      }
    } catch (e) {
      if (!_disposed) {
        _log('ERR: Temperature notification: ${describeError(e)}');
        _update();
      }
    }
  }

  void _receive(Uint8List bytes) {
    final dropped = _frames.dropped;
    for (final line in _frames.add(bytes)) {
      final last = readings.open;
      _log('RX <- $line');
      if (!readings.apply(line)) {
        _log('ERR: Ignored unrecognized frame');
        continue;
      }
      // Trust the board's ALARM flag, not its rounded TEMP display.
      // One notification per alarm episode, including an active initial status.
      if (readings.alarm == false) _alarmReported = false;
      if (readings.alarm == true && !_alarmReported) {
        _alarmReported = true;
        final temperature = readings.temperature;
        final limit = readings.limit;
        final title = virtual
            ? 'TEST: High temperature alert'
            : 'High temperature alert!';
        final body = temperature != null && limit != null
            ? 'Temperature: ${temperature.toStringAsFixed(1)} °C; limit: $limit °C.'
            : 'The board reported a temperature above its configured limit.';
        unawaited(_notifyAlarm(title, body));
      }
      if (state == LinkState.connected) {
        if (line.contains(',')) {
          _expected.remove('STATUS')?.cancel();
          replyIssue = null;
        } else if (_expected.remove(line) case final timer?) {
          timer.cancel();
        }
        final resume = issue != null;
        issue = null;
        _watch();
        if (resume && !line.contains(',')) unawaited(send(Command.status));
      }
      if (last != null && readings.open != last) {
        history.insert(0, DoorEvent(_now(), readings.open!, virtual));
        if (history.length > 200) history.removeLast();
        unawaited(_save());
      }
    }
    if (_frames.dropped > dropped) _log('ERR: Dropped corrupt frame');
    _update();
  }

  @override
  void dispose() {
    _disposed = true;
    if (_physical) unawaited(_close(_id));
    _reset();
    link.dispose();
    super.dispose();
  }
}
