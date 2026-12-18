import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/widgets.dart';
import 'after_clean.dart';
import 'cleaner_profile.dart';
import 'manage.dart';
import 'messages.dart';
import 'prepare.dart';
import 'support.dart';

/// One booking, shown for where it is in its life: matching (14), a time
/// suggested (14C), no cleaner (14B), payment needed (12B), confirmed and
/// preparation (15), on the way (18/18B), arrived (19), in progress (20),
/// extra time (20C), completed (21) and cancelled (32C/33).
class BookingDetailScreen extends StatefulWidget {
  const BookingDetailScreen({super.key, required this.repo, required this.bookingId, this.initial});

  final CustomerRepo repo;
  final String bookingId;

  /// Shown straight away while the latest state loads.
  final BookingDetail? initial;

  @override
  State<BookingDetailScreen> createState() => _BookingDetailScreenState();
}

class _BookingDetailScreenState extends State<BookingDetailScreen> {
  BookingDetail? _detail;
  Object? _error;
  Timer? _poll;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _detail = widget.initial;
    _load();
    // On the day, keep the status fresh without the customer pulling down.
    _poll = Timer.periodic(const Duration(seconds: 30), (_) {
      final stage = _detail?.stage;
      if (stage == Stage.onTheWay || stage == Stage.inProgress || stage == Stage.confirmed || stage == Stage.matching) {
        _load();
      }
    });
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final detail = await widget.repo.detail(widget.bookingId);
      if (mounted) {
        setState(() {
        _detail = detail;
        _error = null;
      });
      }
    } catch (error) {
      if (mounted) setState(() => _error = error);
    }
  }

  Future<void> _run(Future<void> Function() action, {String? done}) async {
    setState(() => _busy = true);
    try {
      await action();
      if (done != null && mounted) showMessage(context, done);
      await _load();
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } catch (error) {
      if (mounted) showMessage(context, stripeSheetClosed(error) ? 'The card step was closed.' : '$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _push(Widget screen) {
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen)).then((_) => _load());
  }

  @override
  Widget build(BuildContext context) {
    final detail = _detail;
    if (detail == null) {
      return MPage(
        title: 'Your booking',
        children: [
          if (_error != null)
            MErrorView(message: _error is MundoriaApiException ? (_error as MundoriaApiException).message : '$_error', onRetry: _load)
          else
            const MLoading(),
        ],
      );
    }
    return MPage(
      title: 'Your booking',
      actions: [
        if (stageIsUpcoming(detail.stage))
          TextButton(
            onPressed: () => _push(ManageBookingScreen(repo: widget.repo, bookingId: detail.id)),
            child: Text('Manage', style: MT.label.copyWith(color: MC.purple)),
          ),
      ],
      bottom: _bottom(detail),
      children: [
        ..._content(detail),
        // No cleaner has its own "Contact us" row.
        if (detail.stage != Stage.noCleaner) ...[
          const SizedBox(height: 8),
          _HelpCard(onTap: () => _help(detail)),
        ],
      ],
    );
  }

  List<Widget> _content(BookingDetail d) {
    final cleaner = d.cleaner;
    final proposal = d.proposal;
    final extra = d.extraTime;
    final widgets = <Widget>[];

    if (extra != null) widgets.add(_ExtraTimeCard(detail: d, extra: extra, busy: _busy, onDecide: (approve) => _decideExtraTime(d, extra, approve)));

    switch (d.stage) {
      case Stage.matching:
        if (proposal != null) {
          widgets.addAll(_proposal(d, proposal));
        } else {
          widgets.addAll([
            const SizedBox(height: 8),
            Text(longDate(d.date), style: MT.caption),
            const SizedBox(height: 4),
            const Text('Your next clean.', style: MT.display),
            Text('${d.serviceName} · ${hoursLabel(d.hours)}', style: MT.bodyMuted),
            const SizedBox(height: 20),
            const MFindingCard(),
            const MSectionTitle('Booking progress', top: 12),
            const MSteps(steps: [
              MStep('Booking received', done: true),
              MStep('Finding your cleaner', current: true, subtitle: 'Usually within a few hours'),
              MStep('Cleaner confirmed'),
              MStep('Your cleaning day'),
            ]),
          ]);
        }
      case Stage.noCleaner:
        widgets.addAll([
          const MStatusHero(
            art: 'cancellation',
            centred: true,
            title: 'We couldn’t find a cleaner.',
            body: 'No cleaner accepted your requested appointment. No payment will be collected for this unmatched booking.',
          ),
          MDetailRow(
            icon: Icons.calendar_month_outlined,
            title: 'Choose another time',
            subtitle: 'Try another date or arrival window',
            onTap: () => _push(RebookFromDetail(repo: widget.repo, detail: d)),
          ),
          MDetailRow(
            icon: Icons.help_outline_rounded,
            title: 'Contact us',
            subtitle: 'We can help you with your booking',
            onTap: () => _push(SupportConversationScreen(repo: widget.repo, starter: 'About my booking ${d.reference} on ${dayMonth(d.date)}: ')),
          ),
        ]);
      case Stage.awaitingPayment:
        widgets.addAll([
          const MStatusHero(art: 'status_card', kicker: 'Action required', title: 'Update your payment method.', body: 'We couldn’t reserve your payment.'),
          MCard(
            child: Column(
              children: [
                const MKeyValue('Status', 'Payment authorisation pending'),
                MKeyValue('Booking total', money(d.totalPence), strong: true),
              ],
            ),
          ),
          const MInfoBox(tone: MInfoTone.warning, text: 'Resolve the issue before the payment deadline shown in your booking, or the clean may be cancelled.'),
        ]);
      case Stage.confirmed:
        final late = _isLate(d);
        widgets.addAll([
          if (late)
            const MStatusHero(art: 'status_refresh', title: 'Your cleaner is running late.', body: 'We’ll keep you updated as we receive more information.')
          else
            MHeading('You’re all booked in.', subtitle: cleaner == null ? null : '${cleaner.first} has accepted your cleaning appointment.'),
          MCard(
            radius: MS.featureCard,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('CLEANER CONFIRMED', style: MT.kicker),
                const SizedBox(height: 6),
                Text(longDate(d.date), style: MT.sectionTitle),
                Text('${timeRange(d.time, d.hours)} · ${d.serviceName}', style: MT.caption.copyWith(color: MC.plum)),
                Text(d.place, style: MT.caption),
                if (cleaner != null) ...[
                  const Divider(height: 24),
                  _CleanerRow(
                    cleaner: cleaner,
                    onProfile: () => _push(CleanerProfileScreen(repo: widget.repo, cleanerId: cleaner.id)),
                    onMessage: () => _push(ConversationScreen(repo: widget.repo, bookingId: d.id)),
                    onCall: () => _call(d, cleaner),
                  ),
                ],
              ],
            ),
          ),
          const MSectionTitle('Prepare for your clean', top: 12),
          const Text('A few optional details to make your clean work for you.', style: MT.bodyMuted),
          const SizedBox(height: 12),
          _PrepTile(
            art: 'area_kitchen',
            title: 'Priority areas',
            subtitle: d.priorityAreas.isEmpty ? 'Tell your cleaner what matters most' : d.priorityAreas.join(' · '),
            done: d.priorityAreas.isNotEmpty,
            onTap: () => _push(PrioritiesScreen(repo: widget.repo, detail: d)),
          ),
          _PrepTile(
            art: 'access_key_safe',
            title: 'Access instructions',
            subtitle: d.accessInstructions ?? 'How will your cleaner get in?',
            done: d.accessInstructions != null,
            onTap: () => _push(AccessScreen(repo: widget.repo, detail: d)),
          ),
        ]);
      case Stage.onTheWay:
        final late = _isLate(d);
        widgets.addAll([
          MStatusHero(
            art: 'live_route',
            title: late ? 'Your cleaner is running late.' : '${cleaner?.first ?? 'Your cleaner'} is on the way.',
            body: late ? 'We’ll keep you updated as we receive more information.' : 'Your clean is just around the corner.',
            background: MC.champagne,
          ),
          MCard(
            color: MC.porcelain,
            border: false,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(late ? 'UPDATED ARRIVAL ESTIMATE' : 'EXPECTED ARRIVAL', style: MT.kicker),
                Text(d.time, style: MT.display),
                const Text('Arrival estimates may change with traffic.', style: MT.caption),
              ],
            ),
          ),
          if (cleaner != null)
            MCard(
              child: _CleanerRow(
                cleaner: cleaner,
                onProfile: () => _push(CleanerProfileScreen(repo: widget.repo, cleanerId: cleaner.id)),
                onMessage: () => _push(ConversationScreen(repo: widget.repo, bookingId: d.id)),
                onCall: () => _call(d, cleaner),
              ),
            ),
          _TodayCard(detail: d),
        ]);
      case Stage.inProgress:
        if (d.actualStart == null) {
          widgets.addAll([
            MStatusHero(
              art: 'cleaner_arrived',
              kicker: 'Arrived at your property',
              title: '${cleaner?.first ?? 'Your cleaner'} is here!',
              body: 'Your cleaner has arrived and is ready to get started.',
              background: MC.champagne,
            ),
            const MInfoBox(icon: Icons.hourglass_top_rounded, text: 'Waiting for your cleaning session to start.'),
            _TodayCard(detail: d),
          ]);
        } else {
          widgets.addAll(_inProgress(d));
        }
      case Stage.awaitingConfirmation:
      case Stage.completed:
      case Stage.disputed:
        widgets.addAll(_completed(d));
      case Stage.cancelled:
      case Stage.noShow:
        widgets.addAll([
          MStatusHero(
            art: 'cancellation',
            title: d.stage == Stage.noShow ? 'This visit was missed.' : 'Booking cancelled.',
            body: d.cancellationReason,
          ),
          if (d.canRestore)
            const MInfoBox(
              tone: MInfoTone.warning,
              title: 'Your card couldn’t be checked',
              text: 'You can still keep this clean. Add or confirm a card and we’ll restore your booking. '
                  'We only place a hold now; you’re charged after the clean.',
            ),
          _SummaryCard(detail: d),
          MDetailRow(
            icon: Icons.receipt_long_outlined,
            title: 'Refund and payment status',
            onTap: () => _push(RefundStatusScreen(repo: widget.repo, detail: d)),
          ),
        ]);
    }

    if (d.stage == Stage.matching || d.stage == Stage.awaitingPayment) {
      widgets.add(const MSectionTitle('Booking details'));
      widgets.add(_SummaryCard(detail: d));
    }
    return widgets;
  }

  List<Widget> _proposal(BookingDetail d, Map<String, dynamic> proposal) {
    final cleaner = asMap(proposal['cleaner']);
    final original = asMap(proposal['original']);
    final proposed = asMap(proposal['proposed']);
    return [
      const MStatusHero(art: 'change_request', title: 'Another time is available.', body: 'Review the suggested appointment before accepting it.'),
      MCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(d.serviceName, style: MT.cardTitle),
            const SizedBox(height: 10),
            const Text('Original request', style: MT.caption),
            Text('${dayMonth('${original['date']}')} · ${original['time']}',
                style: MT.body.copyWith(decoration: TextDecoration.lineThrough, color: MC.muted)),
            const Divider(height: 24),
            const Text('Suggested appointment', style: MT.caption),
            Text('${dayMonth('${proposed['date']}')} · ${proposed['time']}', style: MT.sectionTitle),
            const SizedBox(height: 10),
            Row(
              children: [
                MAvatar(name: '${cleaner['name'] ?? ''}', url: asStr(cleaner['avatarUrl']), size: 32),
                const SizedBox(width: 10),
                Expanded(child: Text('Suggested by ${cleaner['name']}', style: MT.label)),
                MRating(rating: asDoubleOrNull(cleaner['rating'])),
              ],
            ),
            if (asStr(proposal['note']) != null) ...[
              const SizedBox(height: 8),
              Text('“${proposal['note']}”', style: MT.bodyMuted),
            ],
          ],
        ),
      ),
      const MInfoBox(text: 'Subject to confirmation. If you accept, we’ll move your booking and ask this cleaner to confirm.'),
    ];
  }

  List<Widget> _inProgress(BookingDetail d) {
    final started = DateTime.tryParse(d.actualStart ?? '')?.toLocal();
    final finish = started?.add(Duration(minutes: (d.hours * 60).round()));
    final remaining = finish?.difference(DateTime.now());
    String remainingText() {
      if (remaining == null || remaining.isNegative) return 'Finishing up';
      final h = remaining.inHours;
      final m = remaining.inMinutes % 60;
      return h > 0 ? '${h}h ${m}m remaining' : '${m}m remaining';
    }

    return [
      MStatusHero(
        art: 'cleaning_in_progress',
        title: 'A little fresher already.',
        body: '${d.cleaner?.first ?? 'Your cleaner'} has started your clean. Your time is yours again.',
        background: MC.champagne,
      ),
      MCard(
        color: MC.porcelain,
        border: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('CLEANING IN PROGRESS', style: MT.kicker),
            Text(remainingText(), style: MT.sectionTitle),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(child: _Stat(label: 'Started at', value: started == null ? d.time : clockOf(started))),
                Expanded(child: _Stat(label: 'Expected finish', value: finish == null ? '—' : clockOf(finish))),
              ],
            ),
          ],
        ),
      ),
      if (d.priorityAreas.isNotEmpty) ...[
        const MSectionTitle('Your cleaning priorities', top: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [for (final area in d.priorityAreas) MStatusChip(area)]),
        const SizedBox(height: 8),
        const Text('These areas have been shared with your cleaner.', style: MT.caption),
      ],
      const SizedBox(height: 12),
      MDetailRow(icon: Icons.checklist_rounded, title: 'Your cleaning plan', subtitle: 'What’s included in your clean', onTap: () => _push(CleaningPlanScreen(detail: d))),
      _TodayCard(detail: d),
    ];
  }

  List<Widget> _completed(BookingDetail d) {
    final cleaner = d.cleaner;
    final ended = DateTime.tryParse(d.actualEnd ?? '')?.toLocal();
    return [
      const MStatusHero(
        art: 'cleaning_in_progress',
        kicker: 'Cleaning completed',
        title: 'Hello, fresh space.',
        body: 'Your clean is complete. We hope you’re enjoying your freshly cleaned home.',
      ),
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
                    const Text('Completed your clean', style: MT.caption),
                  ],
                ),
              ),
              IconButton(
                tooltip: cleaner.favourite ? 'Remove from favourites' : 'Add to favourites',
                icon: Icon(cleaner.favourite ? Icons.favorite_rounded : Icons.favorite_border_rounded, color: MC.purple),
                onPressed: () => _run(() => widget.repo.setFavourite(cleaner.id, !cleaner.favourite),
                    done: cleaner.favourite ? 'Removed from favourites.' : 'Added to your favourite cleaners.'),
              ),
            ],
          ),
        ),
      MCard(
        child: Column(
          children: [
            MKeyValue('Service', d.serviceName),
            MKeyValue('Completed on', dayMonth(d.date)),
            MKeyValue('Duration', hoursLabel(d.hours)),
            MKeyValue('Finished at', ended == null ? '—' : clockOf(ended)),
          ],
        ),
      ),
      if (d.stage == Stage.awaitingConfirmation)
        const MInfoBox(text: 'Happy with everything? Confirm your clean so we can pay your cleaner. If something wasn’t right, report an issue instead.'),
      if (d.openCases > 0)
        const MInfoBox(
          tone: MInfoTone.warning,
          icon: Icons.support_agent_rounded,
          text: 'We’re looking into an issue you reported.',
          title: 'Support case open',
        ),
      const SizedBox(height: 4),
      if (cleaner != null && d.tipPence == 0)
        MDetailRow(icon: Icons.volunteer_activism_outlined, title: 'Leave a tip for ${cleaner.first}', subtitle: '100% goes to your cleaner', onTap: () => _push(TipScreen(repo: widget.repo, detail: d))),
      MDetailRow(icon: Icons.receipt_long_outlined, title: 'Payment and receipt', onTap: () => _push(PaymentConfirmationScreen(repo: widget.repo, detail: d))),
      if (d.stage == Stage.completed)
        MDetailRow(
          icon: Icons.picture_as_pdf_outlined,
          title: 'Download invoice',
          subtitle: 'Ready once payment is taken, usually the day after your clean',
          onTap: _busy ? null : () => _run(() => widget.repo.openInvoice(d.id)),
        ),
      if (d.canReport)
        MDetailRow(icon: Icons.report_gmailerrorred_rounded, title: 'Report an issue with your clean', onTap: () => _push(ReportIssueFlow(repo: widget.repo, detail: d))),
      if (d.openCases > 0)
        MDetailRow(icon: Icons.fact_check_outlined, title: 'Track your support case', onTap: () => _push(CasesScreen(repo: widget.repo, bookingId: d.id))),
    ];
  }

  bool _isLate(BookingDetail d) {
    final start = d.startAt;
    if (start == null) return false;
    return DateTime.now().isAfter(start.add(const Duration(minutes: 10)));
  }

  Widget? _bottom(BookingDetail d) {
    final proposal = d.proposal;
    if (d.stage == Stage.matching && proposal != null) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          MButton('Accept new time', busy: _busy, onPressed: () => _run(() => widget.repo.decideProposal(d.id, true), done: 'Booking moved. We’ve asked your cleaner to confirm.')),
          const SizedBox(height: 8),
          MButton.secondary('Keep looking for my original time', onPressed: _busy ? null : () => _run(() => widget.repo.decideProposal(d.id, false), done: 'We’ll keep looking for your original time.')),
        ],
      );
    }
    switch (d.stage) {
      case Stage.noCleaner:
        // A fresh booking from the Book tab; "Choose another time" above
        // keeps this booking's details.
        return MButton('Book again', onPressed: () => Navigator.of(context).popUntil((route) => route.isFirst));
      case Stage.awaitingPayment:
        return MButton('Update payment method', busy: _busy, onPressed: () => _run(() => widget.repo.payVisit(d.id), done: 'Payment authorised.'));
      case Stage.awaitingConfirmation:
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MButton('Confirm my clean is done', busy: _busy, onPressed: () => _run(() => widget.repo.confirmCompletion(d.id), done: 'Thanks! Your clean is confirmed.')),
            if (d.canRate) ...[
              const SizedBox(height: 8),
              MButton.secondary('Rate your clean', onPressed: () => _push(RateScreen(repo: widget.repo, detail: d))),
            ],
          ],
        );
      case Stage.completed:
        if (d.canRate) return MButton('Rate your clean', onPressed: () => _push(RateScreen(repo: widget.repo, detail: d)));
        return MButton.secondary('Book this clean again', onPressed: () => _push(RebookFromDetail(repo: widget.repo, detail: d)));
      case Stage.cancelled:
        if (d.canRestore) {
          return Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              MButton('Pay and restore booking', busy: _busy, onPressed: () => _run(() => widget.repo.restoreBooking(d.id), done: 'Your booking is back on.')),
              const SizedBox(height: 8),
              MButton.secondary('Rebook a different time', onPressed: _busy ? null : () => _push(RebookFromDetail(repo: widget.repo, detail: d))),
            ],
          );
        }
        return MButton.secondary('Rebook', onPressed: () => _push(RebookFromDetail(repo: widget.repo, detail: d)));
      case Stage.confirmed:
      case Stage.onTheWay:
      case Stage.matching:
        return MButton.secondary('Manage booking', onPressed: () => _push(ManageBookingScreen(repo: widget.repo, bookingId: d.id)));
      default:
        return null;
    }
  }

  Future<void> _decideExtraTime(BookingDetail d, Map<String, dynamic> extra, bool approve) async {
    if (approve) {
      final ok = await confirmAction(
        context,
        title: 'Approve ${extra['minutes']} more minutes?',
        body: 'This adds ${money(asInt(extra['amountPence']))} to your booking, charged to your saved card.',
        confirm: 'Approve extra time',
      );
      if (!ok) return;
    }
    await _run(() => widget.repo.decideExtraTime(d.id, '${extra['id']}', approve), done: approve ? 'Extra time approved.' : 'Extra time declined.');
  }

  Future<void> _call(BookingDetail d, CleanerBrief cleaner) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => CallScreen(repo: widget.repo, bookingId: d.id, name: cleaner.first)));
  }

  void _help(BookingDetail d) {
    showModalBottomSheet<void>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(MS.margin, 0, MS.margin, MS.margin),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Need a hand?', style: MT.sectionTitle),
              const Text('We’re here to help with your booking.', style: MT.bodyMuted),
              const SizedBox(height: 12),
              MMenuRow(
                icon: Icons.support_agent_rounded,
                label: 'Message Mundoria support',
                onTap: () {
                  Navigator.of(sheet).pop();
                  _push(SupportConversationScreen(repo: widget.repo, starter: 'About my booking ${d.reference} on ${dayMonth(d.date)}: '));
                },
              ),
              if (d.cleaner != null && stageIsUpcoming(d.stage))
                MMenuRow(
                  icon: Icons.chat_bubble_outline_rounded,
                  label: 'Message ${d.cleaner!.first}',
                  onTap: () {
                    Navigator.of(sheet).pop();
                    _push(ConversationScreen(repo: widget.repo, bookingId: d.id));
                  },
                ),
              if (d.canReport)
                MMenuRow(
                  icon: Icons.report_gmailerrorred_rounded,
                  label: 'Report an issue with your clean',
                  onTap: () {
                    Navigator.of(sheet).pop();
                    _push(ReportIssueFlow(repo: widget.repo, detail: d));
                  },
                ),
              if (d.stage == Stage.inProgress || d.stage == Stage.onTheWay)
                MMenuRow(
                  icon: Icons.health_and_safety_outlined,
                  label: 'Safety alert (SOS)',
                  danger: true,
                  onTap: () {
                    Navigator.of(sheet).pop();
                    _push(SosScreen(repo: widget.repo, detail: d));
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: MT.caption),
        Text(value, style: MT.cardTitle),
      ],
    );
  }
}

