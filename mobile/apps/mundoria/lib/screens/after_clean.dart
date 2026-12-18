import 'dart:async';

import 'package:flutter/material.dart';
import 'package:in_app_review/in_app_review.dart';
import 'package:mundoria_core/mundoria_core.dart';
import 'package:share_plus/share_plus.dart';

import '../data/catalog.dart';
import '../data/flags.dart';
import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/widgets.dart';
import 'booking_flow.dart';
import 'support.dart';

/// "22 — How was your clean?"
class RateScreen extends StatefulWidget {
  const RateScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<RateScreen> createState() => _RateScreenState();
}

class _RateScreenState extends State<RateScreen> {
  int _stars = 5;
  final Set<String> _highlights = {};
  final _comment = TextEditingController();
  bool _busy = false;
  bool _done = false;

  static const _moods = {5: 'excellent', 4: 'good', 3: 'fair', 2: 'bad', 1: 'awful'};
  static const _words = {5: 'Excellent', 4: 'Good', 3: 'Okay', 2: 'Not great', 1: 'Poor'};

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() => _busy = true);
    try {
      await widget.repo.rate(widget.detail.id, mood: _moods[_stars]!, highlights: _highlights.toList(), comment: _comment.text.trim());
      setState(() => _done = true);
      if (_stars == 5) unawaited(_askForStoreRating());
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// After a 5-star clean, the official App Store / Google Play rating
  /// prompt. Everyone sees the same prompt; unhappy customers already
  /// have "Report an issue" for putting things right.
  Future<void> _askForStoreRating() async {
    if (!AppFlags.instance.mayAskForReview) return;
    try {
      final review = InAppReview.instance;
      if (!await review.isAvailable()) return;
      await AppFlags.instance.markReviewAsked();
      await Future<void>.delayed(const Duration(milliseconds: 800));
      await review.requestReview();
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.detail;
    final cleaner = d.cleaner;
    if (_done) {
      return MPage(
        title: 'Your experience',
        bottom: MButton('Done', onPressed: () => Navigator.of(context).pop()),
        children: [
          MStatusHero(
            art: 'status_heart',
            title: 'Thank you.',
            body: _stars >= 4
                ? 'Your feedback helps us make every clean a little better.'
                : 'We’re sorry it wasn’t perfect. You can report an issue and we’ll help put things right.',
          ),
          if (cleaner != null && _stars >= 4 && !cleaner.favourite)
            MButton.secondary(
              'Add ${cleaner.first} to favourites',
              icon: Icons.favorite_border_rounded,
              onPressed: () async {
                await widget.repo.setFavourite(cleaner.id, true);
                if (context.mounted) showMessage(context, '${cleaner.first} is now a favourite.');
              },
            ),
          if (cleaner != null && d.tipPence == 0) ...[
            const SizedBox(height: 8),
            MButton.secondary(
              'Leave a tip for ${cleaner.first}',
              icon: Icons.volunteer_activism_outlined,
              onPressed: () => Navigator.of(context).pushReplacement(
                MaterialPageRoute<void>(builder: (_) => TipScreen(repo: widget.repo, detail: d)),
              ),
            ),
          ],
          if (_stars < 4) ...[
            const SizedBox(height: 8),
            MButton.secondary(
              'Report an issue',
              onPressed: () => Navigator.of(context).pushReplacement(
                MaterialPageRoute<void>(builder: (_) => ReportIssueFlow(repo: widget.repo, detail: d)),
              ),
            ),
          ],
        ],
      );
    }
    return MPage(
      title: 'Your experience',
      bottom: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          MButton('Send feedback', busy: _busy, onPressed: _send),
          MButton.text('Maybe later', onPressed: () => Navigator.of(context).pop()),
        ],
      ),
      children: [
        const MHeading('How was your clean?', subtitle: 'Your feedback helps us make every clean a little better.'),
        if (cleaner != null)
          MCard(
            child: Row(
              children: [
                MAvatar(name: cleaner.name, url: cleaner.avatarUrl),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(cleaner.name, style: MT.cardTitle),
                      Text('${d.serviceName} · ${dayMonth(d.date)}', style: MT.caption),
                    ],
                  ),
                ),
              ],
            ),
          ),
        const MSectionTitle('Rate your experience', top: 8),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            for (var i = 1; i <= 5; i++)
              IconButton(
                // 48px per star so all five fit on a 320px-wide phone.
                iconSize: 40,
                padding: const EdgeInsets.all(4),
                onPressed: () => setState(() => _stars = i),
                icon: Icon(i <= _stars ? Icons.star_rounded : Icons.star_outline_rounded, color: MC.gold),
              ),
          ],
        ),
        Center(child: Text(_words[_stars]!, style: MT.cardTitle)),
        const MSectionTitle('What went well?'),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final tag in ratingHighlights)
              MPill(label: tag, selected: _highlights.contains(tag), onTap: () => setState(() => _highlights.contains(tag) ? _highlights.remove(tag) : _highlights.add(tag))),
          ],
        ),
        const SizedBox(height: 16),
        MNoteField(controller: _comment, label: 'Write a review', hint: 'Share a little about your experience...', minLines: 3, maxLength: 2000),
        InkWell(
          onTap: () => Navigator.of(context).pushReplacement(
            MaterialPageRoute<void>(builder: (_) => ReportIssueFlow(repo: widget.repo, detail: d)),
          ),
          child: const MInfoBox(text: 'If something wasn’t right, you can also report an issue with your clean.'),
        ),
      ],
    );
  }
}

