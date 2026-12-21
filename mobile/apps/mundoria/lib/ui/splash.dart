import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// The start screen: white and gold Mundoria lockup on the brand purple
/// gradient. Matches the native launch screens (Android and iOS) so there is
/// no flash between the system splash and the app while the session loads.
///
/// Over Christmas the logo wears a Santa hat and snow falls.
class BrandSplash extends StatelessWidget {
  const BrandSplash({super.key, this.now});

  /// For tests; defaults to the current time.
  final DateTime? now;

  /// The festive start screen runs from 1 December to 6 January.
  static bool isChristmas(DateTime date) =>
      (date.month == 12) || (date.month == 1 && date.day <= 6);

  @override
  Widget build(BuildContext context) {
    final festive = isChristmas(now ?? DateTime.now());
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
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (festive) const _Snowfall(),
              Center(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: SizedBox(
                    width: 213,
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        // The hatted mark keeps the logo 145dp wide and centred,
                        // as in the native launch image.
                        if (festive)
                          Image.asset('assets/art/splash_mark_xmas.png', width: 177, height: 148.8, fit: BoxFit.contain)
                        else
                          Image.asset('assets/art/splash_mark.png', width: 145, height: 105, fit: BoxFit.contain),
                        const SizedBox(height: 28),
                        Image.asset('assets/art/splash_wordmark.png', width: 213, height: 31, fit: BoxFit.contain),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Gently falling snow with soft snowdrifts along the bottom.
class _Snowfall extends StatefulWidget {
  const _Snowfall();

  @override
  State<_Snowfall> createState() => _SnowfallState();
}

class _SnowfallState extends State<_Snowfall> with SingleTickerProviderStateMixin {
  // One loop is 15 seconds: small flakes cross the screen once, big ones twice.
  late final AnimationController _loop = AnimationController(vsync: this, duration: const Duration(seconds: 15));
  late final List<_Flake> _flakes = _Flake.scatter(70);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.maybeDisableAnimationsOf(context) ?? false) {
      _loop.stop();
    } else if (!_loop.isAnimating) {
      _loop.repeat();
    }
  }

  @override
  void dispose() {
    _loop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ExcludeSemantics(
      child: TweenAnimationBuilder<double>(
        // Fade in, so the snow doesn't pop in over the system splash.
        tween: Tween(begin: 0, end: 1),
        duration: const Duration(milliseconds: 600),
        builder: (context, fade, _) => Opacity(
          opacity: fade,
          child: RepaintBoundary(
            child: CustomPaint(painter: _SnowPainter(_flakes, _loop), size: Size.infinite),
          ),
        ),
      ),
    );
  }
}

class _Flake {
  const _Flake(this.x, this.y, this.radius, this.phase, this.alpha, this.crystal);

  /// Start position as a share of the width and height.
  final double x, y;
  final double radius, phase, alpha;

  /// A six-armed snowflake; otherwise a soft dot.
  final bool crystal;

  /// Screens crossed per loop: bigger flakes fall faster.
  int get laps => radius < 4.5 ? 1 : 2;

  static List<_Flake> scatter(int count) {
    final random = math.Random(7);
    return [
      for (var i = 0; i < count; i++)
        _Flake(
          random.nextDouble(),
          random.nextDouble(),
          1.5 + random.nextDouble() * 5.5,
          random.nextDouble() * math.pi * 2,
          0.45 + random.nextDouble() * 0.5,
          random.nextDouble() < 0.3,
        ),
    ];
  }
}

class _SnowPainter extends CustomPainter {
  _SnowPainter(this.flakes, this.loop) : super(repaint: loop);

  final List<_Flake> flakes;
  final Animation<double> loop;

  static const _drift = Color(0xFFF4F1FC);

  @override
  void paint(Canvas canvas, Size size) {
    final t = loop.value;
    final span = size.height + 20;
    final dot = Paint()..isAntiAlias = true;
    final line = Paint()
      ..isAntiAlias = true
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round;
    for (final flake in flakes) {
      final y = (flake.y * span + span * flake.laps * t) % span - 10;
      final x = flake.x * size.width + 10 * math.sin(flake.phase + math.pi * 2 * 3 * t);
      final colour = Colors.white.withOpacity(flake.alpha);
      if (flake.crystal) {
        _crystal(canvas, Offset(x, y), flake.radius * 1.6, line..color = colour);
      } else {
        canvas.drawCircle(Offset(x, y), flake.radius * 0.6, dot..color = colour);
      }
    }
    _drifts(canvas, size);
  }

  void _crystal(Canvas canvas, Offset c, double r, Paint paint) {
    paint.strokeWidth = math.max(1, r / 7);
    for (var k = 0; k < 6; k++) {
      final a = math.pi / 3 * k + math.pi / 6;
      final tip = c + Offset(math.cos(a), math.sin(a)) * r;
      canvas.drawLine(c, tip, paint);
      for (final f in const [0.5, 0.75]) {
        final b = c + Offset(math.cos(a), math.sin(a)) * r * f;
        for (final s in const [-1, 1]) {
          final ba = a + s * math.pi / 4;
          canvas.drawLine(b, b + Offset(math.cos(ba), math.sin(ba)) * r * 0.28, paint);
        }
      }
    }
  }

  /// Three soft snow hills, as in the approved design.
  void _drifts(Canvas canvas, Size size) {
    const y0 = 0.86;
    for (final (cx, cy, rx, ry, alpha) in const [
      (0.15, 0.06, 0.75, 0.10, 0.67),
      (0.85, 0.08, 0.80, 0.11, 0.78),
      (0.50, 0.14, 0.90, 0.12, 1.0),
    ]) {
      canvas.drawOval(
        Rect.fromLTRB(
          (cx - rx) * size.width,
          (y0 + cy - ry) * size.height,
          (cx + rx) * size.width,
          (y0 + cy + ry * 3) * size.height,
        ),
        Paint()..color = _drift.withOpacity(alpha),
      );
    }
  }

  @override
  bool shouldRepaint(_SnowPainter old) => old.flakes != flakes;
}
