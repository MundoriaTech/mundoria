import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import 'data/repo.dart';
import 'screens/account.dart';
import 'screens/bookings.dart';
import 'screens/home.dart';
import 'screens/messages.dart';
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
                    _Tab(icon: Icons.add_circle_outline_rounded, selectedIcon: Icons.add_circle_rounded, label: 'Book', selected: _index == 0, onTap: () => goTo(0)),
                    _Tab(icon: Icons.chat_bubble_outline_rounded, selectedIcon: Icons.chat_bubble_rounded, label: 'Messages', selected: _index == 1, onTap: () => goTo(1, refresh: true)),
                    _Tab(icon: Icons.event_available_outlined, selectedIcon: Icons.event_available_rounded, label: 'Bookings', selected: _index == 2, onTap: () => goTo(2, refresh: true)),
                    _Tab(icon: Icons.person_outline_rounded, selectedIcon: Icons.person_rounded, label: 'My account', selected: _index == 3, onTap: () => goTo(3)),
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
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(selected ? selectedIcon : icon, color: selected ? MC.purple : MC.plum, size: 26),
            AnimatedSize(
              duration: const Duration(milliseconds: 150),
              child: selected
                  ? Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text(label, style: MT.caption.copyWith(color: MC.plum, fontWeight: FontWeight.w600)),
                    )
                  : const SizedBox.shrink(),
            ),
          ],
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
