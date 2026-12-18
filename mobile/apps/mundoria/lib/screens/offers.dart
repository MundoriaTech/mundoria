import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mundoria_core/mundoria_core.dart';
import 'package:share_plus/share_plus.dart';

import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/widgets.dart';
import 'auth.dart';

/// "62 — Offers" and "61 — Rewards and credits" on one screen: the
/// first-visit offer the customer holds, their voucher codes and the
/// referral code, all worked out the same way as the website.
class OffersRewardsScreen extends StatefulWidget {
  const OffersRewardsScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<OffersRewardsScreen> createState() => _OffersRewardsScreenState();
}

class _OffersData {
  const _OffersData({this.freeHours = 0, this.percentOff = 0, this.vouchers = const [], this.hasHistory = true});

  final int freeHours;
  final int percentOff;
  final List<Voucher> vouchers;
  final bool hasHistory;
}

class _OffersRewardsScreenState extends State<OffersRewardsScreen> {
  late Future<_OffersData> _future = _load();

  bool get _guest => widget.repo.session.profile == null;

  Future<_OffersData> _load() async {
    if (_guest) return const _OffersData(hasHistory: false);
    final results = await Future.wait<Object>([
      widget.repo.firstVisitOffer().catchError((_) => (freeHours: 0, percentOff: 0)),
      widget.repo.vouchers().catchError((_) => <Voucher>[]),
      widget.repo.bookings().then((list) => list.isNotEmpty).catchError((_) => true),
    ]);
    final offer = results[0] as ({int freeHours, int percentOff});
    return _OffersData(
      freeHours: offer.freeHours,
      percentOff: offer.percentOff,
      vouchers: results[1] as List<Voucher>,
      hasHistory: results[2] as bool,
    );
  }

  /// Back to the Book tab, where the services are.
  void _book() => Navigator.of(context).popUntil((route) => route.isFirst);

  @override
  Widget build(BuildContext context) {
    final code = widget.repo.session.profile?.referralCode;
    return MPage(
      title: 'Offers & rewards',
      bottom: MButton('Book a clean', onPressed: _book),
      children: [
        const MHeading('A little extra, on us.', subtitle: 'Your offers, credit and referral rewards.', big: true),
        FutureBuilder<_OffersData>(
          future: _future,
          builder: (context, snapshot) {
            final data = snapshot.data;
            if (data == null) return const MLoading();
            final credit = data.vouchers.fold<int>(0, (sum, v) => sum + v.pence);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const MSectionTitle('Offers', top: 0),
                ..._offers(data),
                const MSectionTitle('Your rewards'),
                if (_guest)
                  _GuestRewards(session: widget.repo.session, onSignedIn: () => setState(() => _future = _load()))
                else ...[
                  MCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Available credit', style: MT.caption),
                        const SizedBox(height: 4),
                        Text(money(credit), style: MT.display),
                        const SizedBox(height: 4),
                        Text(
                          credit == 0
                              ? 'Share your referral code to earn £10 after a friend’s first completed clean.'
                              : 'Add a code at Review and book to use it.',
                          style: MT.caption,
                        ),
                      ],
                    ),
                  ),
                  for (final voucher in data.vouchers) _VoucherCard(voucher: voucher),
                ],
                if (code != null && code.isNotEmpty)
                  MCard(
                    onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ReferFriendScreen(code: code))),
                    child: const MDetailRow(
                      icon: Icons.card_giftcard_rounded,
                      title: 'Invite a friend',
                      subtitle: 'Share your referral code',
                      padding: EdgeInsets.zero,
                      trailing: Icon(Icons.chevron_right_rounded, color: MC.ink),
                    ),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }

  List<Widget> _offers(_OffersData data) {
    if (data.percentOff > 0) {
      return [
        _OfferCard(
          title: '${data.percentOff}% off your first clean',
          body: 'It comes off automatically when you book with this account.',
        ),
      ];
    }
    if (data.freeHours > 0) {
      return const [
        _OfferCard(
          title: 'An extra hour, on us.',
          body: 'Book a regular clean of 2 hours or more and your cleaner stays an extra hour on your first visit, free. '
              'It’s added automatically. You pay for the hours you choose.',
        ),
      ];
    }
    if (!data.hasHistory) {
      return [
        _OfferCard(
          title: 'An extra hour, on us.',
          body: 'New to Mundoria? Claim a free extra hour on your first regular clean of 2 hours or more, '
              'then book here with the same email or phone.',
          link: 'Claim the offer',
          onLink: () => openExternalUrl('${MundoriaConfig.apiBase}/book-2-get-1-free'),
        ),
      ];
    }
    return const [MInfoBox(text: 'No offers on your account right now. We’ll let you know when there’s something new.')];
  }
}

