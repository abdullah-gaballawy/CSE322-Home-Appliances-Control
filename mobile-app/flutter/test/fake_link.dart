import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:smart_home_tm4c/board_link.dart';

const hc05 = (name: 'HC-05', address: '00:11:22:33:44:55');

class FakeLink implements BoardLink {
  final tx = <String>[];
  final closedIds = <int>[];
  String json = '[]';
  int session = 0;
  bool failWrite = false;
  Completer<void>? wait;
  late void Function(int, Uint8List) data;
  late void Function(int, String) closed;

  @override
  void listen(
    void Function(int, Uint8List) data,
    void Function(int, String) closed,
  ) {
    this.data = data;
    this.closed = closed;
  }

  void emit(String s) => data(session, ascii.encode(s));
  @override
  Future<void> connect(int id, String address) async {
    session = id;
    if (wait != null) await wait!.future;
  }

  @override
  Future<void> write(int id, Uint8List data) async {
    if (failWrite) throw Exception('Write error');
    tx.add(ascii.decode(data));
  }

  @override
  Future<List<Device>> devices() async => [hc05];
  @override
  Future<void> disconnect(int id) async {
    closedIds.add(id);
  }

  @override
  Future<void> settings({bool permissions = false}) async {}
  @override
  Future<String> load() async => json;
  @override
  Future<void> save(String json) async {
    this.json = json;
  }

  @override
  void dispose() {}
}
