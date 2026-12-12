import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mundoria_core/mundoria_core.dart';
import 'package:mundoria_pro/main.dart';
import 'package:mundoria_pro/pro_flow.dart';

void main() {
  testWidgets('Mundoria Pro asks for Supabase keys when they are missing', (tester) async {
    final session = MundoriaSession(expectedRole: 'cleaner');
    await session.start();
    await tester.pumpWidget(MundoriaProApp(session: session));
    expect(find.textContaining('SUPABASE_URL'), findsOneWidget);
  });

  testWidgets('Onboarding opens the shared cleaner flow in the browser', (tester) async {
    String? opened;
    await tester.pumpWidget(MaterialApp(
      home: OnboardingPage(openUrl: (url) async {
        opened = url;
      }),
    ));
    await tester.tap(find.text('Open onboarding in browser'));
    await tester.pumpAndSettle();

    expect(Uri.parse(opened!).path, '/cleaner/dashboard');
    expect(find.text('Skills check'), findsNothing);
  });
}
