import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:smart_home_tm4c/home_controller.dart';
import 'package:smart_home_tm4c/protocol.dart';

import 'fake_link.dart';
import 'protocol_test.dart' show full;

void main() {
  late FakeLink link;
  late HomeController c;
  final now = DateTime(2026, 12, 18, 9, 41, 10);
  setUp(() async {
    link = FakeLink();
    c = HomeController(link, now: () => now);
    await c.initialize();
  });
  tearDown(() => c.dispose());

  test(
    'offline writes suppressed, auto status, no optimistic state, partial ACKs',
    () async {
      await c.send(Command.lamp(true));
      expect(link.tx, isEmpty);
      await c.connect(hc05);
      expect(link.tx, ['STATUS?\n']);
      link.emit('$full\n');
      await c.send(Command.lamp(false));
      expect(link.tx.last, 'LAMP:0\n');
      expect(c.readings.lamp, true);
      link.emit('ACK:MODE:MANUAL\nACK:LAM');
      expect(c.readings.mode, LampMode.manual);
      expect(c.readings.lamp, true);
      link.emit('P:0\nTEMP:31.8\nALARM:1\n');
      expect(
        [c.readings.lamp, c.readings.temperature, c.readings.alarm],
        [false, 31.8, true],
      );
    },
  );

  test(
    'door baseline and repeated snapshots do not invent transitions',
    () async {
      await c.connect(hc05);
      link.emit('$full\n$full\nDOOR:CLOSED\n');
      expect(c.history, isEmpty);
      link.emit('DOOR:OPEN\nDOOR:OPEN\n$full\n');
      expect(c.history.map((e) => e.open), [false, true]);
      expect(c.history.first.time, now);
      expect(c.history.first.virtual, false);
      c.dispose();
      c = HomeController(link);
      await c.initialize();
      expect(c.history.length, 2);
      expect(c.history.first.time, now);
      c.clearHistory();
      expect(link.json, '[]');
    },
  );

  test('connection cancellation rejects late success, bytes and EOF', () async {
    link.wait = Completer<void>();
    final pending = c.connect(hc05);
    expect(c.state, LinkState.connecting);
    c.disconnect();
    final prior = link.session;
    link.wait!.complete();
    await pending;
    expect(link.tx, isEmpty);
    await c.connect(hc05);
    link.data(prior, ascii.encode('$full\n'));
    link.closed(prior, 'old');
    expect(c.readings.open, isNull);
    expect(c.active, true);
    link.closed(link.session, 'new');
    expect(c.active, false);
    expect(c.issue, 'new');
  });

  test(
    'partial data cannot span sessions, failed write clears readings',
    () async {
      await c.connect(hc05);
      link.emit('PIR:1\nDOOR:');
      c.disconnect();
      await c.connect(hc05);
      link.emit('OPEN\n');
      expect(c.readings.open, isNull);
      link.emit('$full\n');
      link.failWrite = true;
      await c.send(Command.plug(true));
      expect(c.active, false);
      expect(c.readings.lamp, isNull);
      expect(c.issue, contains('Write error'));
    },
  );

  test(
    'virtual events are labelled, bounded and isolated from Bluetooth',
    () async {
      c.startVirtual();
      for (int i = 0; i < 260; i++) {
        c.simulator!.toggleDoor();
      }
      expect(c.history.length, 200);
      expect(c.history.every((e) => e.virtual), true);
      expect(c.serial.length, 250);
      await c.send(Command.lamp(true));
      expect(link.tx, isEmpty);
      expect(c.readings.mode, LampMode.manual);
      c.disconnect();
      expect(c.simulator, isNull);
      expect(c.readings.mode, isNull);
    },
  );

  test('temperature notifications follow alarm edges, not rounded readings', () async {
    final alerts = <String>[];
    c.dispose();
    c = HomeController(link, notifyTemperature: (title, body) async {
      alerts.add('$title: $body');
      return true;
    });
    await c.connect(hc05);
    link.emit('$full\n');
    link.emit('TEMP:30.0\nALARM:1\nALARM:1\nTEMP:31.0\n');
    expect(alerts, hasLength(1));
    expect(alerts.first, contains('30.0'));
    link.emit('ALARM:0\nTEMP:32.0\n');
    expect(alerts, hasLength(1));
    link.emit('ALARM:1\n');
    expect(alerts, hasLength(2));
    c.disconnect();
    await c.connect(hc05);
    link.emit('${full.replaceFirst("ALARM:0", "ALARM:1")}\n');
    expect(alerts, hasLength(3));
  });

  test('virtual alarm notification is clearly marked as a test', () async {
    final alerts = <String>[];
    c.dispose();
    c = HomeController(link, notifyTemperature: (title, body) async {
      alerts.add(title);
      return true;
    });
    c.startVirtual();
    c.simulator!.spike();
    expect(alerts, ['TEST: High temperature alert']);
    c.simulator!.spike();
    expect(alerts, hasLength(1));
  });

  testWidgets(
    'missing ACK prompts only STATUS? even with temperature traffic',
    (tester) async {
      await c.connect(hc05);
      link.emit('$full\n');
      await c.send(Command.plug(true));
      link.emit('TEMP:25.5\n');
      await tester.pump(const Duration(seconds: 4));
      expect(c.replyIssue, contains('PLUG:1'));
      expect(link.tx, ['STATUS?\n', 'PLUG:1\n', 'STATUS?\n']);
      link.emit('$full\n');
      expect(c.replyIssue, isNull);
      expect(c.readings.plug, false);
      c.disconnect();
    },
  );

  testWidgets(
    'silent link clears stale states and re-requests status on recovery',
    (tester) async {
      await c.connect(hc05);
      link.emit('$full\n');
      await tester.pump(const Duration(seconds: 7));
      expect(c.readings.lamp, isNull);
      expect(c.issue, contains('No board data'));
      link.emit('TEMP:27.3\n');
      expect(link.tx, ['STATUS?\n', 'STATUS?\n']);
      expect(c.issue, isNull);
      c.disconnect();
    },
  );
}