/// Tip after a clean (kept from the old app, now in the new look).
class TipScreen extends StatefulWidget {
  const TipScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<TipScreen> createState() => _TipScreenState();
}

class _TipScreenState extends State<TipScreen> {
  int _amount = 500;
  bool _busy = false;

  Future<void> _tip() async {
    setState(() => _busy = true);
    try {
      await widget.repo.tip(widget.detail.id, _amount);
      if (!mounted) return;
      showMessage(context, 'Thank you! ${widget.detail.cleaner?.first ?? 'Your cleaner'} will receive ${money(_amount)}.');
      Navigator.of(context).pop();
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } catch (error) {
      if (mounted) showMessage(context, stripeSheetClosed(error) ? 'The card step was closed.' : '$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final name = widget.detail.cleaner?.first ?? 'your cleaner';
    return MPage(
      title: 'Leave a tip',
      bottom: MButton('Send ${money(_amount)} tip', busy: _busy, onPressed: _tip),
      children: [
        MStatusHero(art: 'tip', title: 'Say thanks to $name.', body: '100% of your tip goes to $name. It’s charged to your saved card.'),
        Wrap(
          spacing: 10,
          runSpacing: 10,
          children: [
            for (final pence in const [200, 300, 500, 1000])
              MPill(label: money(pence).replaceAll('.00', ''), selected: _amount == pence, onTap: () => setState(() => _amount = pence)),
          ],
        ),
      ],
    );
  }
}

/// "23 — Payment successful" with a link to "23B — Your receipt".
class PaymentConfirmationScreen extends StatefulWidget {
  const PaymentConfirmationScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<PaymentConfirmationScreen> createState() => _PaymentConfirmationScreenState();
}

class _PaymentConfirmationScreenState extends State<PaymentConfirmationScreen> {
  bool _busy = false;

  @override
  Widget build(BuildContext context) {
    final d = widget.detail;
    final paid = d.paymentStatus == 'released';
    final total = d.totalPence + d.tipPence;
    return MPage(
      title: 'Payment details',
      children: [
        MStatusHero(
          art: 'payment_receipt',
          kicker: paid ? 'Payment successful' : 'Payment',
          title: paid ? 'All taken care of.' : _pendingTitle(d.paymentStatus),
          body: paid ? 'Your payment is complete and your receipt is ready.' : _pendingBody(d.paymentStatus),
        ),
        MCard(
          radius: MS.featureCard,
          color: MC.porcelain,
          border: false,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(paid ? 'Total paid' : 'Booking total', style: MT.caption),
              Text(money(total), style: MT.display),
            ],
          ),
        ),
        MCard(
          child: Column(
            children: [
              const MKeyValue('Payment method', 'Your saved card'),
              MKeyValue('Payment date', fullDate(d.date)),
              MKeyValue('Booking reference', d.reference),
            ],
          ),
        ),
        if (paid)
          MDetailRow(
            icon: Icons.receipt_long_outlined,
            title: 'View receipt',
            onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ReceiptScreen(repo: widget.repo, detail: d))),
          ),
        if (d.paymentStatus == 'unpaid' && d.stage == Stage.completed)
          MButton('Pay now', busy: _busy, onPressed: () async {
            setState(() => _busy = true);
            try {
              await widget.repo.payVisit(d.id);
              if (context.mounted) showMessage(context, 'Payment authorised.');
            } on MundoriaApiException catch (error) {
              if (context.mounted) showMessage(context, error.message);
            } catch (error) {
              if (context.mounted) showMessage(context, stripeSheetClosed(error) ? 'The card step was closed.' : '$error');
            } finally {
              if (mounted) setState(() => _busy = false);
            }
          }),
        MDetailRow(
          icon: Icons.help_outline_rounded,
          title: 'Need help with your payment?',
          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(
            builder: (_) => SupportConversationScreen(repo: widget.repo, starter: 'About the payment for ${d.reference}: '),
          )),
        ),
      ],
    );
  }

  static String _pendingTitle(String status) => switch (status) {
        'held' => 'Your card is on hold.',
        'refunded' => 'Payment refunded.',
        _ => 'Payment not yet taken.',
      };

  static String _pendingBody(String status) => switch (status) {
        'held' => 'We take payment the day after your clean, once you’re happy with it.',
        'refunded' => 'This payment was returned to your card.',
        _ => 'We’ll charge your saved card after your clean.',
      };
}

