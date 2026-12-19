import 'package:flutter/foundation.dart';
import 'package:onesignal_flutter/onesignal_flutter.dart';

import 'api.dart';
import 'config.dart';
import 'session.dart';

bool _started = false;

/// When false, signing in registers the device without showing the
/// system permission prompt; the app asks later with its own explanation
/// screen and [requestPushPermission].
bool askForPushOnSignIn = true;

/// Whether push can be used in this build (OneSignal app id baked in).
bool get pushAvailable => MundoriaConfig.oneSignalAppId.isNotEmpty && _started;

/// Whether the person has already allowed notifications.
bool get pushPermissionGranted => pushAvailable && OneSignal.Notifications.permission;

/// Shows the system notification prompt. True when allowed.
Future<bool> requestPushPermission() async {
  if (!pushAvailable) return false;
  return OneSignal.Notifications.requestPermission(true);
}

/// The extra data of the last push notification the person tapped (for
/// example `booking_id`). The app opens the matching screen and clears it.
final ValueNotifier<Map<String, dynamic>?> pushTapped = ValueNotifier(null);

/// Registers this device with OneSignal when the app id was baked into the
/// build, and signs it in with the person's signed push id from the server,
/// so pushes reach every phone they use and stop when they sign out.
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
      if (id == null || _session?.profile == null) return;
      _enrol(_session!, id);
    });
  }
  _session = session;
  if (askForPushOnSignIn) await OneSignal.Notifications.requestPermission(true);
  await _enrol(session, OneSignal.User.pushSubscription.id);
}

/// Stops this device getting the signed-out person's pushes.
Future<void> unregisterPush() async {
  _session = null;
  _signedInAs = null;
  if (!_started) return;
  try {
    await OneSignal.logout();
  } catch (_) {}
}

MundoriaSession? _session;
String? _signedInAs;

Future<void> _enrol(MundoriaSession session, String? playerId) async {
  try {
    final response = await MundoriaApi(session).post('/api/profile/onesignal', {
      if (playerId != null && playerId.length >= 8) 'playerId': playerId,
    });
    final externalId = response is Map ? response['externalId'] : null;
    if (externalId is String && externalId.isNotEmpty && externalId != _signedInAs) {
      await OneSignal.login(externalId);
      _signedInAs = externalId;
    }
  } catch (_) {}
}