class _CleanerRow extends StatelessWidget {
  const _CleanerRow({required this.cleaner, required this.onProfile, required this.onMessage, required this.onCall});

  final CleanerBrief cleaner;
  final VoidCallback onProfile;
  final VoidCallback onMessage;
  final VoidCallback onCall;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        InkWell(onTap: onProfile, customBorder: const CircleBorder(), child: MAvatar(name: cleaner.name, url: cleaner.avatarUrl)),
        const SizedBox(width: 12),
        Expanded(
          child: InkWell(
            onTap: onProfile,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(cleaner.name, style: MT.cardTitle),
                Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [MRating(rating: cleaner.rating), Text('  View profile', style: MT.caption.copyWith(color: MC.purple))]),
              ],
            ),
          ),
        ),
        MIconCircle(icon: Icons.chat_bubble_outline_rounded, onTap: onMessage),
        const SizedBox(width: 8),
        MIconCircle(icon: Icons.call_outlined, onTap: onCall),
      ],
    );
  }
}

class _PrepTile extends StatelessWidget {
  const _PrepTile({required this.art, required this.title, required this.subtitle, required this.onTap, this.done = false});

  final String art;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  final bool done;

  @override
  Widget build(BuildContext context) {
    return MCard(
      onTap: onTap,
      padding: const EdgeInsets.all(12),
      child: Row(
        children: [
          Art(art, height: 56),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: MT.cardTitle),
                Text(subtitle, style: MT.caption, maxLines: 2, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          Icon(done ? Icons.check_circle_rounded : Icons.chevron_right_rounded, color: done ? MC.success : MC.plum),
        ],
      ),
    );
  }
}

