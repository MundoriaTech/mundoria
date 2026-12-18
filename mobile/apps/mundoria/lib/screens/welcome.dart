import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../ui/widgets.dart';

/// "54 — Welcome to Mundoria", shown once on a phone's first launch.
class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key, required this.onGetStarted, required this.onSignIn});

  final VoidCallback onGetStarted;
  final VoidCallback onSignIn;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(MS.margin, 24, MS.margin, 16),
          child: Column(
            children: [
              const Expanded(
                child: SingleChildScrollView(
                  child: Column(
                    children: [
                      SizedBox(height: 24),
                      Art('brand_mark', height: 64),
                      SizedBox(height: 10),
                      Art('brand_lockup', height: 36),
                      SizedBox(height: 24),
                      Art('cleaning_in_progress', height: 170),
                      SizedBox(height: 28),
                      Text('Your time is for living.', style: MT.display, textAlign: TextAlign.center),
                      SizedBox(height: 10),
                      Text('We’ll take care of the space around you.', style: MT.bodyMuted, textAlign: TextAlign.center),
                    ],
                  ),
                ),
              ),
              MButton('Get started', onPressed: onGetStarted),
              const SizedBox(height: 10),
              MButton.secondary('Sign in', onPressed: onSignIn),
            ],
          ),
        ),
      ),
    );
  }
}

/// "69 — Notification permission": explains why before the system prompt.
class NotificationPermissionScreen extends StatelessWidget {
  const NotificationPermissionScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(MS.margin, 24, MS.margin, 16),
          child: Column(
            children: [
              const Expanded(
                child: Center(
                  child: SingleChildScrollView(
                    child: Column(
                      children: [
                        Art('status_bell', height: 64),
                        SizedBox(height: 24),
                        Text('Stay in the know.', style: MT.display, textAlign: TextAlign.center),
                        SizedBox(height: 10),
                        Text(
                          'Get updates about your bookings, cleaner arrivals and messages. You can change this in your device settings.',
                          style: MT.bodyMuted,
                          textAlign: TextAlign.center,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              MButton(
                'Allow notifications',
                onPressed: () async {
                  await requestPushPermission();
                  if (context.mounted) Navigator.of(context).pop();
                },
              ),
              MButton.text('Not now', onPressed: () => Navigator.of(context).pop()),
            ],
          ),
        ),
      ),
    );
  }
}
