import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

/// Small on-device switches (welcome seen, notification prompt shown),
/// kept in one JSON file in the app's private support folder.
class AppFlags {
  AppFlags._(this._file, this._values);

  /// Defaults to "everything seen" so tests and failures never block the app.
  static AppFlags instance = AppFlags._(null, {'welcomeSeen': true, 'pushAsked': true});

  final File? _file;
  final Map<String, dynamic> _values;

  static Future<void> load() async {
    try {
      final dir = await getApplicationSupportDirectory();
      final file = File('${dir.path}/flags.json');
      final values = await file.exists() ? Map<String, dynamic>.from(jsonDecode(await file.readAsString()) as Map) : <String, dynamic>{};
      instance = AppFlags._(file, values);
    } catch (_) {
      // Keep the safe defaults.
    }
  }

  bool get welcomeSeen => _values['welcomeSeen'] == true;
  bool get pushAsked => _values['pushAsked'] == true;

  Future<void> markWelcomeSeen() => _set('welcomeSeen');
  Future<void> markPushAsked() => _set('pushAsked');

  Future<void> _set(String key) async {
    _values[key] = true;
    try {
      await _file?.writeAsString(jsonEncode(_values));
    } catch (_) {}
  }
}
