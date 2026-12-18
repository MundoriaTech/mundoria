import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mundoria/data/catalog.dart';
import 'package:mundoria/data/models.dart';
import 'package:mundoria/data/repo.dart';
import 'package:mundoria/screens/after_clean.dart';
import 'package:mundoria/screens/auth.dart';
import 'package:mundoria/screens/booking_detail.dart';
import 'package:mundoria/screens/booking_flow.dart';
import 'package:mundoria/screens/contact.dart';
import 'package:mundoria/screens/help.dart';
import 'package:mundoria/screens/welcome.dart';
import 'package:mundoria/screens/home.dart';
import 'package:mundoria/screens/manage.dart';
import 'package:mundoria/screens/offers.dart';
import 'package:mundoria/screens/prepare.dart';
import 'package:mundoria/screens/support.dart';
import 'package:mundoria/ui/address_search.dart';
import 'package:mundoria/ui/theme.dart';
import 'package:mundoria/ui/widgets.dart';
import 'package:mundoria_core/mundoria_core.dart';

/// Renders every screen that can be built without the network, at the
/// Figma reference size (390 × 844), so layout errors and overflows fail CI.
void main() {
  setUpAll(() async {
    // Real fonts, so text measures as it will on a phone.
    const dir = '../../packages/mundoria_core/fonts';
    for (final (family, files) in const [
      ('Sora', ['Regular', 'Medium', 'SemiBold', 'Bold']),
      ('Poppins', ['Regular', 'Medium', 'SemiBold', 'Bold']),
    ]) {
      final loader = FontLoader('packages/mundoria_core/$family');
      for (final weight in files) {
        loader.addFont(File('$dir/$family-$weight.ttf').readAsBytes().then((bytes) => ByteData.view(bytes.buffer)));
      }
      await loader.load();
    }
  });

  final session = MundoriaSession(expectedRole: 'customer');
  final repo = CustomerRepo(session);

  BookingDetail detail({
    String status = 'confirmed',
    bool cleaner = true,
    bool recurring = true,
    Map<String, dynamic>? extraTime,
    Map<String, dynamic>? proposal,
    String? actualStart,
    String paymentStatus = 'held',
  }) {
    return BookingDetail({
      'booking': {
        'id': '00000000-0000-0000-0000-000000000001',
        'status': status,
        'serviceType': 'regular',
        'serviceName': 'Regular Cleaning',
        'date': '2026-12-13',
        'time': '14:00',
        'durationHours': 3,
        'isRecurring': recurring,
        'recurrencePattern': recurring ? 'fortnightly' : null,
        'amountTotalPence': 6600,
        'discountPence': 0,
        'tipPence': 0,
        'paymentStatus': paymentStatus,
        'reference': 'MUN-A1B2C3',
        'priorityAreas': ['Kitchen', 'Bathrooms'],
        'priorityNote': 'Worktops please',
        'accessInstructions': 'Key safe. Code 1234',
        'actualStartTime': actualStart,
        'cancelledAt': status == 'cancelled' ? '2026-12-11T10:00:00Z' : null,
        'cancellationReason': status == 'cancelled' ? 'My plans have changed' : null,
        'address': {'label': 'Home', 'line1': '24 Example Road', 'city': 'Birmingham', 'postcode': 'B1 1AA'},
      },
      'can': {'cancel': true, 'reschedule': true, 'changeCleaner': true, 'rate': status == 'completed', 'reportIssue': status == 'completed'},
      'cleaner': cleaner
          ? {'id': '00000000-0000-0000-0000-000000000002', 'name': 'Sarah M.', 'rating': 4.9, 'completedCleans': 128, 'yearsExperience': 3, 'favourite': false}
          : null,
      'addOns': [
        {'id': 'inside_oven', 'label': 'Oven cleaning', 'amountPence': 1000},
      ],
      'extraTime': extraTime,
      'proposal': proposal,
      'openCases': 0,
      'rated': false,
      'routine': recurring
          ? {
              'pattern': 'fortnightly',
              'pauseEndsOn': null,
              'pauseStartsOn': null,
              'rootId': '00000000-0000-0000-0000-000000000001',
              'upcoming': [
                {'id': '00000000-0000-0000-0000-000000000001', 'date': '2026-12-13', 'time': '14:00', 'status': 'confirmed'},
                {'id': '00000000-0000-0000-0000-000000000003', 'date': '2026-12-27', 'time': '14:00', 'status': 'pending_match'},
              ],
            }
          : null,
    });
  }

  Future<void> pump(WidgetTester tester, Widget screen) async {
    // Defaults to the Figma reference size; override with
    // --dart-define=SCREEN=360x780 --dart-define=TEXT_SCALE=1.3
    const screenSize = String.fromEnvironment('SCREEN', defaultValue: '390x844');
    const textScale = String.fromEnvironment('TEXT_SCALE', defaultValue: '1');
    final parts = screenSize.split('x').map(double.parse).toList();
    tester.view.devicePixelRatio = 3;
    tester.view.physicalSize = Size(parts[0] * 3, parts[1] * 3);
    tester.platformDispatcher.textScaleFactorTestValue = double.parse(textScale);
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await tester.pumpWidget(MaterialApp(theme: customerTheme(), builder: (context, child) => PhoneWidth(child: child!), home: screen));
    await tester.pump(const Duration(milliseconds: 300));
  }

  final cases = <String, Widget Function()>{
    'sign in': () => SignInScreen(session: session),
    'create account': () => CreateAccountScreen(session: session),
    'forgot password': () => ForgotPasswordScreen(session: session),
    'home (signed out)': () => Scaffold(body: BookHome(repo: repo)),
    'offers (signed out)': () => OffersRewardsScreen(repo: repo),
    'refer a friend': () => const ReferFriendScreen(code: 'MUN4F7K2Q'),
    'help centre (offline)': () => HelpCentreScreen(repo: repo),
    'contact us': () => ContactUsScreen(repo: repo),
    'request callback': () => CallbackScreen(repo: repo),
    'legal': () => const LegalScreen(),
    'update required': () => const UpdateRequiredPage(update: RequiredUpdate('https://example.com')),
    'booking error': () => BookingErrorScreen(repo: repo),
    'welcome': () => WelcomeScreen(onGetStarted: () {}, onSignIn: () {}),
    'notification permission': () => const NotificationPermissionScreen(),
    'offline error': () => Scaffold(body: ListView(children: const [MErrorView(message: 'ClientException with SocketException: Failed host lookup', onRetry: _noop)])),
    'help article': () => HelpArticleScreen(repo: repo, all: const [], article: const HelpArticle(
          title: 'How do I cancel my booking?',
          slug: 'cancel',
          topic: 'Booking issues',
          summary: 'Cancel from Manage booking, free up to 24 hours before.',
          body: 'You can cancel any upcoming clean from **Manage booking**.\n\n## Before you cancel\n- Check the date\n- Think about [rescheduling](/help/article/reschedule) instead\n\n> **Tip:** cancelling 24 hours or more before is free.\n\n| Notice | Charge |\n| --- | --- |\n| 24 hours or more | Free |\n| Under 24 hours | 50% |\n\n1. Open the booking\n2. Tap Cancel',
        )),
    'discovery house': () => ServiceDiscovery(repo: repo, group: groupFor('house')),
    'discovery office': () => ServiceDiscovery(repo: repo, group: groupFor('office')),
    'matching': () => BookingDetailScreen(repo: repo, bookingId: 'x', initial: detail(status: 'pending_match', cleaner: false)),
    'suggested time': () => BookingDetailScreen(
          repo: repo,
          bookingId: 'x',
          initial: detail(status: 'pending_match', cleaner: false, proposal: {
            'id': 'p',
            'cleaner': {'id': 'c', 'name': 'Sarah', 'rating': 5.0},
            'original': {'date': '2026-12-13', 'time': '14:00'},
            'proposed': {'date': '2026-12-13', 'time': '16:00'},
            'note': 'I can do later that day',
            'stillOpen': true,
          }),
        ),
    'no cleaner': () => BookingDetailScreen(repo: repo, bookingId: 'x', initial: detail(status: 'cancelled', cleaner: false).withReason('No cleaner available')),
    'payment issue': () => BookingDetailScreen(repo: repo, bookingId: 'x', initial: detail(status: 'awaiting_payment')),
    'confirmed': () => BookingDetailScreen(repo: repo, bookingId: 'x', initial: detail()),
    'on the way': () => BookingDetailScreen(repo: repo, bookingId: 'x', initial: detail(status: 'cleaner_en_route')),
    'arrived': () => BookingDetailScreen(repo: repo, bookingId: 'x', initial: detail(status: 'in_progress')),
    'in progress + extra time': () => BookingDetailScreen(
          repo: repo,
          bookingId: 'x',
          initial: detail(
            status: 'in_progress',
            actualStart: DateTime.now().subtract(const Duration(minutes: 76)).toUtc().toIso8601String(),
            extraTime: {'id': 'e', 'minutes': 60, 'amountPence': 2200, 'reason': 'The oven needs longer'},
          ),
        ),
    'awaiting confirmation': () => BookingDetailScreen(repo: repo, bookingId: 'x', initial: detail(status: 'awaiting_customer_confirmation')),
    'completed': () => BookingDetailScreen(repo: repo, bookingId: 'x', initial: detail(status: 'completed', paymentStatus: 'released')),
    'cancelled': () => BookingDetailScreen(repo: repo, bookingId: 'x', initial: detail(status: 'cancelled')),
    'cleaning plan': () => CleaningPlanScreen(detail: detail()),
    'priorities': () => PrioritiesScreen(repo: repo, detail: detail()),
    'access': () => AccessScreen(repo: repo, detail: detail()),
    'reschedule': () => RescheduleScreen(repo: repo, detail: detail()),
    'duration': () => DurationScreen(repo: repo, detail: detail()),
    'skip': () => SkipScreen(repo: repo, detail: detail(), visitId: 'v', date: '2026-12-27', time: '14:00'),
    'frequency': () => FrequencyScreen(repo: repo, detail: detail()),
    'pause': () => PauseScreen(repo: repo, detail: detail()),
    'restart': () => RestartScreen(repo: repo, detail: detail()),
    'change cleaner': () => ChangeCleanerScreen(repo: repo, detail: detail()),
    'cancel': () => CancelScreen(repo: repo, detail: detail()),
    'refund refunded': () => RefundStatusScreen(repo: repo, detail: detail(status: 'cancelled', paymentStatus: 'refunded')),
    'refund charge': () => RefundStatusScreen(repo: repo, detail: detail(status: 'cancelled', paymentStatus: 'released')),
    'refund released': () => RefundStatusScreen(repo: repo, detail: detail(status: 'cancelled', paymentStatus: 'unpaid')),
    'changes requested': () => const ResultPage(art: 'change_request', title: 'Changes requested.', body: 'We’ll let you know.'),
    'rate': () => RateScreen(repo: repo, detail: detail(status: 'completed')),
    'tip': () => TipScreen(repo: repo, detail: detail(status: 'completed')),
    'payment confirmation': () => PaymentConfirmationScreen(repo: repo, detail: detail(status: 'completed', paymentStatus: 'released')),
    'receipt': () => ReceiptScreen(repo: repo, detail: detail(status: 'completed', paymentStatus: 'released')),
    'sos': () => SosScreen(repo: repo, detail: detail(status: 'in_progress')),
    'report issue': () => ReportIssueFlow(repo: repo, detail: detail(status: 'completed')),
    'booking received': () => BookingReceivedScreen(
          repo: repo,
          bookingId: 'x',
          draft: BookingDraft(serviceFor('regular')!)
            ..date = DateTime(2026, 12, 13)
            ..times.addAll(['14:00', '14:30']),
        ),
  };

  for (final entry in cases.entries) {
    testWidgets('renders ${entry.key}', (tester) async {
      await pump(tester, entry.value());
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('booking flow steps render and advance', (tester) async {
    await pump(tester, BookingFlow(repo: _AddressRepo(session), service: serviceFor('regular')!));
    // Like a person would: bring the target to the middle of the screen
    // (clear of the sticky Continue bar), let it settle, then tap.
    Future<void> tapIn(Finder finder) async {
      await tester.dragUntilVisible(finder, find.byType(Scrollable).first, const Offset(0, -80));
      final element = tester.element(finder);
      if (Scrollable.maybeOf(element) != null) {
        await Scrollable.ensureVisible(element, alignment: 0.5);
      }
      await tester.pump(const Duration(milliseconds: 600));
      await tester.tap(finder);
      await tester.pump(const Duration(milliseconds: 300));
    }

    Future<void> next() async {
      await tester.tap(find.text('Continue').last);
      await tester.pump(const Duration(milliseconds: 600));
      expect(tester.takeException(), isNull);
    }

    // Page 1: the address is searched and picked, as on the website.
    expect(find.text('Where will your cleaning take place?'), findsOneWidget);
    await tester.enterText(find.byType(TextField).first, '24 Example Road B1');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pump();
    await tapIn(find.text('24 Example Road, Birmingham, B1 1AA, United Kingdom'));
    expect(find.text('Birmingham · B1 1AA'), findsOneWidget);
    // Like the website, no length is preselected.
    expect(find.text('Choose how long you need to continue.'), findsOneWidget);
    await tapIn(find.text('Ironing'));
    await tapIn(find.text('3h'));
    await tapIn(find.text('Cleaning products'));
    await next();

    // Page 2: date, arrival time, frequency (preselected for regular), pets.
    expect(find.text('When suits you?'), findsOneWidget);
    final day = DateTime.now().add(const Duration(days: 5));
    if (day.month != DateTime.now().add(const Duration(days: 2)).month) {
      await tapIn(find.byIcon(Icons.chevron_right_rounded).first);
    }
    await tapIn(find.text('${day.day}').last);
    await tapIn(find.text('09:00').first);
    // Regular cleaning must repeat: fortnightly is preselected, weekly offered.
    await tapIn(find.text('Weekly'));
    await tapIn(find.text('No pets'));
    await next();

    // Page 3: the note, then review asks a signed-out customer to sign in.
    expect(find.text('Anything we should know?'), findsOneWidget);
    await next();
    expect(find.text('Almost there.'), findsOneWidget);
  });

  testWidgets('address search asks for the house number when the suggestion has none', (tester) async {
    PickedAddress? picked;
    await pump(
      tester,
      Scaffold(
        body: ListView(
          padding: const EdgeInsets.all(20),
          children: [AddressSearch(lookup: _AddressRepo(session).lookupAddress, onChanged: (a) => picked = a)],
        ),
      ),
    );
    await tester.enterText(find.byType(TextField).first, 'Example Road B1');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pump();
    Future<void> show(Finder finder) async {
      await tester.pump(const Duration(milliseconds: 600));
      await tester.dragUntilVisible(finder, find.byType(Scrollable).first, const Offset(0, -80));
      await tester.ensureVisible(finder);
      await tester.pump(const Duration(milliseconds: 600));
    }
    await show(find.text('Example Road, Birmingham, B1 1AA, United Kingdom'));
    await tester.tap(find.text('Example Road, Birmingham, B1 1AA, United Kingdom'));
    await tester.pump();
    expect(find.text('House or flat number / name'), findsOneWidget);
    await show(find.text('Use this address'));
    await tester.tap(find.text('Use this address'));
    await tester.pump();
    await show(find.text('Add your house or flat number (or house name).'));
    expect(find.text('Add your house or flat number (or house name).'), findsOneWidget);
    await show(find.byType(TextField).at(1));
    await tester.enterText(find.byType(TextField).at(1), 'Flat 2');
    await show(find.text('Use this address'));
    await tester.tap(find.text('Use this address'));
    await tester.pump();
    expect(picked?.line1, 'Flat 2, Example Road, Birmingham, B1 1AA');
    await show(find.text('Birmingham · B1 1AA'));
    expect(find.text('Birmingham · B1 1AA'), findsOneWidget);
  });
}

/// Canned address search results (the real one needs the network).
class _AddressRepo extends CustomerRepo {
  _AddressRepo(super.session);

  @override
  Future<(List<Map<String, dynamic>>, Map<String, dynamic>)> lookupAddress(String query) async {
    final numbered = query.startsWith('24');
    return (
      [
        {
          'city': 'Birmingham',
          'postcode': 'B1 1AA',
          'street': 'Example Road',
          'housenumber': numbered ? '24' : '',
          'formatted': numbered ? '24 Example Road, Birmingham, B1 1AA, United Kingdom' : 'Example Road, Birmingham, B1 1AA, United Kingdom',
          'line2': 'Birmingham, B1 1AA, United Kingdom',
          'lat': 52.48,
          'lon': -1.9,
        },
      ],
      <String, dynamic>{},
    );
  }
}

extension on BookingDetail {
  BookingDetail withReason(String reason) {
    final copy = Map<String, dynamic>.from(json);
    copy['booking'] = {...asMap(json['booking']), 'cancellationReason': reason};
    return BookingDetail(copy);
  }
}

void _noop() {}
