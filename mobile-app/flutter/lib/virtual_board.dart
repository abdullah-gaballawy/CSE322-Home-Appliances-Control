import 'dart:convert';
import 'dart:typed_data';

import 'protocol.dart';

/// Model of Handle_Line, Apply_Auto_Lighting and the sampling portion of
/// main. Uses its own device state and the same byte path as SPP.
final class VirtualBoard {
  VirtualBoard(this.output);

  // The APK's simulator opens in Manual. The unmodified firmware model
  // used for C comparison starts in Auto. Neither sets physical state.
  VirtualBoard.demo(this.output) : _auto = false, _temp = 26.5;
  int _phase = 0;
  final void Function(Uint8List) output;
  final _rx = LineFramer();
  bool _auto = true, _lamp = false, _plug = false, _open = false;
  bool _motion = false, _dark = false, _alarm = false;
  int _limit = 30;
  double _temp = 25;
  int _spike = 0;

  void _emit(String s) => output(ascii.encode('$s\n'));
  String _bit(bool value) => value ? '1' : '0';
  String get _door => 'DOOR:${_open ? "OPEN" : "CLOSED"}';
  String get _pir => 'PIR:${_bit(_motion)}';
  String get _ldr => 'LDR:${_dark ? "DARK" : "BRIGHT"}';
  String get _lampLine => 'LAMP:${_bit(_lamp)}';
  String get _tempLine => 'TEMP:${_temp.toStringAsFixed(1)}';
  String get _alarmLine => 'ALARM:${_bit(_alarm)}';
  String get _snapshot =>
      'MODE:${_auto ? "AUTO" : "MANUAL"},$_lampLine,PLUG:${_bit(_plug)},'
      '$_door,$_pir,$_ldr,$_tempLine,LIMIT:$_limit,$_alarmLine';

  void start() {
    _emit(_door);
    _emit(_pir);
    _emit(_ldr);
    _evaluate();
  }

  void _evaluate() {
    if (!_auto || _lamp == (_motion && _dark)) return;
    _lamp = _motion && _dark;
    _emit(_lampLine);
  }

  void receive(Uint8List bytes) {
    for (final line in _rx.add(bytes)) {
      switch (line) {
        case 'STATUS?':
          _emit(_snapshot);
        case 'LAMP:1':
        case 'LAMP:0':
          if (_auto) _emit('ACK:MODE:MANUAL');
          _auto = false;
          _lamp = line.endsWith('1');
          _emit('ACK:$_lampLine');
        case 'MODE:MANUAL':
        case 'MODE:AUTO':
          _auto = line == 'MODE:AUTO';
          _emit('ACK:$line');
          _evaluate();
        case 'PLUG:1':
        case 'PLUG:0':
          _plug = line.endsWith('1');
          _emit('ACK:$line');
        default:
          if (line.startsWith('LIMIT:')) {
            // Mirror the decimal prefix consumed by atoi for defined inputs.
            final prefix = RegExp(r'^LIMIT:\s*([+-]?\d+)').firstMatch(line);
            final value = int.tryParse(prefix?.group(1) ?? '0', radix: 10);
            if (value != null && value >= -2147483648 && value <= 2147483647) {
              _limit = value;
              _emit('ACK:LIMIT:$_limit');
            }
          }
      }
    }
  }

  void toggleDoor() {
    _open = !_open;
    _emit(_door);
  }

  void toggleMotion() {
    _motion = !_motion;
    _emit(_pir);
    _evaluate();
  }

  void toggleDark() {
    _dark = !_dark;
    _emit(_ldr);
    _evaluate();
  }

  void spike() {
    _spike = 6;
    tick();
  }

  void tick() {
    const drift = [26.5, 26.8, 26.6, 26.9, 27.1, 27.0, 27.2, 26.9, 26.8];
    sample(drift[_phase++ % drift.length] + (_spike > 0 ? 7 : 0));
    if (_spike > 0) _spike--;
  }

  void sample(double celsius) {
    _temp = celsius;
    _emit(_tempLine);
    final next = _temp > _limit;
    if (next != _alarm) {
      _alarm = next;
      _emit(_alarmLine);
    }
  }
}
