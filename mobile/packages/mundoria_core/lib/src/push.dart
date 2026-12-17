import 'package:flutter/foundation.dart';
import 'package:onesignal_flutter/onesignal_flutter.dart';

import 'api.dart';
import 'config.dart';
import 'session.dart';

bool _started = false;

/// The extra data of the last push notification the person tapped (for
/// example `booking_id`). The app opens the matching screen and clears it.
final ValueNotifier<Map<String, dynamic>?> pushTapped = ValueNotifier(null);

/// Registers this device with OneSignal when the app id was baked into the build.
Future<void> registerPush(MundoriaSession session) async {
  const appId = MundoriaConfig.oneSignalAppId;
  if (appId.isEmpty || session.profile == null) return;
  if (!_started) {
    OneSignal.initialize(appId);
    _started = true;
    // OneSignal holds a tap that opened the app until this listener exists.
    OneSignal.Notifications.addClickListener((event) {
      pushTapped.value = Map<String, dynamic>.from(event.notification.additionalData ?? const {});
    });
    OneSignal.User.pushSubscription.addObserver((state) {
      final id = state.current.id;
      if (id == null) return;
      _savePlayer(session, id);
    });
  }
  await OneSignal.Notifications.requestPermission(true);
  final current = OneSignal.User.pushSubscription.id;
  if (current != null) await _savePlayer(session, current);
}

Future<void> _savePlayer(MundoriaSession session, String playerId) async {
  if (playerId.length < 8) return;
  try {
    await MundoriaApi(session).post('/api/profile/onesignal', {
      'playerId': playerId,
    });
  } catch (_) {}
}
