import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import 'job_page.dart';
import 'pages.dart';
import 'pro_flow.dart';

class CleanerShell extends StatefulWidget {
  const CleanerShell({
    super.key,
    required this.session,
    required this.profile,
  });

  final MundoriaSession session;
  final MundoriaProfile profile;

  @override
  State<CleanerShell> createState() => _CleanerShellState();
}

class _CleanerShellState extends State<CleanerShell> {
  int _index = 0;

  @override
  void initState() {
    super.initState();
    pushTapped.addListener(_openPush);
    // A tap that opened the app arrived before this screen existed.
    WidgetsBinding.instance.addPostFrameCallback((_) => _openPush());
  }

  @override
  void dispose() {
    pushTapped.removeListener(_openPush);
    super.dispose();
  }

  static final _uuid = RegExp(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', caseSensitive: false);

  /// Opens what a tapped push is about: the job when it names one the
  /// cleaner can see, Earnings for payout news, otherwise Home (job offers).
  Future<void> _openPush() async {
    final data = pushTapped.value;
    if (data == null || !mounted) return;
    pushTapped.value = null;
    String text(String key) => data[key] is String ? data[key] as String : '';
    final link = [text('href'), text('actionUrl'), text('link'), text('url')].firstWhere((v) => v.isNotEmpty, orElse: () => '');
    final bookingId = text('booking_id').isNotEmpty
        ? text('booking_id')
        : text('bookingId').isNotEmpty
            ? text('bookingId')
            : _uuid.firstMatch(link)?.group(0);
    if (bookingId != null) {
      Visit? visit;
      try {
        visit = await widget.session.visitById(bookingId);
      } catch (_) {}
      if (!mounted) return;
      if (visit != null) {
        openCleanerJob(context, widget.session, visit);
        return;
      }
    }
    final payout = RegExp('payout|earning|dashboard|stripe').hasMatch(link);
    setState(() => _index = payout ? 3 : 0);
  }

  @override
  Widget build(BuildContext context) {
    final pages = [
      CleanerHome(session: widget.session, profile: widget.profile),
      CleanerJobs(session: widget.session),
      CleanerDiary(session: widget.session),
      CleanerEarnings(session: widget.session),
      MundoriaAccountPage(
        profile: widget.profile,
        appName: 'Mundoria Pro',
        onSignOut: widget.session.signOut,
        actions: [
          OutlinedButton(
            onPressed: () => openCleanerInbox(context, widget.session),
            child: const Text('Messages'),
          ),
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: () => openOnboarding(context),
            child: const Text('Onboarding'),
          ),
          const SizedBox(height: 12),
        ],
      ),
    ];
    return Scaffold(
      body: SafeArea(child: pages[_index]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (index) => setState(() => _index = index),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), label: 'Home'),
          NavigationDestination(
            icon: Icon(Icons.work_outline),
            label: 'Jobs',
          ),
          NavigationDestination(
            icon: Icon(Icons.calendar_month_outlined),
            label: 'Diary',
          ),
          NavigationDestination(
            icon: Icon(Icons.payments_outlined),
            label: 'Earnings',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline),
            label: 'Account',
          ),
        ],
      ),
    );
  }
}
