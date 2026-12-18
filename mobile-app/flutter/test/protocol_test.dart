import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:smart_home_tm4c/protocol.dart';
import 'package:smart_home_tm4c/virtual_board.dart';

const full =
    'MODE:AUTO,LAMP:1,PLUG:0,DOOR:CLOSED,PIR:1,LDR:DARK,TEMP:24.8,LIMIT:30,ALARM:0';

void main() {
  test('exact LF-terminated firmware requests and signed int boundaries', () {
    final requests = [
      Command.status,
      Command.auto,
      Command.manual,
      Command.lamp(true),
      Command.lamp(false),
      Command.plug(true),
      Command.plug(false),
      Command.limit(-2147483648),
      Command.limit(2147483647),
    ];
    expect(requests.map((v) => ascii.decode(v.bytes)), [
      'STATUS?\n',
      'MODE:AUTO\n',
      'MODE:MANUAL\n',
      'LAMP:1\n',
      'LAMP:0\n',
      'PLUG:1\n',
      'PLUG:0\n',
      'LIMIT:-2147483648\n',
      'LIMIT:2147483647\n',
    ]);
    expect(() => Command.limit(2147483648), throwsRangeError);
    expect(() => Command.limit(-2147483649), throwsRangeError);
  });

  test('arbitrary RFCOMM splits, CR, LF and several frames in one read', () {
    final data = ascii.encode('$full\r\n\nACK:MODE:MANUAL\nACK:LAMP:0\nTEMP:2');
    for (int i = 0; i <= data.length; i++) {
      final f = LineFramer();
      expect(
        [...f.add(data.sublist(0, i)), ...f.add(data.sublist(i))],
        [full, 'ACK:MODE:MANUAL', 'ACK:LAMP:0'],
      );
      expect(f.add(ascii.encode('8.4\n')), ['TEMP:28.4']);
    }
  });

  test('discard binary and long frames until newline and resync', () {
    final f = LineFramer();
    expect(
      f.add([255, ...ascii.encode('DOOR:OPEN\n${"x" * 300}\nDOOR:CLOSED\n')]),
      ['DOOR:CLOSED'],
    );
    expect(f.dropped, 2);
  });

  test('full status is atomic and unsupported frames do not mutate state', () {
    final r = Readings();
    expect(r.apply(full), isTrue);
    expect(
      [
        r.mode,
        r.lamp,
        r.plug,
        r.open,
        r.motion,
        r.dark,
        r.temperature,
        r.limit,
        r.alarm,
      ],
      [LampMode.auto, true, false, false, true, true, 24.8, 30, false],
    );
    for (final line in [
      'ACK:ALARM:1',
      'DARK:0',
      'MOTION:0',
      'DOOR:AJAR',
      'PIR:2',
      'TEMP:NaN',
      'TEMP:20.4C',
      'LIMIT:23',
      'ACK:LIMIT:1.5',
      'ACK:LIMIT:2147483648',
      'MODE:AUTO,LAMP:0',
      'ACK:LAMP:0,PLUG:0',
      full.replaceFirst('LAMP:1', 'LAMP:0').replaceFirst('TEMP:24.8', 'PIR:0'),
      full.replaceFirst('LAMP:1', 'LAMP:0').replaceFirst('ALARM:0', 'ALARM:X'),
    ]) {
      expect(r.apply(line), isFalse, reason: line);
    }
    expect(
      [r.lamp, r.open, r.motion, r.dark, r.temperature, r.limit, r.alarm],
      [true, false, true, true, 24.8, 30, false],
    );
  });

  test('strict alarm comparison, rounding and deferred limit effect', () {
    final r = Readings();
    final b = VirtualBoard((bytes) => r.apply(ascii.decode(bytes).trim()));
    b.receive(Command.status.bytes);
    b.sample(30.0);
    expect(r.alarm, false);
    b.sample(30.01);
    expect(r.temperature, 30.0);
    expect(r.alarm, true);
    b.receive(Command.limit(31).bytes);
    expect(r.alarm, true);
    b.sample(30.01);
    expect(r.alarm, false);
  });

  test(
    'auto truth table, manual override, plug independence and immediate auto re-entry',
    () {
      final r = Readings();
      final b = VirtualBoard((bytes) => r.apply(ascii.decode(bytes).trim()));
      b.receive(Command.status.bytes);
      for (final toggle in [
        b.toggleMotion,
        b.toggleDark,
        b.toggleMotion,
        b.toggleDark,
      ]) {
        toggle();
        expect(r.lamp, r.motion! && r.dark!);
        expect(r.mode, LampMode.auto);
      }
      b.receive(Command.lamp(true).bytes);
      b.receive(Command.plug(true).bytes);
      b.toggleDark();
      expect(r.mode, LampMode.manual);
      expect(r.lamp, true);
      b.receive(Command.auto.bytes);
      expect([r.lamp, r.plug, r.mode], [false, true, LampMode.auto]);
      b.toggleMotion();
      expect(r.lamp, true);
      b.receive(Command.lamp(false).bytes);
      b.toggleMotion();
      b.toggleMotion();
      expect(r.lamp, false);
      b.receive(Command.auto.bytes);
      expect(r.lamp, true);
    },
  );

  test('byte-for-byte line comparison with compiled C host fixture', () {
    final fixture =
        jsonDecode(File('test/fixtures/uart.json').readAsStringSync())
            as Map<String, dynamic>;
    final got = <String>[];
    final readings = Readings();
    final board = VirtualBoard((bytes) {
      final line = ascii.decode(bytes);
      got.add(line);
      expect(
        readings.apply(line.substring(0, line.length - 1)),
        isTrue,
        reason: line,
      );
    });
    for (final row in (fixture['steps'] as List).cast<Map<String, dynamic>>()) {
      got.clear();
      final value = row['value'];
      switch (row['kind']) {
        case 'command':
          board.receive(ascii.encode('$value\n'));
        case 'motion':
          board.toggleMotion();
        case 'dark':
          board.toggleDark();
        case 'door':
          board.toggleDoor();
        case 'sample':
          board.sample(value as double);
        default:
          fail('Unknown test action');
      }
      expect(
        got,
        (row['rx'] as List).map((s) => '$s\n'),
        reason: row.toString(),
      );
    }
  });
}