class _TodayCard extends StatelessWidget {
  const _TodayCard({required this.detail});

  final BookingDetail detail;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const MSectionTitle('Today’s booking', top: 12),
        MCard(
          child: Row(
            children: [
              const Art('regular_clean', height: 48),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${detail.serviceName} · ${hoursLabel(detail.hours)}', style: MT.label),
                    Text(timeRange(detail.time, detail.hours), style: MT.caption),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _SummaryCard extends StatelessWidget {
  const _SummaryCard({required this.detail});

  final BookingDetail detail;

  @override
  Widget build(BuildContext context) {
    final d = detail;
    return MCard(
      child: Column(
        children: [
          MDetailRow(icon: Icons.calendar_today_outlined, title: longDate(d.date), subtitle: '${d.time} · ${hoursLabel(d.hours)}'),
          MDetailRow(icon: Icons.place_outlined, title: d.place, subtitle: d.addressLine),
          MDetailRow(icon: Icons.repeat_rounded, title: d.serviceName, subtitle: d.isRecurring ? 'Repeats ${d.pattern ?? ''}'.trim() : 'One visit'),
          MDetailRow(icon: Icons.confirmation_number_outlined, title: 'Booking reference', subtitle: d.reference),
        ],
      ),
    );
  }
}

class _HelpCard extends StatelessWidget {
  const _HelpCard({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return MCard(
      onTap: onTap,
      color: MC.porcelain,
      border: false,
      child: const Row(
        children: [
          Icon(Icons.help_outline_rounded, color: MC.purple),
          SizedBox(width: 12),
          Expanded(child: Text('Need help with your booking?', style: MT.label)),
          Icon(Icons.chevron_right_rounded, color: MC.plum),
        ],
      ),
    );
  }
}

/// "20C — Extra time approval" as a card on the booking page.
class _ExtraTimeCard extends StatelessWidget {
  const _ExtraTimeCard({required this.detail, required this.extra, required this.busy, required this.onDecide});

  final BookingDetail detail;
  final Map<String, dynamic> extra;
  final bool busy;
  final ValueChanged<bool> onDecide;

  @override
  Widget build(BuildContext context) {
    final minutes = asInt(extra['minutes']);
    final amount = asInt(extra['amountPence']);
    return MCard(
      radius: MS.featureCard,
      color: MC.champagne,
      border: false,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('ADDITIONAL CLEANING TIME', style: MT.kicker),
          const SizedBox(height: 4),
          const Text('Your cleaner has requested more time to complete your clean.', style: MT.cardTitle),
          if (asStr(extra['reason']) != null) ...[
            const SizedBox(height: 6),
            Text('“${extra['reason']}”', style: MT.bodyMuted),
          ],
          const SizedBox(height: 10),
          MKeyValue('Requested', minutes % 60 == 0 ? hoursLabel(minutes / 60) : '$minutes minutes'),
          MKeyValue('Additional cost', money(amount)),
          MKeyValue('New estimated total', money(detail.totalPence + amount), strong: true),
          const SizedBox(height: 8),
          const Text('No extra time is charged without your approval.', style: MT.caption),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(child: MButton.secondary('Decline', onPressed: busy ? null : () => onDecide(false))),
              const SizedBox(width: 10),
              Expanded(child: MButton('Approve', busy: busy, onPressed: () => onDecide(true))),
            ],
          ),
        ],
      ),
    );
  }
}

/// "20B — Your cleaning plan".
class CleaningPlanScreen extends StatelessWidget {
  const CleaningPlanScreen({super.key, required this.detail});

