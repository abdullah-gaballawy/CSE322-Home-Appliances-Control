import 'dart:convert';
import 'dart:typed_data';

/// Only Handle_Line requests can be constructed. A single LF terminates each.
final class Command {
  const Command._(this.line);
  final String line;
  static const status = Command._('STATUS?');
  static const auto = Command._('MODE:AUTO');
  static const manual = Command._('MODE:MANUAL');
  static Command lamp(bool on) => Command._('LAMP:${on ? '1' : '0'}');
  static Command plug(bool on) => Command._('PLUG:${on ? '1' : '0'}');
  static Command limit(int n) {
    RangeError.checkValueInInterval(n, -2147483648, 2147483647, 'limit');
    return Command._('LIMIT:$n');
  }

  Uint8List get bytes => ascii.encode('$line\n');
}

/// A full Send_Status frame is longer than the MCU's 64-byte *input*
/// buffer. Drop corrupt/overlong frames through LF, never parse their tail.
final class LineFramer {
  final _data = <int>[];
  bool _invalid = false;
  int dropped = 0;

  Iterable<String> add(List<int> bytes) sync* {
    for (final byte in bytes) {
      if (byte == 10) {
        final line = _invalid ? '' : ascii.decode(_data);
        if (_invalid) dropped++;
        _invalid = false;
        _data.clear();
        if (line.isNotEmpty) yield line;
      } else if (byte != 13 && !_invalid) {
        if (byte < 32 || byte > 126 || _data.length >= 256) {
          _invalid = true;
        } else {
          _data.add(byte);
        }
      }
    }
  }
}

enum LampMode { auto, manual }

/// Null means the board has not yet reported the field. No local inference
/// of alarm from rounded TEMP, or lamp from potentially stale PIR and LDR.
final class Readings {
  LampMode? mode;
  bool? lamp, plug, open, motion, dark, alarm;
  double? temperature;
  int? limit;

  static const _all = {
    'MODE',
    'LAMP',
    'PLUG',
    'DOOR',
    'PIR',
    'LDR',
    'TEMP',
    'LIMIT',
    'ALARM',
  };
  static const _ack = {'MODE', 'LAMP', 'PLUG', 'LIMIT'};
  static const _event = {'LAMP', 'DOOR', 'PIR', 'LDR', 'TEMP', 'ALARM'};

  static bool _valid(String key, String value) {
    switch (key) {
      case 'MODE':
        return value == 'AUTO' || value == 'MANUAL';
      case 'LAMP':
      case 'PLUG':
      case 'PIR':
      case 'ALARM':
        return value == '0' || value == '1';
      case 'DOOR':
        return value == 'OPEN' || value == 'CLOSED';
      case 'LDR':
        return value == 'DARK' || value == 'BRIGHT';
      case 'TEMP':
        return RegExp(r'^-?\d+\.\d$').hasMatch(value) &&
            double.tryParse(value)?.isFinite == true;
      case 'LIMIT':
        final n = int.tryParse(value, radix: 10);
        return n != null && n >= -2147483648 && n <= 2147483647;
      default:
        return false;
    }
  }

  /// Validate every pair before committing a snapshot. Invalid lines cannot
  /// cause partial updates or phantom door events.
  bool apply(String line) {
    final ack = line.startsWith('ACK:');
    final parts = (ack ? line.substring(4) : line).split(',');
    final full = parts.length == _all.length && !ack;
    if (!full && parts.length != 1) return false;
    final allowed = full ? _all : (ack ? _ack : _event);
    final fields = <String, String>{};
    for (final part in parts) {
      final pair = part.split(':');
      if (pair.length != 2 ||
          !allowed.contains(pair[0]) ||
          fields.containsKey(pair[0]) ||
          !_valid(pair[0], pair[1])) {
        return false;
      }
      fields[pair[0]] = pair[1];
    }
    for (final e in fields.entries) {
      final v = e.value;
      switch (e.key) {
        case 'MODE':
          mode = v == 'AUTO' ? LampMode.auto : LampMode.manual;
        case 'LAMP':
          lamp = v == '1';
          if (ack) mode = LampMode.manual;
        case 'PLUG':
          plug = v == '1';
        case 'DOOR':
          open = v == 'OPEN';
        case 'PIR':
          motion = v == '1';
        case 'LDR':
          dark = v == 'DARK';
        case 'TEMP':
          temperature = double.parse(v);
        case 'LIMIT':
          limit = int.parse(v, radix: 10);
        case 'ALARM':
          alarm = v == '1';
      }
    }
    return true;
  }
}
