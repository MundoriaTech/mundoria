import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/repo.dart';
import '../ui/widgets.dart';
import 'auth.dart';
import 'support.dart';

/// The website's published contact details (lib/seo/identity.ts).
const _supportEmail = 'hello@mundoria.co.uk';
const _phone = '0121 798 9039';

/// "50 — Contact us": chat (with a topic), email, phone, or a callback.
class ContactUsScreen extends StatelessWidget {
  const ContactUsScreen({super.key, required this.repo});

  final CustomerRepo repo;

  static const topics = ['A booking', 'Payments and receipts', 'My account', 'Offers and referrals', 'Something else'];

  Future<void> _chat(BuildContext context) async {
    if (repo.session.profile == null) {
      await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => SignInScreen(session: repo.session)));
      return;
    }
    // "50B — Select support topic".
    final topic = await showModalBottomSheet<String>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(MS.margin, 0, MS.margin, MS.margin),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('What do you need help with?', style: MT.sectionTitle),
              const SizedBox(height: 8),
              for (final t in topics)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(t, style: MT.body),
                  trailing: const Icon(Icons.chevron_right_rounded, color: MC.ink),
                  onTap: () => Navigator.of(sheet).pop(t),
                ),
            ],
          ),
        ),
      ),
    );
    if (topic == null || !context.mounted) return;
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => SupportConversationScreen(repo: repo, starter: '$topic: ')));
  }

  Future<void> _open(BuildContext context, String url) async {
    try {
      await openExternalUrl(url);
    } catch (_) {
      if (context.mounted) showMessage(context, url.startsWith('mailto:') ? 'Email us at $_supportEmail' : 'Call us on $_phone');
    }
  }

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Contact us',
      children: [
        const MCard(
          padding: EdgeInsets.all(18),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('We’re here to help.', style: MT.screenTitle),
                    SizedBox(height: 4),
                    Text('Speak to the Mundoria team.', style: MT.bodyMuted),
                  ],
                ),
              ),
              SizedBox(width: 12),
              Art('booking_support', height: 64),
            ],
          ),
        ),
        const MSectionTitle('Contact options', top: 12),
        MDetailRow(icon: Icons.chat_bubble_outline_rounded, title: 'Chat with us', subtitle: 'Start a support conversation', onTap: () => _chat(context)),
        MDetailRow(icon: Icons.mail_outline_rounded, title: 'Email us', subtitle: _supportEmail, onTap: () => _open(context, 'mailto:$_supportEmail')),
        MDetailRow(icon: Icons.call_outlined, title: 'Call us', subtitle: _phone, onTap: () => _open(context, 'tel:${_phone.replaceAll(' ', '')}')),
        MDetailRow(
          icon: Icons.phone_callback_outlined,
          title: 'Request a callback',
          subtitle: 'Ask our team to call you',
          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => CallbackScreen(repo: repo))),
        ),
        const SizedBox(height: 12),
        const Text('For an issue with a completed clean, open the booking and report the issue.', style: MT.caption),
      ],
    );
  }
}

/// "50C — Request callback" and "50D — Callback requested", through the
/// website's callback-leads desk.
class CallbackScreen extends StatefulWidget {
  const CallbackScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<CallbackScreen> createState() => _CallbackScreenState();
}

class _CallbackScreenState extends State<CallbackScreen> {
  late final _profile = widget.repo.session.profile;
  late final _name = TextEditingController(text: _profile?.fullName ?? '');
  late final _email = TextEditingController(text: _profile?.email ?? '');
  late final _phone = TextEditingController(text: _profile?.phone ?? '');
  bool _now = false;
  bool _busy = false;
  bool _sent = false;

  @override
  void dispose() {
    for (final c in [_name, _email, _phone]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _send() async {
    if (_name.text.trim().isEmpty || !_email.text.contains('@') || _phone.text.trim().length < 7) {
      showMessage(context, 'Add your name, email and a UK phone number.');
      return;
    }
    setState(() => _busy = true);
    try {
      await widget.repo.api.postPublic('/api/callback-leads', {
        'intent': 'callback',
        'fullName': _name.text.trim(),
        'email': _email.text.trim(),
        'phone': _phone.text.trim(),
        'availableIn10Min': _now,
        'source': 'customer-app',
      });
      if (mounted) setState(() => _sent = true);
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } catch (_) {
      if (mounted) showMessage(context, 'We couldn’t send that. Check your connection and try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_sent) {
      return MPage(
        title: 'Contact us',
        bottom: MButton('Done', onPressed: () => Navigator.of(context).pop()),
        children: [
          MStatusHero(
            art: 'status_check',
            title: 'Callback requested.',
            body: _now ? 'Thanks. Someone from the team will call you shortly.' : 'Thanks. Someone from the team will call you as soon as they can.',
          ),
        ],
      );
    }
    return MPage(
      title: 'Contact us',
      bottom: MButton('Request callback', busy: _busy, onPressed: _send),
      children: [
        const MHeading('Request a callback', subtitle: 'Leave your details and our team will call you.'),
        MTextField(controller: _name, label: 'Full name'),
        MTextField(controller: _email, label: 'Email', keyboard: TextInputType.emailAddress),
        MTextField(controller: _phone, label: 'Phone number', keyboard: TextInputType.phone),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('I’m free to talk in the next 10 minutes', style: MT.body),
          value: _now,
          onChanged: (v) => setState(() => _now = v),
        ),
      ],
    );
  }
}

/// "63 — Legal and privacy": the website's published policies.
class LegalScreen extends StatelessWidget {
  const LegalScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'My account',
      children: [
        const MHeading('Legal and privacy', subtitle: 'Find information about using Mundoria.'),
        for (final (label, path) in const [
          ('Terms of service', '/terms'),
          ('Privacy policy', '/privacy'),
          ('Booking and payment policy', '/legal/booking-payment-policy'),
          ('Cookie policy', '/cookies'),
        ])
          MMenuRow(icon: Icons.description_outlined, label: label, onTap: () => openExternalUrl('${MundoriaConfig.apiBase}$path')),
        const SizedBox(height: 8),
        const Text('These open the current published policies on mundoria.co.uk.', style: MT.caption),
      ],
    );
  }
}