  final BookingDetail detail;

  static const _tasks = <(String, List<String>)>[
    ('Kitchen', ['Worktops and splashbacks wiped', 'Hob and appliance fronts cleaned', 'Sink and taps shined', 'Floor vacuumed and mopped']),
    ('Bathrooms', ['Toilet, bath and shower cleaned', 'Basin, taps and mirrors shined', 'Tiles wiped', 'Floor mopped']),
    ('Bedrooms and living areas', ['Surfaces dusted', 'Beds made (linen changed if requested)', 'Floors vacuumed', 'Bins emptied']),
  ];

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Your cleaning plan',
      children: [
        MHeading('Your cleaning plan', subtitle: 'What’s included in your ${detail.serviceName.toLowerCase()}.'),
        for (final (room, tasks) in _tasks) ...[
          MSectionTitle(room, top: 8),
          MCard(
            child: Column(
              children: [
                for (final task in tasks)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(
                      children: [
                        const Icon(Icons.check_circle_outline_rounded, color: MC.purple, size: 20),
                        const SizedBox(width: 10),
                        Expanded(child: Text(task, style: MT.body)),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        if (detail.addOns.isNotEmpty) ...[
          const MSectionTitle('Your extras', top: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [for (final a in detail.addOns) MStatusChip('${a['label']}')]),
        ],
        const SizedBox(height: 16),
        const MInfoBox(text: 'Tasks are subject to your selected service and booked duration.'),
      ],
    );
  }
}
