import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mundoria/main.dart';
import 'package:mundoria/ui/splash.dart';
import 'package:mundoria_core/mundoria_core.dart';

void main() {
  testWidgets('Mundoria asks for Supabase keys when they are missing', (tester) async {
    final session = MundoriaSession(expectedRole: 'customer');
    await session.start();
    await tester.pumpWidget(MundoriaApp(session: session));
    // Over Christmas the start screen is held for 2 seconds.
    await tester.pump(const Duration(seconds: 2));
    expect(find.textContaining('SUPABASE_URL'), findsOneWidget);
  });

  test('the festive start screen runs from 1 December to 6 January', () {
    expect(BrandSplash.isChristmas(DateTime(2026, 11, 30)), isFalse);
    expect(BrandSplash.isChristmas(DateTime(2026, 12, 1)), isTrue);
    expect(BrandSplash.isChristmas(DateTime(2026, 12, 25)), isTrue);
    expect(BrandSplash.isChristmas(DateTime(2027, 1, 6)), isTrue);
    expect(BrandSplash.isChristmas(DateTime(2027, 1, 7)), isFalse);
  });

  testWidgets('start screen shows the Santa hat only at Christmas', (tester) async {
    Iterable<String> assets() => tester
        .widgetList<Image>(find.byType(Image))
        .map((image) => (image.image as AssetImage).assetName);
    await tester.pumpWidget(MaterialApp(home: BrandSplash(now: DateTime(2026, 12, 21))));
    expect(assets(), contains('assets/art/splash_mark_xmas.png'));
    await tester.pumpWidget(MaterialApp(home: BrandSplash(now: DateTime(2027, 1, 7))));
    expect(assets(), contains('assets/art/splash_mark.png'));
    expect(assets(), isNot(contains('assets/art/splash_mark_xmas.png')));
  });
}
