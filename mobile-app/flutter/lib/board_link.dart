import 'package:flutter/services.dart';

typedef Device = ({String name, String address});

abstract interface class BoardLink {
  void listen(
    void Function(int, Uint8List) data,
    void Function(int, String) closed,
  );
  Future<List<Device>> devices();
  Future<void> settings({bool permissions = false});
  Future<void> connect(int id, String address);
  Future<void> write(int id, Uint8List data);
  Future<void> disconnect(int id);
  Future<String> load();
  Future<void> save(String json);
  void dispose();
}

class AndroidLink implements BoardLink {
  static const _channel = MethodChannel('smart_home_tm4c/board');

  @override
  void listen(
    void Function(int, Uint8List) data,
    void Function(int, String) closed,
  ) {
    _channel.setMethodCallHandler((call) async {
      final args = call.arguments as Map<Object?, Object?>;
      final id = args['id'] as int;
      switch (call.method) {
        case 'data':
          data(id, args['bytes'] as Uint8List);
        case 'closed':
          closed(id, args['reason'] as String);
      }
    });
  }

  @override
  Future<List<Device>> devices() async {
    final result = await _channel.invokeListMethod<Map<Object?, Object?>>(
      'devices',
    );
    final devices = [
      for (final d in result ?? <Map<Object?, Object?>>[])
        (name: d['name'] as String, address: d['address'] as String),
    ];
    int rank(Device d) => d.name.toUpperCase().contains('HC-05') ? 0 : 1;
    devices.sort(
      (a, b) =>
          rank(a) != rank(b) ? rank(a) - rank(b) : a.name.compareTo(b.name),
    );
    return devices;
  }

  @override
  Future<void> settings({bool permissions = false}) =>
      _channel.invokeMethod<void>(permissions ? 'permissions' : 'settings');
  @override
  Future<void> connect(int id, String address) =>
      _channel.invokeMethod<void>('connect', {'id': id, 'address': address});
  @override
  Future<void> write(int id, Uint8List data) =>
      _channel.invokeMethod<void>('write', {'id': id, 'bytes': data});
  @override
  Future<void> disconnect(int id) =>
      _channel.invokeMethod<void>('disconnect', id);
  @override
  Future<String> load() async =>
      await _channel.invokeMethod<String>('load') ?? '[]';
  @override
  Future<void> save(String json) => _channel.invokeMethod<void>('save', json);
  @override
  void dispose() => _channel.setMethodCallHandler(null);
}
