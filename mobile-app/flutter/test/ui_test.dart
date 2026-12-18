import 'dart:io';
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:smart_home_tm4c/home_controller.dart';
import 'package:smart_home_tm4c/main.dart';
import 'package:smart_home_tm4c/protocol.dart';

import 'fake_link.dart';

const capture = String.fromEnvironment('CAPTURE_DIR');
const boundary = Key('appCapture');
Future<void> screenshot(WidgetTester tester, String name) async {
  if (capture.isEmpty) return;
  await tester.pumpAndSettle();
  await tester.runAsync(() async {
    final render = tester.renderObject<RenderRepaintBoundary>(
      find.byKey(boundary),
    );
    final image = await render.toImage(pixelRatio: 2.5);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    await Directory(capture).create(recursive: true);
    await File('$capture/$name.png').writeAsBytes(bytes!.buffer.asUint8List());
    image.dispose();
  });
}

Future<HomeController> mount(WidgetTester tester, {double width = 400}) async {
  tester.view.physicalSize = Size(width, 870);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  if (capture.isNotEmpty && width == 400) {
    final sdk = Platform.environment['FLUTTER_ROOT']!;
    final fonts = '$sdk/bin/cache/artifacts/material_fonts';
    final loader = FontLoader('Roboto');
    for (final weight in ['Regular', 'Medium', 'Bold']) {
      final path = File('$fonts/roboto-${weight.toLowerCase()}.ttf');
      if (path.existsSync()) {
        loader.addFont(
          Future.value(ByteData.sublistView(path.readAsBytesSync())),
        );
      }
    }
    await loader.load();
    final mono = FontLoader('monospace')
      ..addFont(
        Future.value(
          ByteData.sublistView(
            File('$fonts/robotocondensed-regular.ttf').readAsBytesSync(),
          ),
        ),
      );
    await mono.load();
    final icons = FontLoader('MaterialIcons')
      ..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'));
    await icons.load();
  }
  final c = HomeController(FakeLink());
  await c.initialize();
  c.startVirtual();
  await tester.pumpWidget(
    RepaintBoundary(
      key: boundary,
      child: SmartHomeApp(controller: c),
    ),
  );
  await tester.pumpAndSettle();
  return c;
}

void main() {
  testWidgets(
    'virtual screen, lamp override, limit validation, history, alarm and UART',
    (tester) async {
      final c = await mount(tester);
      Future<void> tap(Finder f) async {
        await tester.ensureVisible(f);
        await tester.pumpAndSettle();
        await tester.tap(f);
        await tester.pumpAndSettle();
      }

      expect(c.readings.mode, LampMode.manual);
      await tap(find.byKey(const Key('virtual')));
      expect(find.text('Disconnected'), findsOneWidget);
      await screenshot(tester, '01-disconnected');
      await tap(find.byKey(const Key('virtual')));
      expect(c.virtual, true);
      await tap(find.text('Auto'));
      await tap(find.text('Motion: OFF'));
      await tap(find.text('Room: BRIGHT'));
      expect(c.readings.lamp, true);
      await tap(find.text('Door'));
      await tap(find.text('Door'));
      expect(c.history.length, 2);
      await tap(find.byKey(const Key('Power Plug')));
      expect(c.readings.plug, true);
      await tester.ensureVisible(find.byKey(const Key('virtual')));
      await screenshot(tester, '02-automatic');
      await tap(find.byKey(const Key('220 V Lamp')));
      expect(c.readings.mode, LampMode.manual);
      expect(c.readings.lamp, false);
      await tester.ensureVisible(find.text('Home Appliances Control'));
      await screenshot(tester, '06-manual');
      await tap(find.text('Auto'));
      expect(c.readings.mode, LampMode.auto);
      expect(c.readings.lamp, true);
      await tap(find.text('Limit'));
      final slider = tester.widget<Slider>(find.byType(Slider));
      expect([slider.min, slider.max, slider.divisions], [15, 50, 35]);
      slider.onChanged!(28);
      await tester.pumpAndSettle();
      await tap(find.text('Apply Limit'));
      expect(c.readings.limit, 28);
      await tester.drag(
        find.byType(SingleChildScrollView).first,
        const Offset(0, -1400),
      );
      await tester.pumpAndSettle();
      await screenshot(tester, '03-sensors-history');
      await tap(find.byTooltip('Clear door history'));
      await tap(find.text('Clear').last);
      expect(c.history, isEmpty);
      await tester.drag(
        find.byType(SingleChildScrollView).first,
        const Offset(0, 1500),
      );
      await tester.pumpAndSettle();
      await tap(find.text('Spike °C'));
      expect(find.text('HIGH TEMPERATURE ALERT!'), findsOneWidget);
      await tester.drag(
        find.byType(SingleChildScrollView).first,
        const Offset(0, 1500),
      );
      await screenshot(tester, '04-alarm');
      await tap(find.byTooltip('UART Serial Log'));
      await tap(find.text('Send STATUS?'));
      expect(find.textContaining('TX -> STATUS?'), findsWidgets);
      await screenshot(tester, '05-serial');
      await tap(find.text('Close'));
      await tester.pump(const Duration(seconds: 8));
      expect(c.readings.alarm, false);
      await tap(find.byKey(const Key('virtual')));
      expect(c.active, false);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'paired-device dialog, initial status request and disconnect on compact screen',
    (tester) async {
      final c = await mount(tester, width: 320);
      await tester.tap(find.byKey(const Key('virtual')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Connect HC-05'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('HC-05'));
      await tester.pumpAndSettle();
      expect((c.link as FakeLink).tx, ['STATUS?\n']);
      expect(c.state, LinkState.connected);
      await tester.tap(find.text('Disconnect'));
      await tester.pumpAndSettle();
      expect(c.active, false);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}
