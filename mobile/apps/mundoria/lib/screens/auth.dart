import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';
import 'package:sign_in_with_apple/sign_in_with_apple.dart';

import '../ui/widgets.dart';

/// Removes the screen [context] belongs to, even if another screen is on
/// top of it (sign-in and create-account both close after signing in).
void closeOwnRoute(BuildContext context) {
  final route = ModalRoute.of(context);
  if (route == null || !route.isActive || route.isFirst) return;
  Navigator.of(context).removeRoute(route);
}

/// "09 — Sign in and account authentication".
class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key, required this.session});

  final MundoriaSession session;

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  bool _hide = true;
  String? _error;
  bool _closed = false;

  @override
  void initState() {
    super.initState();
    widget.session.addListener(_signedIn);
  }

  /// Sign-in is opened on top of the home screen or a booking: close it once
  /// signed in (password, Google or Apple) so the customer carries on there.
  void _signedIn() {
    if (_closed || !mounted || widget.session.profile == null) return;
    _closed = true;
    closeOwnRoute(context);
  }

  @override
  void dispose() {
    widget.session.removeListener(_signedIn);
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final error = await widget.session.signIn(_email.text, _password.text);
    if (!mounted) return;
    setState(() {
      _busy = false;
      _error = error;
    });
  }

  Future<void> _apple() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final error = await widget.session.signInWithApple();
    if (!mounted) return;
    setState(() {
      _busy = false;
      _error = error;
    });
  }

  Future<void> _google() async {
    setState(() => _error = null);
    final error = await widget.session.signInWithGoogle();
    if (mounted && error != null) setState(() => _error = error);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(MS.margin, 24, MS.margin, 32),
          children: [
            const Align(alignment: Alignment.centerLeft, child: Art('brand_lockup', height: 30)),
            const SizedBox(height: 36),
            const MHeading('Welcome back.', subtitle: 'Sign in to continue your booking.', big: true),
            MTextField(
              controller: _email,
              label: 'Email',
              hint: 'you@example.com',
              keyboard: TextInputType.emailAddress,
              textInputAction: TextInputAction.next,
              autofill: const [AutofillHints.email],
            ),
            const Padding(
              padding: EdgeInsets.only(bottom: 8),
              child: Text('Password', style: MT.label),
            ),
            TextField(
              controller: _password,
              obscureText: _hide,
              autofillHints: const [AutofillHints.password],
              onSubmitted: (_) => _busy ? null : _submit(),
              style: MT.body,
              decoration: InputDecoration(
                hintText: '••••••••••',
                suffixIcon: IconButton(
                  icon: Icon(_hide ? Icons.visibility_outlined : Icons.visibility_off_outlined, color: MC.muted),
                  onPressed: () => setState(() => _hide = !_hide),
                ),
              ),
            ),
            Align(
              alignment: Alignment.centerRight,
              child: MButton.text(
                'Forgot password?',
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => ForgotPasswordScreen(session: widget.session)),
                ),
              ),
            ),
            if (_error != null) MInfoBox(text: _error!, tone: MInfoTone.error, icon: Icons.error_outline_rounded),
            const SizedBox(height: 8),
            MButton('Sign in', busy: _busy, onPressed: _submit),
            const SizedBox(height: 20),
            const Row(
              children: [
                Expanded(child: Divider()),
                Padding(padding: EdgeInsets.symmetric(horizontal: 12), child: Text('or', style: MT.caption)),
                Expanded(child: Divider()),
              ],
            ),
            const SizedBox(height: 20),
            // Apple requires Sign in with Apple wherever Google sign-in is offered on iPhone.
            if (!kIsWeb && defaultTargetPlatform == TargetPlatform.iOS) ...[
              SignInWithAppleButton(
                text: 'Continue with Apple',
                height: 52,
                borderRadius: const BorderRadius.all(Radius.circular(26)),
                onPressed: () {
                  if (!_busy) _apple();
                },
              ),
              const SizedBox(height: 12),
            ],
            MButton.secondary('Continue with Google', icon: Icons.g_mobiledata_rounded, onPressed: _google),
            const SizedBox(height: 28),
            Wrap(
              alignment: WrapAlignment.center,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                const Text('New to Mundoria?', style: MT.bodyMuted),
                MButton.text(
                  'Create an account',
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(builder: (_) => CreateAccountScreen(session: widget.session)),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class CreateAccountScreen extends StatefulWidget {
  const CreateAccountScreen({super.key, required this.session});

  final MundoriaSession session;

  @override
  State<CreateAccountScreen> createState() => _CreateAccountScreenState();
}

class _CreateAccountScreenState extends State<CreateAccountScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  final _referral = TextEditingController();
  bool _marketing = false;
  bool _busy = false;
  String? _message;
  bool _sent = false;

  @override
  void dispose() {
    for (final c in [_name, _email, _phone, _password, _referral]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      await MundoriaApi(widget.session).signUp(
        fullName: _name.text,
        email: _email.text,
        password: _password.text,
        role: 'customer',
        phone: _phone.text,
        referralCode: _referral.text,
        marketingOptIn: _marketing,
      );
      // Customer accounts work straight away (as on the website): sign in
      // and let the app open the home screen.
      final error = await widget.session.signIn(_email.text, _password.text);
      if (!mounted) return;
      if (error == null) {
        // Back to where they started (sign-in or a booking), now signed in.
        closeOwnRoute(context);
      } else {
        setState(() => _sent = true);
      }
    } on MundoriaApiException catch (error) {
      setState(() => _message = error.message);
    } catch (error) {
      setState(() => _message = '$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_sent) {
      return MPage(
        title: 'Create an account',
        bottom: MButton('Back to sign in', onPressed: () => Navigator.of(context).pop()),
        children: const [
          MStatusHero(
            art: 'status_mail',
            title: 'Check your inbox.',
            body: 'We’ve sent you a link to confirm your email. Open it on this phone, then sign in.',
          ),
        ],
      );
    }
    return MPage(
      title: 'Create an account',
      bottom: MButton('Create account', busy: _busy, onPressed: _submit),
      children: [
        const MHeading('Your time is for living.', subtitle: 'Create your Mundoria account to book in minutes.'),
        MTextField(controller: _name, label: 'Full name', capitalization: TextCapitalization.words, autofill: const [AutofillHints.name]),
        MTextField(controller: _email, label: 'Email', keyboard: TextInputType.emailAddress, autofill: const [AutofillHints.email]),
        MTextField(controller: _phone, label: 'Mobile number', keyboard: TextInputType.phone, autofill: const [AutofillHints.telephoneNumber]),
        MTextField(controller: _password, label: 'Password', obscure: true, autofill: const [AutofillHints.newPassword]),
        MTextField(controller: _referral, label: 'Referral code (optional)'),
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          value: _marketing,
          onChanged: (value) => setState(() => _marketing = value ?? false),
          title: const Text('I agree to receive Mundoria’s offers and news by email and SMS.', style: MT.body),
        ),
        if (_message != null) MInfoBox(text: _message!, tone: MInfoTone.error),
      ],
    );
  }
}

class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key, required this.session});

  final MundoriaSession session;

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _email = TextEditingController();
  bool _busy = false;
  bool _sent = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await MundoriaApi(widget.session).forgotPassword(email: _email.text);
      setState(() => _sent = true);
    } on MundoriaApiException catch (error) {
      setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Reset password',
      bottom: _sent
          ? MButton('Back to sign in', onPressed: () => Navigator.of(context).pop())
          : MButton('Send reset link', busy: _busy, onPressed: _send),
      children: _sent
          ? const [
              MStatusHero(
                art: 'status_mail',
                title: 'Check your inbox.',
                body: 'If there’s an account for that email, a reset link is on its way.',
              ),
            ]
          : [
              const MHeading('Forgot your password?', subtitle: 'We’ll email you a link to set a new one.'),
              MTextField(controller: _email, label: 'Email', keyboard: TextInputType.emailAddress),
              if (_error != null) MInfoBox(text: _error!, tone: MInfoTone.error),
            ],
    );
  }
}
