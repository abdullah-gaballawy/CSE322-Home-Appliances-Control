import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:smart_home_tm4c/board_link.dart';
import 'package:smart_home_tm4c/home_controller.dart';
import 'package:smart_home_tm4c/protocol.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('smart_home_tm4c/board');
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  final calls = <MethodCall>[];

  setUp(() {
    calls.clear();
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call);
      return switch (call.method) {
        'load' => '[]',
        'devices' => [
          {'name': 'Audio', 'address': '01:02:03:04:05:06'},
          {'name': 'HC-05', 'address': '00:11:22:33:44:55'},
        ],
        _ => null,
      };
    });
  });
  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

  Future<void> native(String event, Map<String, Object> args) async {
    await messenger.handlePlatformMessage(
      channel.name,
      channel.codec.encodeMethodCall(MethodCall(event, args)),
      null,
    );
  }

  test(
    'standard channel codec transports session IDs, raw UART bytes and close events',
    () async {
      final link = AndroidLink();
      final c = HomeController(link);
      addTearDown(c.dispose);
      await c.initialize();
      final picker = await link.devices();
      expect(picker.first.name, 'HC-05');
      await c.connect(picker.first);
      expect(calls.map((it) => it.method), [
        'load',
        'devices',
        'connect',
        'write',
      ]);
      expect(calls[2].arguments, {'id': 1, 'address': '00:11:22:33:44:55'});
      expect(calls.last.arguments, {
        'id': 1,
        'bytes': ascii.encode('STATUS?\n'),
      });
      await c.send(Command.lamp(false));
      expect(calls.last.arguments, {
        'id': 1,
        'bytes': ascii.encode('LAMP:0\n'),
      });
      await native('data', {
        'id': 1,
        'bytes': ascii.encode('ACK:MODE:MANUAL\nACK:LAMP:0\nTEMP:24.'),
      });
      await native('data', {'id': 1, 'bytes': ascii.encode('6\n')});
      expect(c.readings.temperature, 24.6);
      expect(c.readings.lamp, false);
      expect(c.readings.mode, LampMode.manual);
      await native('closed', {'id': 1, 'reason': 'Disconnected by test peer'});
      expect(c.active, false);
      expect(c.issue, 'Disconnected by test peer');
      expect(calls.last.method, 'disconnect');
    },
  );

  test(
    'permission error reaches picker and settings methods are distinct',
    () async {
      final link = AndroidLink();
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call);
        if (call.method == 'devices') {
          throw PlatformException(
            code: 'permission',
            message: 'Nearby devices denied',
          );
        }
        return null;
      });
      await expectLater(link.devices(), throwsA(isA<PlatformException>()));
      await link.settings(permissions: true);
      await link.settings();
      expect(calls.map((it) => it.method), [
        'devices',
        'permissions',
        'settings',
      ]);
    },
  );
}
