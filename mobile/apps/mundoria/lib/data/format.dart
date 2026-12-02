const _weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const _months = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

DateTime? parseDate(String? iso) {
  if (iso == null || iso.isEmpty) return null;
  return DateTime.tryParse(iso.length == 10 ? '${iso}T00:00:00' : iso);
}

String isoDate(DateTime date) =>
    '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';

/// "Sunday, 13 December"
String longDate(String? iso) {
  final date = parseDate(iso);
  if (date == null) return iso ?? '';
  return '${_weekdays[date.weekday - 1]}, ${date.day} ${_months[date.month - 1]}';
}

/// "13 December"
String dayMonth(String? iso) {
  final date = parseDate(iso);
  if (date == null) return iso ?? '';
  return '${date.day} ${_months[date.month - 1]}';
}

/// "13 December 2026"
String fullDate(String? iso) {
  final date = parseDate(iso);
  if (date == null) return iso ?? '';
  return '${date.day} ${_months[date.month - 1]} ${date.year}';
}

String monthYear(DateTime date) => '${_months[date.month - 1]} ${date.year}';

String weekdayName(DateTime date) => _weekdays[date.weekday - 1];

/// "14:00 – 17:00" from a start time and a duration in hours.
String timeRange(String start, double hours) {
  final parts = start.split(':');
  if (parts.length < 2 || hours <= 0) return start;
  final startMinutes = (int.tryParse(parts[0]) ?? 0) * 60 + (int.tryParse(parts[1]) ?? 0);
  final end = startMinutes + (hours * 60).round();
  String clock(int minutes) =>
      '${(minutes ~/ 60 % 24).toString().padLeft(2, '0')}:${(minutes % 60).toString().padLeft(2, '0')}';
  return '${clock(startMinutes)} – ${clock(end)}';
}

/// "3 hours", "2.5 hours", "1 hour"
String hoursLabel(double hours) {
  if (hours == 1) return '1 hour';
  final text = hours == hours.roundToDouble() ? hours.toStringAsFixed(0) : hours.toStringAsFixed(1);
  return '$text hours';
}

/// "2h", "2h 30m"
String hoursShort(double hours) {
  final whole = hours.floor();
  final minutes = ((hours - whole) * 60).round();
  return minutes == 0 ? '${whole}h' : '${whole}h ${minutes}m';
}

String money(int? pence) {
  final pounds = (pence ?? 0) / 100;
  return '£${pounds.toStringAsFixed(2)}';
}

/// "Today", "Yesterday", or "13 Dec".
String relativeDay(DateTime when) {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(when.year, when.month, when.day);
  final diff = today.difference(day).inDays;
  if (diff == 0) return 'Today';
  if (diff == 1) return 'Yesterday';
  return '${when.day} ${_months[when.month - 1].substring(0, 3)}';
}

String clockOf(DateTime when) =>
    '${when.hour.toString().padLeft(2, '0')}:${when.minute.toString().padLeft(2, '0')}';

String firstName(String full) {
  final trimmed = full.trim();
  if (trimmed.isEmpty) return 'there';
  return trimmed.split(RegExp(r'\s+')).first;
}
