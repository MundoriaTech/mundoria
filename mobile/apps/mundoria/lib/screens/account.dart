import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/address_search.dart';
import '../ui/widgets.dart';
import 'booking_detail.dart';
import 'cleaner_profile.dart';
import 'contact.dart';
import 'help.dart';
import 'offers.dart';
import 'support.dart';

/// "41 — My account".
class AccountScreen extends StatelessWidget {
  const AccountScreen({super.key, required this.repo});

  final CustomerRepo repo;

  void _open(BuildContext context, Widget screen) => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));

  @override
  Widget build(BuildContext context) {
    final session = repo.session;
    return SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: session,
        builder: (context, _) {
          final profile = session.profile;
          return ListView(
            padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 120),
            children: [
              const Text('My account', style: MT.display),
              const SizedBox(height: 16),
              if (profile != null)
                MCard(
                  onTap: () => _open(context, ProfileScreen(repo: repo)),
                  child: Row(
                    children: [
                      MAvatar(name: profile.fullName, url: profile.avatarUrl, size: 56),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(profile.fullName.isEmpty ? 'Your profile' : profile.fullName, style: MT.cardTitle),
                            Text(profile.email, style: MT.caption),
                          ],
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded, color: MC.plum),
                    ],
                  ),
                ),
              const SizedBox(height: 8),
              const Text('ACCOUNT', style: MT.kicker),
              MMenuRow(icon: Icons.person_outline_rounded, label: 'Personal information', onTap: () => _open(context, ProfileScreen(repo: repo))),
              MMenuRow(icon: Icons.place_outlined, label: 'Saved addresses', onTap: () => _open(context, AddressesScreen(repo: repo))),
              MMenuRow(icon: Icons.credit_card_rounded, label: 'Payment methods', onTap: () => _open(context, PaymentMethodsScreen(repo: repo))),
              MMenuRow(icon: Icons.receipt_long_outlined, label: 'Payments & receipts', onTap: () => _open(context, ReceiptsScreen(repo: repo))),
              MMenuRow(icon: Icons.favorite_border_rounded, label: 'Favourite cleaners', onTap: () => _open(context, FavouritesScreen(repo: repo))),
              MMenuRow(icon: Icons.notifications_none_rounded, label: 'Notifications', onTap: () => _open(context, NotificationsScreen(repo: repo))),
              MMenuRow(icon: Icons.card_giftcard_rounded, label: 'Offers & rewards', onTap: () => _open(context, OffersRewardsScreen(repo: repo))),
              const SizedBox(height: 16),
              const Text('ASSISTANCE', style: MT.kicker),
              MMenuRow(icon: Icons.support_agent_rounded, label: 'Contact us', onTap: () => _open(context, ContactUsScreen(repo: repo))),
              MMenuRow(icon: Icons.fact_check_outlined, label: 'My support cases', onTap: () => _open(context, CasesScreen(repo: repo))),
              MMenuRow(icon: Icons.help_outline_rounded, label: 'Help centre', onTap: () => _open(context, HelpCentreScreen(repo: repo))),
              MMenuRow(icon: Icons.policy_outlined, label: 'Legal and privacy', onTap: () => _open(context, const LegalScreen())),
              const SizedBox(height: 16),
              MButton.secondary(
                'Log out',
                onPressed: () async {
                  final ok = await confirmAction(context, title: 'Log out?', body: 'You’ll need to sign in again to book.', confirm: 'Log out');
                  if (ok) await session.signOut();
                },
              ),
              const SizedBox(height: 4),
              Center(
                child: MButton.text('Delete account', onPressed: () => _open(context, DeleteAccountScreen(repo: repo))),
              ),
              const SizedBox(height: 16),
              Center(
                child: FutureBuilder<String>(
                  future: installedAppVersion(),
                  builder: (context, v) => Text(v.data == null || v.data!.isEmpty ? '' : 'Version ${v.data}', style: MT.caption),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// Account → Delete account. Required by the App Store and Google Play.
class DeleteAccountScreen extends StatefulWidget {
  const DeleteAccountScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends State<DeleteAccountScreen> {
  static const _confirmation = 'DELETE';
  final _typed = TextEditingController();
  bool _checking = true;
  bool _busy = false;
  String? _blocker;
  String? _error;

  @override
  void initState() {
    super.initState();
    _check();
  }

  @override
  void dispose() {
    _typed.dispose();
    super.dispose();
  }

  Future<void> _check() async {
    try {
      final blocker = await widget.repo.accountDeletionBlocker();
      if (!mounted) return;
      setState(() {
        _blocker = blocker;
        _checking = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _blocker = '$error';
        _checking = false;
      });
    }
  }

  bool get _confirmed => _typed.text.trim().toUpperCase() == _confirmation;

  Future<void> _delete() async {
    if (!_confirmed || _busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.repo.deleteAccount(_typed.text.trim());
      if (!mounted) return;
      // Signing out returns the app to the welcome screen.
      Navigator.of(context).popUntil((route) => route.isFirst);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = '$error';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final canDelete = !_checking && _blocker == null;
    return MPage(
      title: 'Delete account',
      bottom: canDelete ? MButton.dark('Delete my account', busy: _busy, onPressed: _confirmed ? _delete : null) : null,
      children: [
        if (_checking)
          const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
        else if (_blocker != null)
          MInfoBox(title: 'You can’t delete your account yet', text: _blocker!, tone: MInfoTone.warning)
        else ...[
          const MHeading('Delete your account?', subtitle: 'This can’t be undone.'),
          const MInfoBox(
            tone: MInfoTone.warning,
            text: 'Your name, email, phone number, saved addresses and saved cards are erased. '
                'You won’t be able to sign in or see past bookings again. '
                'We keep records of past bookings and payments, without your details, because the law requires it.',
          ),
          MTextField(
            controller: _typed,
            label: 'Type $_confirmation to confirm',
            capitalization: TextCapitalization.characters,
            onChanged: (_) => setState(() {}),
          ),
          if (_error != null) MInfoBox(text: _error!, tone: MInfoTone.error),
        ],
      ],
    );
  }
}

/// Payments & receipts: every invoice and refund credit note (same list as
/// the website), each opening as a PDF.
class ReceiptsScreen extends StatefulWidget {
  const ReceiptsScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<ReceiptsScreen> createState() => _ReceiptsScreenState();
}

class _ReceiptsScreenState extends State<ReceiptsScreen> {
  late Future<List<Map<String, dynamic>>> _future = widget.repo.documents();
  String? _opening;

  Future<void> _open(String id) async {
    setState(() => _opening = id);
    try {
      await widget.repo.openDocument(id);
    } catch (error) {
      if (mounted) showMessage(context, '$error');
    } finally {
      if (mounted) setState(() => _opening = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Payments & receipts',
      children: [
        FutureBuilder<List<Map<String, dynamic>>>(
          future: _future,
          builder: (context, snapshot) {
            if (snapshot.hasError) {
              return MErrorView(message: '${snapshot.error}', onRetry: () => setState(() => _future = widget.repo.documents()));
            }
            final docs = snapshot.data;
            if (docs == null) return const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()));
            if (docs.isEmpty) {
              return const MEmpty(
                art: 'payment_receipt',
                title: 'No receipts yet.',
                body: 'Your invoice appears here once payment is taken, usually the day after your clean.',
              );
            }
            return Column(
              children: [
                for (final doc in docs)
                  MDetailRow(
                    icon: doc['doc_type'] == 'credit_note' ? Icons.undo_rounded : Icons.picture_as_pdf_outlined,
                    title: '${doc['doc_type'] == 'credit_note' ? 'Refund credit note' : 'Invoice'} ${doc['number'] ?? ''}'.trim(),
                    subtitle: [
                      fullDate(asStr(doc['issued_at'])?.substring(0, 10)),
                      money(asInt(doc['total_pence'])),
                      if (_opening == '${doc['id']}') 'Opening…',
                    ].where((part) => part.isNotEmpty).join(' · '),
                    onTap: _opening == null ? () => _open('${doc['id']}') : null,
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}

/// "Complete your profile": accounts without a phone number (usually Google
/// or Apple sign-in) add their name and UK mobile before using the app, the
/// same rule as the website. Names are otherwise fixed once set.
class CompleteProfileScreen extends StatefulWidget {
  const CompleteProfileScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<CompleteProfileScreen> createState() => _CompleteProfileScreenState();
}

class _CompleteProfileScreenState extends State<CompleteProfileScreen> {
  late final MundoriaProfile? _profile = widget.repo.session.profile;
  late final _name = TextEditingController(text: _placeholderName ? '' : _profile?.fullName ?? '');
  late final _phone = TextEditingController(text: _profile?.phone ?? '');
  bool _busy = false;
  String? _error;

  /// The name Supabase made up from the email when the provider gave none.
  bool get _placeholderName {
    final name = _profile?.fullName.trim() ?? '';
    final email = _profile?.email ?? '';
    return name.isEmpty || name == 'Mundoria user' || (email.isNotEmpty && name == email.split('@').first);
  }

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.repo.completeProfile(fullName: _name.text, phone: _phone.text);
      // Opened over a booking: go back to it. As the start screen, the app
      // moves on by itself once the profile has a phone number.
      if (mounted && Navigator.of(context).canPop()) Navigator.of(context).pop();
    } on MundoriaApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (error) {
      if (mounted) setState(() => _error = '$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Complete your profile',
      showBack: Navigator.of(context).canPop(),
      bottom: MButton('Save and continue', busy: _busy, onPressed: _save),
      children: [
        const MHeading('Nearly done.', subtitle: 'Add the details Mundoria needs for booking updates and your cleaner’s calls.'),
        MTextField(controller: _name, label: 'Full name', capitalization: TextCapitalization.words, autofill: const [AutofillHints.name]),
        MTextField(controller: _phone, label: 'UK mobile number', keyboard: TextInputType.phone, autofill: const [AutofillHints.telephoneNumber]),
        if (_error != null) MInfoBox(text: _error!, tone: MInfoTone.error),
        Align(
          alignment: Alignment.centerLeft,
          child: MButton.text('Sign out', onPressed: _busy ? null : () => widget.repo.session.signOut()),
        ),
      ],
    );
  }
}

/// Change email: a confirmation link goes to the new address (website flow).
class ChangeEmailScreen extends StatefulWidget {
  const ChangeEmailScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<ChangeEmailScreen> createState() => _ChangeEmailScreenState();
}

class _ChangeEmailScreenState extends State<ChangeEmailScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  String? _error;
  String? _sent;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final message = await widget.repo.changeEmail(newEmail: _email.text, password: _password.text);
      if (mounted) setState(() => _sent = message);
    } on MundoriaApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_sent != null) {
      return MPage(
        title: 'Change email',
        bottom: MButton('Done', onPressed: () => Navigator.of(context).pop()),
        children: [MInfoBox(tone: MInfoTone.success, text: _sent!)],
      );
    }
    return MPage(
      title: 'Change email',
      bottom: MButton('Send confirmation link', busy: _busy, onPressed: _send),
      children: [
        const MHeading('Change your email.', subtitle: 'We’ll send a link to the new address. Your current email keeps working until you confirm.'),
        MTextField(controller: _email, label: 'New email', keyboard: TextInputType.emailAddress, autofill: const [AutofillHints.email]),
        MTextField(controller: _password, label: 'Current password', obscure: true, autofill: const [AutofillHints.password]),
        const Text('Signed in with Google or Apple and never set a password? Use “Forgot password?” on the sign-in screen to create one first.',
            style: MT.caption),
        if (_error != null) MInfoBox(text: _error!, tone: MInfoTone.error),
      ],
    );
  }
}

/// Personal information, notification preferences and referral code.
class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  late final MundoriaProfile? _profile = widget.repo.session.profile;
  late final _phone = TextEditingController(text: _profile?.phone ?? '');
  late bool _email = _profile?.emailNotifications ?? true;
  late bool _push = _profile?.pushNotifications ?? true;
  late bool _sms = _profile?.smsNotifications ?? false;
  late String? _optedInAt = _profile?.bookingSmsOptedInAt;
  late String? _smsNumber = ukBookingMobile(_profile?.phone);

  @override
  void initState() {
    super.initState();
    _phone.addListener(() {
      if (_sms && ukBookingMobile(_phone.text) != _smsNumber) {
        setState(() => _sms = false);
      }
    });
  }

  void _changeTexts(bool enabled) {
    final mobile = ukBookingMobile(_phone.text);
    if (enabled && mobile == null) {
      showMessage(context, 'Enter a UK mobile number to receive booking texts.');
      return;
    }
    setState(() {
      _smsNumber = mobile;
      _sms = enabled;
      _optedInAt = enabled ? DateTime.now().toUtc().toIso8601String() : null;
    });
  }

  bool _busy = false;

  @override
  void dispose() {
    _phone.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final id = _profile?.id;
    if (id == null) return;
    setState(() => _busy = true);
    try {
      await widget.repo.session.client.from('profiles').update({
        'phone': _phone.text.trim(),
        'notification_preferences': {
          'email': _email,
          'push': _push,
          'sms': _sms,
          'booking_sms': _sms ? {'phone': _smsNumber, 'optedInAt': _optedInAt} : null,
        },
      }).eq('id', id);
      await widget.repo.session.reloadProfile();
      await widget.repo.syncProfileToCrm();
      if (mounted) showMessage(context, 'Saved.');
    } catch (error) {
      if (mounted) showMessage(context, '$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _photo() async {
    final id = _profile?.id;
    final picked = await pickGalleryImage();
    if (id == null || picked == null) return;
    setState(() => _busy = true);
    try {
      final url = await uploadBytes(
        client: widget.repo.session.client,
        bucket: 'avatars',
        path: '$id/avatar-${DateTime.now().millisecondsSinceEpoch}-${picked.name}',
        bytes: picked.bytes,
        mime: picked.mime,
        publicUrl: true,
      );
      await widget.repo.session.client.from('profiles').update({'avatar_url': url}).eq('id', id);
      await widget.repo.session.reloadProfile();
      if (mounted) setState(() {});
    } catch (error) {
      if (mounted) showMessage(context, '$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final profile = widget.repo.session.profile;
    final code = profile?.referralCode;
    return MPage(
      title: 'Personal information',
      bottom: MButton('Save changes', busy: _busy, onPressed: _save),
      children: [
        Center(
          child: Stack(
            children: [
              MAvatar(name: profile?.fullName ?? '', url: profile?.avatarUrl, size: 88),
              Positioned(
                right: 0,
                bottom: 0,
                child: InkWell(
                  onTap: _busy ? null : _photo,
                  child: const CircleAvatar(radius: 16, backgroundColor: MC.purple, child: Icon(Icons.edit_rounded, size: 16, color: Colors.white)),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        MKeyValue('Full name', profile?.fullName ?? ''),
        MKeyValue('Email', profile?.email ?? ''),
        Align(
          alignment: Alignment.centerLeft,
          child: MButton.text(
            'Change email',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => ChangeEmailScreen(repo: widget.repo)),
            ),
          ),
        ),
        const SizedBox(height: 12),
        MTextField(controller: _phone, label: 'Mobile number', keyboard: TextInputType.phone, hint: 'Used to connect calls with your cleaner'),
        const MSectionTitle('Notifications', top: 8),
        SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Push notifications', style: MT.body),
            value: _push,
            onChanged: (v) => setState(() => _push = v)),
        SwitchListTile(
            contentPadding: EdgeInsets.zero, title: const Text('Email updates', style: MT.body), value: _email, onChanged: (v) => setState(() => _email = v)),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Text messages', style: MT.body),
          subtitle: const Text(
              'Get booking updates from Mundoria by text, including when your cleaner sets off. You can’t reply. To stop texts, switch this off and save.'),
          value: _sms,
          onChanged: _changeTexts,
        ),
        if (code != null && code.isNotEmpty) ...[
          const MSectionTitle('Refer a friend', top: 8),
          MCard(
            color: MC.champagne,
            border: false,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Your referral code', style: MT.caption),
                SelectableText(code, style: MT.screenTitle),
                const Text('Share it with friends booking their first clean.', style: MT.caption),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

/// Saved addresses list, opening "45J — Saved address editor".
class AddressesScreen extends StatefulWidget {
  const AddressesScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<AddressesScreen> createState() => _AddressesScreenState();
}

class _AddressesScreenState extends State<AddressesScreen> {
  late Future<List<Map<String, dynamic>>> _future = widget.repo.addresses();

  Future<void> _edit([Map<String, dynamic>? row]) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => AddressEditor(repo: widget.repo, existing: row)));
    setState(() => _future = widget.repo.addresses());
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<Map<String, dynamic>>>(
      future: _future,
      builder: (context, snapshot) {
        final rows = snapshot.data;
        return MPage(
          title: 'Saved addresses',
          bottom: MButton('Add an address', icon: Icons.add_rounded, onPressed: () => _edit()),
          children: [
            const MHeading('Your addresses'),
            if (rows == null) const MLoading(),
            if (rows != null && rows.isEmpty) const MEmpty(art: 'status_pin', title: 'No saved addresses.', body: 'Add one to book in fewer taps.'),
            for (final row in rows ?? const <Map<String, dynamic>>[])
              MCard(
                onTap: () => _edit(row),
                child: Row(
                  children: [
                    const Icon(Icons.place_outlined, color: MC.purple),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(asStr(row['label']) ?? '${row['address_line_1']}', style: MT.cardTitle),
                          Text('${row['address_line_1']}, ${row['city']} ${row['postcode']}', style: MT.caption),
                        ],
                      ),
                    ),
                    if (row['is_default'] == true) const MStatusChip('Default'),
                    const Icon(Icons.chevron_right_rounded, color: MC.plum),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }
}

class AddressEditor extends StatefulWidget {
  const AddressEditor({super.key, required this.repo, this.existing});

  final CustomerRepo repo;
  final Map<String, dynamic>? existing;

  @override
  State<AddressEditor> createState() => _AddressEditorState();
}

class _AddressEditorState extends State<AddressEditor> {
  late final _label = TextEditingController(text: asStr(widget.existing?['label']) ?? '');
  late final _notes = TextEditingController(text: asStr(widget.existing?['special_requirements']) ?? '');
  late String _type = asStr(widget.existing?['property_type']) ?? 'house';
  late int _beds = widget.existing == null ? 1 : asInt(widget.existing!['num_bedrooms']);
  late int _baths = widget.existing == null ? 1 : asInt(widget.existing!['num_bathrooms']);

  /// A new address picked from the suggestions (same rules as the website).
  PickedAddress? _picked;
  late bool _searching = widget.existing == null;
  bool _busy = false;

  @override
  void dispose() {
    _label.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_searching && _picked == null) {
      showMessage(context, 'Start typing and pick an address from the suggestions.');
      return;
    }
    setState(() => _busy = true);
    try {
      final existing = widget.existing;
      await widget.repo.saveAddress({
        if (existing != null) 'id': existing['id'],
        'label': _label.text.trim(),
        if (_picked != null)
          ..._picked!.toJson()
        else if (existing != null) ...{
          'address_line_1': existing['address_line_1'],
          'address_line_2': existing['address_line_2'],
          'city': existing['city'],
          'postcode': existing['postcode'],
        },
        'property_type': _type,
        'num_bedrooms': _beds,
        'num_bathrooms': _baths,
        'special_requirements': _notes.text.trim(),
        if (existing == null) 'is_default': true,
      });
      if (mounted) Navigator.of(context).pop();
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete() async {
    final ok = await confirmAction(context,
        title: 'Delete this address?', body: 'Existing bookings at this address aren’t affected.', confirm: 'Delete address', danger: true);
    if (!ok) return;
    await widget.repo.deleteAddress('${widget.existing!['id']}');
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final existing = widget.existing;
    return MPage(
      title: 'Your address',
      actions: [
        if (existing != null) IconButton(icon: const Icon(Icons.delete_outline_rounded, color: MC.error), onPressed: _delete),
      ],
      bottom: MButton('Save address', busy: _busy, onPressed: _save),
      children: [
        const MHeading('Your address', subtitle: 'Keep your saved address up to date.'),
        if (_searching)
          AddressSearch(lookup: widget.repo.lookupAddress, onChanged: (address) => setState(() => _picked = address))
        else ...[
          MCard(
            child: MDetailRow(
              icon: Icons.place_outlined,
              title: '${existing!['address_line_1']}',
              subtitle: ['${existing['city'] ?? ''}', '${existing['postcode'] ?? ''}'].where((p) => p.isNotEmpty).join(' · '),
              padding: EdgeInsets.zero,
            ),
          ),
          MButton.text('Change address', icon: Icons.edit_location_alt_outlined, onPressed: () => setState(() => _searching = true)),
        ],
        const SizedBox(height: 8),
        const Text('Address tag', style: MT.label),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          children: [
            for (final tag in const ['Home', 'Work']) MPill(label: tag, selected: _label.text == tag, onTap: () => setState(() => _label.text = tag)),
          ],
        ),
        const SizedBox(height: 12),
        MTextField(controller: _label, label: 'Or your own tag', hint: 'E.g. Mum’s flat', onChanged: (_) => setState(() {})),
        const Text('Property type', style: MT.label),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final (value, label) in const [('house', 'House'), ('flat', 'Flat'), ('office', 'Office'), ('other', 'Other')])
              MPill(label: label, selected: _type == value, onTap: () => setState(() => _type = value)),
          ],
        ),
        const SizedBox(height: 16),
        MCounter(label: 'Bedrooms', icon: Icons.bed_outlined, value: _beds, onChanged: (v) => setState(() => _beds = v)),
        MCounter(label: 'Bathrooms', icon: Icons.bathtub_outlined, value: _baths, onChanged: (v) => setState(() => _baths = v)),
        MNoteField(controller: _notes, label: 'Notes', hint: 'Parking, buzzer number, anything useful', minLines: 2),
        const MInfoBox(text: 'Changes to saved addresses may not update existing bookings.'),
      ],
    );
  }
}

/// "42 — Payment methods" and "43 — Add a card".
class PaymentMethodsScreen extends StatefulWidget {
  const PaymentMethodsScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<PaymentMethodsScreen> createState() => _PaymentMethodsScreenState();
}

class _PaymentMethodsScreenState extends State<PaymentMethodsScreen> {
  late Future<List<SavedCard>> _future = widget.repo.savedCards();

  Future<void> _manage() async {
    try {
      final url = await widget.repo.cardPortalUrl();
      if (url != null) await openExternalUrl(url);
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<SavedCard>>(
      future: _future,
      builder: (context, snapshot) {
        final cards = snapshot.data;
        return MPage(
          title: 'Payment methods',
          bottom: MButton('Add or manage cards', icon: Icons.add_card_outlined, onPressed: _manage),
          children: [
            const MHeading('Payment methods', subtitle: 'Cards are stored securely by Stripe.'),
            if (snapshot.hasError) MErrorView(message: '${snapshot.error}', onRetry: () => setState(() => _future = widget.repo.savedCards())),
            if (cards == null && !snapshot.hasError) const MLoading(),
            if (cards != null && cards.isEmpty)
              const MEmpty(art: 'status_card', title: 'No saved cards yet.', body: 'Your card is saved securely the first time you book.'),
            for (final card in cards ?? const <SavedCard>[])
              MCard(
                child: Row(
                  children: [
                    const Icon(Icons.credit_card_rounded, color: MC.purple),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(card.label, style: MT.cardTitle),
                          Text('Expires ${card.expiry}', style: MT.caption),
                        ],
                      ),
                    ),
                    if (card.isDefault) const MStatusChip('Default'),
                  ],
                ),
              ),
            const SizedBox(height: 8),
            const MInfoBox(
                icon: Icons.lock_outline_rounded,
                text: 'We save your card when you book and charge it after your clean. You can add, remove or change your default card securely with Stripe.'),
          ],
        );
      },
    );
  }
}

/// "40 — Notifications".
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  late Future<(List<AppNotification>, int)> _future = widget.repo.notifications();

  Future<void> _markAll() async {
    await widget.repo.markRead();
    setState(() => _future = widget.repo.notifications());
  }

  Future<void> _open(AppNotification item) async {
    if (!item.read) await widget.repo.markRead(ids: [item.id]);
    if (!mounted) return;
    if (item.disputeId != null) {
      await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => CaseScreen(repo: widget.repo, caseId: item.disputeId!)));
    } else if (item.bookingId != null) {
      await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BookingDetailScreen(repo: widget.repo, bookingId: item.bookingId!)));
    }
    setState(() => _future = widget.repo.notifications());
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<(List<AppNotification>, int)>(
      future: _future,
      builder: (context, snapshot) {
        final items = snapshot.data?.$1;
        final unread = snapshot.data?.$2 ?? 0;
        final today = items?.where((n) => relativeDay(n.createdAt) == 'Today').toList() ?? const <AppNotification>[];
        final earlier = items?.where((n) => relativeDay(n.createdAt) != 'Today').toList() ?? const <AppNotification>[];
        return MPage(
          title: 'Notifications',
          children: [
            Row(
              children: [
                Expanded(child: MHeading('Notifications', subtitle: unread == 0 ? 'You’re all caught up' : '$unread unread')),
                if (unread > 0) MButton.text('Mark all as read', onPressed: _markAll),
              ],
            ),
            if (snapshot.hasError) MErrorView(message: '${snapshot.error}'),
            if (items == null && !snapshot.hasError) const MLoading(),
            if (items != null && items.isEmpty)
              const MEmpty(art: 'status_bell', title: 'No notifications yet.', body: 'Updates about your cleans will appear here.'),
            if (today.isNotEmpty) ...[const Text('TODAY', style: MT.kicker), const SizedBox(height: 8)],
            for (final item in today) _NotificationRow(item: item, onTap: () => _open(item)),
            if (earlier.isNotEmpty) ...[const SizedBox(height: 12), const Text('EARLIER', style: MT.kicker), const SizedBox(height: 8)],
            for (final item in earlier) _NotificationRow(item: item, onTap: () => _open(item)),
          ],
        );
      },
    );
  }
}

class _NotificationRow extends StatelessWidget {
  const _NotificationRow({required this.item, required this.onTap});

  final AppNotification item;
  final VoidCallback onTap;

  IconData get _icon => switch (item.type) {
        'message' => Icons.chat_bubble_outline_rounded,
        'booking_cancelled' || 'job_cancelled' => Icons.event_busy_outlined,
        'time_proposal' => Icons.schedule_rounded,
        'dispute_update' => Icons.support_agent_rounded,
        _ => Icons.notifications_none_rounded,
      };

  @override
  Widget build(BuildContext context) {
    return MCard(
      onTap: onTap,
      color: item.read ? Colors.white : MC.porcelain,
      border: item.read,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: const BoxDecoration(color: MC.selection, shape: BoxShape.circle),
            child: Icon(_icon, color: MC.purple, size: 20),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(item.title, style: MT.label.copyWith(fontWeight: item.read ? FontWeight.w500 : FontWeight.w700)),
                Text(item.body, style: MT.caption, maxLines: 3, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Text(relativeDay(item.createdAt) == 'Today' ? clockOf(item.createdAt) : relativeDay(item.createdAt), style: MT.caption),
        ],
      ),
    );
  }
}

/// Favourite cleaners.
class FavouritesScreen extends StatefulWidget {
  const FavouritesScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<FavouritesScreen> createState() => _FavouritesScreenState();
}

class _FavouritesScreenState extends State<FavouritesScreen> {
  late Future<List<CleanerBrief>> _future = widget.repo.favourites();

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<CleanerBrief>>(
      future: _future,
      builder: (context, snapshot) {
        final items = snapshot.data;
        return MPage(
          title: 'Favourite cleaners',
          children: [
            const MHeading('Favourite cleaners', subtitle: 'Cleaners you’d love to see again. We’ll try them first when you rebook.'),
            if (snapshot.hasError) MErrorView(message: '${snapshot.error}'),
            if (items == null && !snapshot.hasError) const MLoading(),
            if (items != null && items.isEmpty)
              const MEmpty(art: 'status_heart', title: 'No favourites yet.', body: 'Tap the heart on a cleaner’s profile after a clean to add them here.'),
            for (final cleaner in items ?? const <CleanerBrief>[])
              MCard(
                onTap: () => Navigator.of(context)
                    .push(MaterialPageRoute<void>(builder: (_) => CleanerProfileScreen(repo: widget.repo, cleanerId: cleaner.id)))
                    .then((_) => setState(() => _future = widget.repo.favourites())),
                child: Row(
                  children: [
                    MAvatar(name: cleaner.name, url: cleaner.avatarUrl),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(cleaner.name, style: MT.cardTitle),
                          MRating(rating: cleaner.rating, suffix: '${cleaner.completedCleans} cleans'),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.favorite_rounded, color: MC.purple),
                      onPressed: () async {
                        await widget.repo.setFavourite(cleaner.id, false);
                        setState(() => _future = widget.repo.favourites());
                      },
                    ),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }
}
