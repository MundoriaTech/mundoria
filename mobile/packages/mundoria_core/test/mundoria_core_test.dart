import 'package:flutter_test/flutter_test.dart';
import 'package:mundoria_core/mundoria_core.dart';

void main() {
  test('booking texts require a saved opt-in for the current mobile', () {
    final row = <String, dynamic>{
      'id': 'demo',
      'role': 'customer',
      'phone': '07700 900123',
      'notification_preferences': {'sms': true},
    };
    expect(MundoriaProfile.fromRow(row).smsNotifications, isFalse);
    row['notification_preferences'] = {
      'sms': true,
      'booking_sms': {'phone': '+447700900123', 'optedInAt': '2026-12-13T12:00:00Z'},
    };
    expect(MundoriaProfile.fromRow(row).smsNotifications, isTrue);
    row['phone'] = '07700 900124';
    expect(MundoriaProfile.fromRow(row).smsNotifications, isFalse);
    expect(ukBookingMobile('0121 000 1234'), isNull);
  });

  test('formats money in pounds and labels a service', () {
    expect(formatPence(4500), '£45.00');
    expect(serviceLabel('deep_clean'), 'Deep Cleaning');
    expect(statusLabel('cleaner_en_route'), 'On the way');
  });

  test('keeps upcoming visits and drops closed ones', () {
    const open = Visit(
      id: '1',
      status: 'confirmed',
      serviceType: 'regular',
      date: '2026-10-06',
      startTime: '09:00:00',
    );
    const done = Visit(
      id: '2',
      status: 'completed',
      serviceType: 'regular',
      date: '2026-10-06',
      startTime: '11:00:00',
    );
    final upcoming = upcomingVisits([done, open], fromDate: '2026-10-05');
    expect(upcoming.map((visit) => visit.id), ['1']);
    expect(formatVisitWhen('2026-10-06', '09:00:00'), '6 Oct · 09:00');
  });
}
