import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import 'data/repo.dart';
import 'screens/account.dart';
import 'shell.dart';
import 'ui/theme.dart';
import 'ui/widgets.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final session = MundoriaSession(expectedRole: 'customer');
  await session.start();
  runApp(MundoriaApp(session: session));
}

class MundoriaApp extends StatelessWidget {
  const MundoriaApp({super.key, required this.session});

  final MundoriaSession session;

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
          if (!session.ready) {
            return const Scaffold(body: Center(child: CircularProgressIndicator()));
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
          if (profile == null) return GuestHome(session: session);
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
