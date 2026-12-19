import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import 'board_link.dart';
import 'home_controller.dart';
import 'home_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  const notifications = MethodChannel('smart_home_tm4c/board');
  final controller = HomeController(
    AndroidLink(),
    notifyTemperature: (title, body) async =>
        await notifications.invokeMethod<bool>('temperatureNotification', {
          'title': title,
          'body': body,
        }) ??
        false,
  );
  await controller.initialize();
  controller.startVirtual();
  runApp(SmartHomeApp(controller: controller));
  WidgetsBinding.instance.addPostFrameCallback((_) async {
    try {
      await notifications.invokeMethod<void>('notificationPermission');
    } on PlatformException {
      // The dashboard still displays the alarm if notifications are unavailable.
    } on MissingPluginException {
      // Non-Android environments have no native notification bridge.
    }
  });
}

class SmartHomeApp extends StatefulWidget {
  const SmartHomeApp({super.key, required this.controller});
  final HomeController controller;
  @override
  State<SmartHomeApp> createState() => _SmartHomeAppState();
}

class _SmartHomeAppState extends State<SmartHomeApp> {
  @override
  void dispose() {
    widget.controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'CSE322 Smart Home',
      theme: ThemeData(
        useMaterial3: true,

        colorScheme: ColorScheme.fromSeed(seedColor: navy).copyWith(
          primary: const Color(0xff38608f),
          secondaryContainer: const Color(0xffd7e3f8),
        ),
        scaffoldBackgroundColor: const Color(0xfff3f6fa),
        appBarTheme: const AppBarTheme(
          systemOverlayStyle: SystemUiOverlayStyle.light,
          backgroundColor: navy,
          foregroundColor: Colors.white,
          centerTitle: false,
          scrolledUnderElevation: 0,
          titleTextStyle: TextStyle(
            fontWeight: FontWeight.bold,
            fontFamily: 'Roboto',
            fontSize: 18,
          ),
        ),
        cardTheme: CardThemeData(
          color: const Color(0xfff2f3fa),
          elevation: 1,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
      ),
      home: HomeControlScreen(controller: widget.controller),
    );
  }
}
