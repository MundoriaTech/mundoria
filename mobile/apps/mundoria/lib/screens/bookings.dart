import 'package:flutter/material.dart';

import '../data/catalog.dart';
import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/widgets.dart';
import 'account.dart';
import 'booking_detail.dart';
import 'booking_flow.dart';

/// "25 — My bookings" with Upcoming / Completed / Cancelled tabs.
class BookingsScreen extends StatefulWidget {
  const BookingsScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<BookingsScreen> createState() => _BookingsScreenState();
}

class _BookingsScreenState extends State<BookingsScreen> {
  late Future<List<BookingSummary>> _future = widget.repo.bookings();

  Future<void> _refresh() async {
    setState(() => _future = widget.repo.bookings());
    await _future;
  }

  void _open(BookingSummary booking) {
    Navigator.of(context)
        .push(MaterialPageRoute<void>(builder: (_) => BookingDetailScreen(repo: widget.repo, bookingId: booking.id)))
        .then((_) => _refresh());
  }

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 3,
      child: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 8),
              child: Row(
                children: [
                  const Expanded(child: Text('My bookings', style: MT.display)),
                  MIconCircle(
                    icon: Icons.notifications_none_rounded,
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(builder: (_) => NotificationsScreen(repo: widget.repo)),
                    ),
                  ),
                ],
              ),
            ),
            TabBar(
              labelStyle: MT.action.copyWith(color: MC.plum, fontWeight: FontWeight.w600),
              unselectedLabelStyle: MT.action.copyWith(color: MC.muted),
              labelColor: MC.plum,
              unselectedLabelColor: MC.muted,
              indicatorColor: MC.purple,
              indicatorWeight: 3,
              indicatorSize: TabBarIndicatorSize.tab,
              padding: const EdgeInsets.symmetric(horizontal: MS.margin - 8),
              tabs: const [Tab(text: 'Upcoming'), Tab(text: 'Completed'), Tab(text: 'Cancelled')],
            ),
            Expanded(
              child: FutureBuilder<List<BookingSummary>>(
                future: _future,
                builder: (context, snapshot) {
                  if (snapshot.connectionState != ConnectionState.done) return const MLoading();
                  if (snapshot.hasError) {
                    return ListView(padding: const EdgeInsets.all(MS.margin), children: [MErrorView(message: '${snapshot.error}', onRetry: _refresh)]);
                  }
                  final all = snapshot.data ?? const <BookingSummary>[];
                  final today = isoDate(DateTime.now());
                  final upcoming = all.where((b) => stageIsUpcoming(b.stage) && b.date.compareTo(today) >= 0).toList();
                  final done = all.where((b) => const {Stage.completed, Stage.awaitingConfirmation, Stage.disputed}.contains(b.stage)).toList()
                    ..sort((a, b) => b.date.compareTo(a.date));
                  final cancelled = all.where((b) => const {Stage.cancelled, Stage.noCleaner, Stage.noShow}.contains(b.stage)).toList()
                    ..sort((a, b) => b.date.compareTo(a.date));
                  return TabBarView(
                    children: [
                      _List(
                        onRefresh: _refresh,
                        header: 'Your upcoming cleans',
                        bookings: upcoming,
                        empty: MEmpty(
                          art: 'status_search',
                          title: 'Nothing booked yet.',
                          body: 'When you book a clean, it will appear here.',
                          action: MButton('Book a clean', expand: false, onPressed: () => DefaultTabController.of(context).animateTo(0)),
                        ),
                        onOpen: _open,
                        footer: _FavouritesLink(repo: widget.repo),
                      ),
                      _List(
                        onRefresh: _refresh,
                        header: 'Previous cleans',
                        bookings: done,
                        empty: const MEmpty(art: 'status_check', title: 'No completed cleans yet.', body: 'Your finished cleans and receipts will appear here.'),
                        onOpen: _open,
                        past: true,
                        repo: widget.repo,
                      ),
                      _List(
                        onRefresh: _refresh,
                        bookings: cancelled,
                        empty: const MEmpty(art: 'cancellation', title: 'No cancelled cleans.', body: 'Anything you cancel will appear here.'),
                        onOpen: _open,
                        cancelled: true,
                        repo: widget.repo,
                      ),
                    ],
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _List extends StatelessWidget {
  const _List({
    required this.onRefresh,
    required this.bookings,
    required this.empty,
    required this.onOpen,
    this.header,
    this.footer,
    this.past = false,
    this.cancelled = false,
    this.repo,
  });

  final Future<void> Function() onRefresh;
  final List<BookingSummary> bookings;
  final Widget empty;
  final ValueChanged<BookingSummary> onOpen;
  final String? header;
  final Widget? footer;
  final bool past;
  final bool cancelled;
  final CustomerRepo? repo;

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(MS.margin, 16, MS.margin, 120),
        children: [
          if (bookings.isEmpty) empty,
          if (bookings.isNotEmpty && header != null) ...[
            Text(header!, style: MT.label.copyWith(color: MC.muted)),
            const SizedBox(height: 12),
          ],
          for (final booking in bookings)
            cancelled
                ? _CancelledRow(booking: booking, onOpen: () => onOpen(booking), repo: repo!)
                : _BookingCard(booking: booking, onOpen: () => onOpen(booking), past: past, repo: repo),
          if (footer != null) footer!,
        ],
      ),
    );
  }
}

class _BookingCard extends StatelessWidget {
  const _BookingCard({required this.booking, required this.onOpen, this.past = false, this.repo});

  final BookingSummary booking;
  final VoidCallback onOpen;
  final bool past;
  final CustomerRepo? repo;

  @override
  Widget build(BuildContext context) {
    final stage = booking.stage;
    final service = serviceFor(booking.serviceType);
    final chip = switch (stage) {
      Stage.matching => const MStatusChip('Finding your cleaner', tone: MChipTone.warning, icon: Icons.hourglass_top_rounded),
      Stage.awaitingPayment => const MStatusChip('Payment needed', tone: MChipTone.error, icon: Icons.credit_card_rounded),
      Stage.onTheWay => const MStatusChip('On the way', tone: MChipTone.gold, icon: Icons.directions_walk_rounded),
      Stage.inProgress => const MStatusChip('In progress', tone: MChipTone.gold, icon: Icons.cleaning_services_rounded),
      Stage.completed => const MStatusChip('Completed', tone: MChipTone.success, icon: Icons.check_rounded),
      Stage.awaitingConfirmation => const MStatusChip('Finished', tone: MChipTone.success, icon: Icons.check_rounded),
      Stage.disputed => const MStatusChip('Under review', tone: MChipTone.warning),
      _ => const MStatusChip('Confirmed', icon: Icons.verified_rounded),
    };
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        MDateTile(date: booking.when),
        const SizedBox(width: 12),
        Expanded(
          child: MCard(
            onTap: onOpen,
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Art('regular_clean', height: 44),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(service?.label ?? booking.serviceType, style: MT.cardTitle),
                          Text(timeRange(booking.time, booking.hours), style: MT.caption.copyWith(color: MC.plum)),
                          Text(booking.place, style: MT.caption),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right_rounded, color: MC.plum),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    chip,
                    const Spacer(),
                    if (booking.hours > 0) Text(hoursLabel(booking.hours), style: MT.caption),
                  ],
                ),
                if (booking.cleanerName != null) ...[
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      MAvatar(name: booking.cleanerName!, url: booking.cleanerAvatar, size: 32),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(booking.cleanerName!, style: MT.label),
                            const Text('Your cleaner', style: MT.caption),
                          ],
                        ),
                      ),
                      if (!past && repo == null)
                        const Icon(Icons.chat_bubble_outline_rounded, color: MC.purple, size: 20),
                    ],
                  ),
                ],
                const SizedBox(height: 10),
                SizedBox(
                  height: 38,
                  child: OutlinedButton(
                    onPressed: onOpen,
                    style: OutlinedButton.styleFrom(
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.button)),
                      side: const BorderSide(color: MC.ink),
                      foregroundColor: MC.ink,
                    ),
                    child: Text(past ? 'View details' : 'View booking', style: MT.label.copyWith(color: MC.ink)),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _CancelledRow extends StatelessWidget {
  const _CancelledRow({required this.booking, required this.onOpen, required this.repo});

  final BookingSummary booking;
  final VoidCallback onOpen;
  final CustomerRepo repo;

  @override
  Widget build(BuildContext context) {
    final service = serviceFor(booking.serviceType);
    return MCard(
      onTap: onOpen,
      padding: const EdgeInsets.all(14),
      child: Row(
        children: [
          MDateTile(date: booking.when),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(service?.label ?? booking.serviceType, style: MT.cardTitle),
                Text(booking.time, style: MT.caption),
                const SizedBox(height: 6),
                MStatusChip(stageLabel(booking.stage), tone: MChipTone.neutral),
              ],
            ),
          ),
          if (service != null)
            MButton.text(
              'Rebook',
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => RebookScreen(repo: repo, last: booking)),
              ),
            ),
        ],
      ),
    );
  }
}

class _FavouritesLink extends StatelessWidget {
  const _FavouritesLink({required this.repo});

  final CustomerRepo repo;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: MDetailRow(
        icon: Icons.favorite_rounded,
        title: 'Favourite cleaners',
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => FavouritesScreen(repo: repo)),
        ),
      ),
    );
  }
}
