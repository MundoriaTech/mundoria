String? ukBookingMobile(String? phone) {
  final number = (phone ?? '').replaceAll(RegExp(r'[\s().-]'), '');
  final match = RegExp(r'^(?:(?:\+44|0044|44)0?|0)?(7[1-57-9]\d{8})$').firstMatch(number);
  return match == null ? null : '+44${match.group(1)}';
}

class MundoriaProfile {
  const MundoriaProfile({
    required this.id,
    required this.fullName,
    required this.email,
    required this.role,
    this.avatarUrl,
    this.phone,
    this.referralCode,
    this.emailNotifications = true,
    this.pushNotifications = true,
    this.smsNotifications = false,
    this.bookingSmsOptedInAt,
  });

  final String id;
  final String fullName;
  final String email;
  final String role;
  final String? avatarUrl;
  final String? phone;
  final String? referralCode;
  final bool emailNotifications;
  final bool pushNotifications;
  final bool smsNotifications;
  final String? bookingSmsOptedInAt;

  String get firstName {
    final trimmed = fullName.trim();
    if (trimmed.isEmpty) return 'there';
    return trimmed.split(RegExp(r'\s+')).first;
  }

  factory MundoriaProfile.fromRow(Map<String, dynamic> row) {
    final prefs = row['notification_preferences'];
    final consent = prefs is Map ? prefs['booking_sms'] : null;
    final mobile = ukBookingMobile(row['phone'] as String?);
    final at = consent is Map ? consent['optedInAt'] : null;
    final optedIn = mobile != null && consent is Map && consent['phone'] == mobile &&
        at is String && DateTime.tryParse(at) != null && _pref(prefs, 'sms', false);
    return MundoriaProfile(
      id: row['id'] as String,
      fullName: row['full_name'] as String? ?? '',
      email: row['email'] as String? ?? '',
      role: row['role'] as String? ?? '',
      avatarUrl: row['avatar_url'] as String?,
      phone: row['phone'] as String?,
      referralCode: row['referral_code'] as String?,
      emailNotifications: _pref(row['notification_preferences'], 'email', true),
      pushNotifications: _pref(row['notification_preferences'], 'push', true),
      smsNotifications: row['role'] == 'customer' ? optedIn : _pref(prefs, 'sms', false),
      bookingSmsOptedInAt: optedIn ? at as String : null,
    );
  }
}

bool _pref(Object? raw, String key, bool fallback) {
  if (raw is! Map || !raw.containsKey(key)) return fallback;
  return raw[key] == true;
}
