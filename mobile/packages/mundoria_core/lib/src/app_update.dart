import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';

import 'config.dart';
import 'stripe_pay.dart';

/// Where to send someone whose app is older than the minimum set in the
/// website's admin Settings ("Phone apps: required version").
class RequiredUpdate {
  const RequiredUpdate(this.storeUrl);
  final String storeUrl;
}

/// The installed app version, e.g. "1.0.0".
Future<String> installedAppVersion() async {
  try {
    return (await PackageInfo.fromPlatform()).version;
  } catch (_) {
    return '';
  }
}

/// True when [current] is older than [minimum] ("1.2.0" style).
bool versionIsOlder(String current, String minimum) {
  List<int> parts(String v) => v.split('+').first.split('.').map((p) => int.tryParse(p) ?? 0).toList();
  final a = parts(current);
  final b = parts(minimum);
  for (var i = 0; i < 3; i++) {
    final x = i < a.length ? a[i] : 0;
    final y = i < b.length ? b[i] : 0;
    if (x != y) return x < y;
  }
  return false;
}

/// Null unless this app must be updated. [app] is "customer" or "pro".
/// Any failure (offline, slow, odd data) lets the app open as normal.
Future<RequiredUpdate?> checkRequiredUpdate(String app) async {
  try {
    final response = await http
        .get(Uri.parse('${MundoriaConfig.apiBase}/api/app/config'))
        .timeout(const Duration(seconds: 4));
    if (response.statusCode != 200) return null;
    final config = jsonDecode(response.body);
    if (config is! Map || config[app] is! Map) return null;
    final entry = config[app] as Map;
    final minimum = entry['minVersion'];
    if (minimum is! String || minimum.isEmpty) return null;
    final current = await installedAppVersion();
    if (current.isEmpty || !versionIsOlder(current, minimum)) return null;
    final store = Platform.isIOS ? entry['iosUrl'] : entry['androidUrl'];
    return RequiredUpdate(store is String && store.isNotEmpty ? store : MundoriaConfig.apiBase);
  } catch (_) {
    return null;
  }
}

/// "67 — Update required": the whole app until they update.
class UpdateRequiredPage extends StatelessWidget {
  const UpdateRequiredPage({super.key, required this.update});

  final RequiredUpdate update;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 24, 24, 16),
          child: Column(
            children: [
              Expanded(
                child: Center(
                  child: SingleChildScrollView(
                    child: Column(
                      children: [
                        Icon(Icons.sync_rounded, size: 64, color: theme.colorScheme.primary),
                        const SizedBox(height: 24),
                        Text('A fresh update is ready.', style: theme.textTheme.headlineSmall, textAlign: TextAlign.center),
                        const SizedBox(height: 10),
                        Text('Update Mundoria to continue using the app.', style: theme.textTheme.bodyMedium, textAlign: TextAlign.center),
                      ],
                    ),
                  ),
                ),
              ),
              SizedBox(
                width: double.infinity,
                height: 56,
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF19171D),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  onPressed: () => openExternalUrl(update.storeUrl).catchError((_) {}),
                  child: const Text('Update app'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
