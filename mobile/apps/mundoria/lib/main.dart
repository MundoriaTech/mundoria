import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import 'data/flags.dart';
import 'data/repo.dart';
import 'screens/account.dart';
import 'screens/auth.dart';
import 'screens/welcome.dart';
import 'shell.dart';
import 'ui/splash.dart';
import 'ui/theme.dart';
import 'ui/widgets.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // The app explains notifications first ("69 — Notification permission").
  askForPushOnSignIn = false;
  await AppFlags.load();
  final session = MundoriaSession(expectedRole: 'customer');
  // The version check runs alongside sign-in so it adds no wait.
  final update = checkRequiredUpdate('customer');
  await session.start();
  final required = await update;
  if (required != null) {
    runApp(MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: customerTheme(),
      builder: (context, child) => PhoneWidth(child: child!),
      home: UpdateRequiredPage(update: required),
    ));
    return;
  }
  runApp(MundoriaApp(session: session));
}

class MundoriaApp extends StatefulWidget {
  const MundoriaApp({super.key, required this.session});

  final MundoriaSession session;

  @override
  State<MundoriaApp> createState() => _MundoriaAppState();
}

class _MundoriaAppState extends State<MundoriaApp> {
  // Over Christmas the start screen shows falling snow for at least 2 seconds.
  bool _holdSplash = BrandSplash.isChristmas(DateTime.now());

  MundoriaSession get session => widget.session;

  @override
  void initState() {
    super.initState();
    if (_holdSplash) {
      Future<void>.delayed(const Duration(seconds: 2), () {
        if (mounted) setState(() => _holdSplash = false);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Mundoria',
      debugShowCheckedModeBanner: false,
      theme: customerTheme(),
      builder: (context, child) => PhoneWidth(child: child!),
      home: ListenableBuilder(
        listenable: session,
        builder: (context, _) {
          if (!session.ready || _holdSplash) {
            return const BrandSplash();
          }
          if (session.configError != null) {
            return Scaffold(
              body: Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(session.configError!, textAlign: TextAlign.center, style: MT.body),
                ),
              ),
            );
          }
          final profile = session.profile;
          // Browse and build a booking before signing in (as on the website);
          // Review and book asks for an account.
          if (profile == null) return _GuestEntry(session: session);
          // Same rule as the website: a phone number before using the account.
          if ((profile.phone ?? '').trim().isEmpty) {
            return CompleteProfileScreen(key: ValueKey('complete-${profile.id}'), repo: CustomerRepo(session));
          }
          return CustomerShell(key: ValueKey(profile.id), session: session);
        },
      ),
    );
  }
}

/// First launch shows "54 — Welcome to Mundoria"; after that, straight to Book.
class _GuestEntry extends StatefulWidget {
  const _GuestEntry({required this.session});

  final MundoriaSession session;

  @override
  State<_GuestEntry> createState() => _GuestEntryState();
}

class _GuestEntryState extends State<_GuestEntry> {
  bool _welcome = !AppFlags.instance.welcomeSeen;

  void _done() {
    AppFlags.instance.markWelcomeSeen();
    setState(() => _welcome = false);
  }

  @override
  Widget build(BuildContext context) {
    if (!_welcome) return GuestHome(session: widget.session);
    return WelcomeScreen(
      onGetStarted: _done,
      onSignIn: () {
        _done();
        Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => SignInScreen(session: widget.session)));
      },
    );
  }
}
