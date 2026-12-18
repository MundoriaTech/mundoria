import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import 'data/flags.dart';
import 'data/repo.dart';
import 'screens/account.dart';
import 'screens/booking_detail.dart';
import 'screens/bookings.dart';
import 'screens/home.dart';
import 'screens/messages.dart';
import 'screens/support.dart';
import 'screens/welcome.dart';
import 'ui/widgets.dart';

/// The four tabs from the Figma "Navigation / Bottom tabs" component:
/// Book · Messages · Bookings · My account, on a floating pill.
class CustomerShell extends StatefulWidget {
  const CustomerShell({super.key, required this.session});

  final MundoriaSession session;

  @override
  State<CustomerShell> createState() => CustomerShellState();

  static CustomerShellState? of(BuildContext context) => context.findAncestorStateOfType<CustomerShellState>();
}

class CustomerShellState extends State<CustomerShell> {
  late final CustomerRepo repo = CustomerRepo(widget.session);
  int _index = 0;
  final _keys = List.generate(4, (_) => UniqueKey());

  @override
  void initState() {
    super.initState();
    pushTapped.addListener(_openPush);
    // A tap that opened the app arrives before this screen exists.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _openPush();
      _askForNotifications();
    });
  }

  @override
  void dispose() {
    pushTapped.removeListener(_openPush);
    super.dispose();
  }

  static final _uuid = RegExp(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', caseSensitive: false);

  /// Opens what a tapped push notification is about, the same way as the
  /// Notifications list: a support case, a booking's messages, or a booking.
  void _openPush() {
    final data = pushTapped.value;
    if (data == null || !mounted) return;
    pushTapped.value = null;
    String? text(String key) {
      final value = data[key];
      return value is String && value.isNotEmpty ? value : null;
    }

    final link = text('link') ?? text('actionUrl') ?? text('bookingUrl') ?? text('url') ?? '';
    final disputeId = text('dispute_id') ?? text('disputeId');
    final bookingId = text('booking_id') ?? text('bookingId') ?? _uuid.firstMatch(link)?.group(0);
    final Widget? screen = disputeId != null
        ? CaseScreen(repo: repo, caseId: disputeId)
        : bookingId == null
            ? null
            : link.contains('/messages')
                ? ConversationScreen(repo: repo, bookingId: bookingId)
                : BookingDetailScreen(repo: repo, bookingId: bookingId);
    if (screen == null) return;
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));
  }

  /// Once per phone, after signing in: explain, then the system prompt.
  void _askForNotifications() {
    if (!mounted || !pushAvailable || pushPermissionGranted || AppFlags.instance.pushAsked) return;
    AppFlags.instance.markPushAsked();
    Navigator.of(context).push(MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => const NotificationPermissionScreen()));
  }

  void goTo(int index, {bool refresh = false}) {
    setState(() {
      _index = index;
      if (refresh) _keys[index] = UniqueKey();
    });
  }

  /// Rebuild every tab (after a booking or a change elsewhere).
  void refreshAll() {
    setState(() {
      for (var i = 0; i < _keys.length; i++) {
        _keys[i] = UniqueKey();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final pages = [
      BookHome(key: _keys[0], repo: repo),
      MessagesInbox(key: _keys[1], repo: repo),
      BookingsScreen(key: _keys[2], repo: repo),
      AccountScreen(key: _keys[3], repo: repo),
    ];
    return Scaffold(
      extendBody: true,
      body: IndexedStack(index: _index, children: pages),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(40),
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 16, sigmaY: 16),
              child: Container(
                height: 68,
                decoration: BoxDecoration(
                  color: Colors.white.withOpacity(0.92),
                  borderRadius: BorderRadius.circular(40),
                  border: Border.all(color: MC.divider),
                  boxShadow: [
                    BoxShadow(color: MC.plum.withOpacity(0.08), blurRadius: 24, offset: const Offset(0, 8)),
                  ],
                ),
                child: Row(
                  children: [
                    _Tab(
                        icon: Icons.add_circle_outline_rounded,
                        selectedIcon: Icons.add_circle_rounded,
                        label: 'Book',
                        selected: _index == 0,
                        onTap: () => goTo(0)),
                    _Tab(
                        icon: Icons.chat_bubble_outline_rounded,
                        selectedIcon: Icons.chat_bubble_rounded,
                        label: 'Messages',
                        selected: _index == 1,
                        onTap: () => goTo(1, refresh: true)),
                    _Tab(
                        icon: Icons.event_available_outlined,
                        selectedIcon: Icons.event_available_rounded,
                        label: 'Bookings',
                        selected: _index == 2,
                        onTap: () => goTo(2, refresh: true)),
                    _Tab(
                        icon: Icons.person_outline_rounded,
                        selectedIcon: Icons.person_rounded,
                        label: 'My account',
                        selected: _index == 3,
                        onTap: () => goTo(3)),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Tab extends StatelessWidget {
  const _Tab({required this.icon, required this.selectedIcon, required this.label, required this.selected, required this.onTap});

  final IconData icon;
  final IconData selectedIcon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: InkResponse(
        onTap: onTap,
        radius: 36,
        child: Semantics(
          label: label,
          selected: selected,
          button: true,
          excludeSemantics: true,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              AnimatedContainer(
                duration: const Duration(milliseconds: 150),
                padding: const EdgeInsets.all(4),
                decoration: BoxDecoration(color: selected ? MC.lilac : Colors.transparent, shape: BoxShape.circle),
                child: Icon(selected ? selectedIcon : icon, color: selected ? MC.purple : MC.ink, size: 24),
              ),
              AnimatedSize(
                duration: const Duration(milliseconds: 150),
                child: selected
                    ? Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(label, style: MT.caption.copyWith(color: MC.ink, fontWeight: FontWeight.w600)),
                      )
                    : const SizedBox.shrink(),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Signed out: the Book tab on its own, with Sign in at the top. People can
/// browse and build a booking; Review and book asks them to sign in.
class GuestHome extends StatefulWidget {
  const GuestHome({super.key, required this.session});

  final MundoriaSession session;

  @override
  State<GuestHome> createState() => _GuestHomeState();
}

class _GuestHomeState extends State<GuestHome> {
  late final CustomerRepo repo = CustomerRepo(widget.session);

  @override
  Widget build(BuildContext context) => Scaffold(body: BookHome(repo: repo));
}
