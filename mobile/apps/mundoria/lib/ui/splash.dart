import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// The start screen: white and gold Mundoria lockup on the brand purple
/// gradient. Matches the native launch screens (Android and iOS) so there is
/// no flash between the system splash and the app while the session loads.
class BrandSplash extends StatelessWidget {
  const BrandSplash({super.key});

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Semantics(
        label: 'Mundoria',
        child: DecoratedBox(
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [Color(0xFF624CAA), Color(0xFF463484)],
            ),
          ),
          child: Center(
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: SizedBox(
                width: 213,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Image.asset('assets/art/splash_mark.png', width: 145, height: 105, fit: BoxFit.contain),
                    const SizedBox(height: 28),
                    Image.asset('assets/art/splash_wordmark.png', width: 213, height: 31, fit: BoxFit.contain),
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