class ReceiptScreen extends StatefulWidget {
  const ReceiptScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<ReceiptScreen> createState() => _ReceiptScreenState();
}

class _ReceiptScreenState extends State<ReceiptScreen> {
  String? _busy;

  Future<void> _run(String which, Future<void> Function() action) async {
    setState(() => _busy = which);
    try {
      await action();
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } catch (_) {
      if (mounted) showMessage(context, 'We couldn’t get your receipt. Please try again.');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.detail;
    final extrasTotal = d.addOns.fold<int>(0, (sum, a) => sum + asInt(a['amountPence']));
    return MPage(
      title: 'Your receipt',
      bottom: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          MButton(
            'Download PDF',
            busy: _busy == 'pdf',
            onPressed: _busy != null ? null : () => _run('pdf', () => widget.repo.openInvoice(d.id)),
          ),
          const SizedBox(height: 8),
          MButton.secondary(
            'Share receipt',
            busy: _busy == 'share',
            onPressed: _busy != null
                ? null
                : () => _run('share', () async {
                      final file = await widget.repo.downloadInvoice(d.id, d.reference);
                      await Share.shareXFiles([XFile(file.path, mimeType: 'application/pdf')], subject: 'Mundoria receipt ${d.reference}');
                    }),
          ),
        ],
      ),
      children: [
        MCard(
          radius: MS.featureCard,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Art('brand_lockup', height: 22),
                  Spacer(),
                  MStatusChip('Paid', tone: MChipTone.success),
                ],
              ),
              const SizedBox(height: 16),
              const Text('Receipt', style: MT.screenTitle),
              const SizedBox(height: 12),
              MKeyValue('Receipt number', d.reference),
              MKeyValue('Issued', fullDate(d.date)),
              if (d.cleaner != null) MKeyValue('Cleaning professional', d.cleaner!.name),
              MKeyValue('Service address', d.place),
              const Divider(height: 24),
              MKeyValue('${d.serviceName} · ${hoursLabel(d.hours)}', money(d.totalPence - extrasTotal + d.discountPence)),
              for (final addOn in d.addOns) MKeyValue('${addOn['label']}', money(asInt(addOn['amountPence']))),
              if (d.discountPence > 0) MKeyValue('Discount', '−${money(d.discountPence)}'),
              if (d.tipPence > 0) MKeyValue('Tip', money(d.tipPence)),
              const Divider(height: 24),
              MKeyValue('Total paid', money(d.totalPence + d.tipPence), strong: true),
              const SizedBox(height: 8),
              const Text('Paid by your saved card. Card details stay with Stripe.', style: MT.caption),
            ],
          ),
        ),
      ],
    );
  }
}

/// SOS safety alert (kept from the old app, now in the new look).
class SosScreen extends StatefulWidget {
  const SosScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<SosScreen> createState() => _SosScreenState();
}

class _SosScreenState extends State<SosScreen> {
  final _note = TextEditingController();
  bool _busy = false;
  bool _sent = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() => _busy = true);
    try {
      await widget.repo.sos(widget.detail.id, _note.text.trim());
      setState(() => _sent = true);
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_sent) {
      return MPage(
        title: 'Safety alert',
        bottom: MButton('Done', onPressed: () => Navigator.of(context).pop()),
        children: const [
          MStatusHero(art: 'sos', title: 'Our team has been alerted.', body: 'Someone from Mundoria will contact you right away. If anyone is in immediate danger, call 999.'),
        ],
      );
    }
    return MPage(
      title: 'Safety alert',
      bottom: MButton('Send safety alert', kind: MButtonKind.danger, busy: _busy, onPressed: _send),
      children: [
        const MStatusHero(art: 'sos', title: 'Do you need urgent help?', body: 'This alerts the Mundoria team straight away about this visit.'),
        const MInfoBox(tone: MInfoTone.error, icon: Icons.warning_amber_rounded, text: 'If anyone is in immediate danger, call 999 first.'),
        MNoteField(controller: _note, label: 'What’s happening?', hint: 'Tell us briefly so we can help', minLines: 3),
      ],
    );
  }
}

/// Rebook from a booking page: wraps [RebookScreen].
class RebookFromDetail extends StatelessWidget {
  const RebookFromDetail({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  Widget build(BuildContext context) {
    return RebookScreen(
      repo: repo,
      last: BookingSummary(
        id: detail.id,
        status: detail.status,
        serviceType: detail.serviceType,
        date: detail.date,
        time: detail.time,
        hours: detail.hours,
        isRecurring: detail.isRecurring,
        amountPence: detail.totalPence,
      ),
    );
  }
}