class _OfferCard extends StatelessWidget {
  const _OfferCard({required this.title, required this.body, this.link, this.onLink});

  final String title;
  final String body;
  final String? link;
  final VoidCallback? onLink;

  @override
  Widget build(BuildContext context) {
    return MCard(
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.confirmation_number_outlined, color: MC.purple),
          const SizedBox(height: 14),
          Text(title, style: MT.sectionTitle),
          const SizedBox(height: 6),
          Text(body, style: MT.bodyMuted),
          if (link != null) ...[
            const SizedBox(height: 8),
            InkWell(onTap: onLink, child: Text(link!, style: MT.label.copyWith(color: MC.purple))),
          ],
        ],
      ),
    );
  }
}

class _VoucherCard extends StatelessWidget {
  const _VoucherCard({required this.voucher});

  final Voucher voucher;

  @override
  Widget build(BuildContext context) {
    final until = DateTime.tryParse(voucher.validUntil ?? '');
    return MCard(
      color: MC.porcelain,
      border: false,
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(voucher.code, style: MT.cardTitle.copyWith(letterSpacing: 1.2)),
                const SizedBox(height: 2),
                Text('${money(voucher.pence)} off · ${voucher.label}', style: MT.caption),
                if (until != null) Text('Valid until ${longDate(isoDate(until.toLocal()))}', style: MT.caption),
              ],
            ),
          ),
          MButton.text(
            'Copy',
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: voucher.code));
              if (context.mounted) showMessage(context, 'Code copied');
            },
          ),
        ],
      ),
    );
  }
}

class _GuestRewards extends StatelessWidget {
  const _GuestRewards({required this.session, required this.onSignedIn});

  final MundoriaSession session;
  final VoidCallback onSignedIn;

  @override
  Widget build(BuildContext context) {
    return MCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Sign in to see your credit and referral code. Friends you refer get £10 off, and you get £10 when they’ve had their first clean.', style: MT.bodyMuted),
          const SizedBox(height: 12),
          MButton.secondary(
            'Sign in',
            onPressed: () => Navigator.of(context)
                .push(MaterialPageRoute<void>(builder: (_) => SignInScreen(session: session)))
                .then((_) => onSignedIn()),
          ),
        ],
      ),
    );
  }
}

/// "60 — Refer a friend".
class ReferFriendScreen extends StatelessWidget {
  const ReferFriendScreen({super.key, required this.code});

  final String code;

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Offers & rewards',
      bottom: MButton(
        'Share referral code',
        onPressed: () => Share.share(
          'Try Mundoria for your next clean. Use my code $code when you sign up and get £10 off your first booking. ${MundoriaConfig.apiBase}',
        ),
      ),
      children: [
        const MHeading('Share a little more free time.', subtitle: 'Invite a friend to discover Mundoria.', big: true),
        MCard(
          padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 16),
          child: Column(
            children: [
              const Text('Your referral code', style: MT.caption),
              const SizedBox(height: 6),
              SelectableText(code, style: MT.screenTitle.copyWith(letterSpacing: 1.5)),
              const SizedBox(height: 6),
              InkWell(
                onTap: () async {
                  await Clipboard.setData(ClipboardData(text: code));
                  if (context.mounted) showMessage(context, 'Code copied');
                },
                child: Text('Copy code', style: MT.label.copyWith(color: MC.purple)),
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        for (final (icon, title, body) in const [
          (Icons.send_rounded, 'Share your code', 'Your friend enters it when they create their account.'),
          (Icons.home_outlined, 'They book a clean', 'They get £10 off their first booking.'),
          (Icons.card_giftcard_rounded, 'You get £10', 'A £10 voucher lands here after their first completed clean.'),
        ])
          MDetailRow(icon: icon, title: title, subtitle: body),
      ],
    );
  }
}
