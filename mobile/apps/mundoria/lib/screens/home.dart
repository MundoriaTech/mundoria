import 'package:flutter/material.dart';

import '../data/catalog.dart';
import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/widgets.dart';
import 'account.dart';
import 'auth.dart';
import 'booking_detail.dart';
import 'booking_flow.dart';
import 'manage.dart';

/// "01/02/03 Book": new customer, returning customer, clean today.
class BookHome extends StatefulWidget {
  const BookHome({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<BookHome> createState() => _BookHomeState();
}

class _BookHomeState extends State<BookHome> {
  late Future<_HomeData> _future = _load();

  bool get _guest => widget.repo.session.profile == null;

  Future<_HomeData> _load() async {
    if (_guest) return const _HomeData(hasHistory: false, unread: 0);
    final results = await Future.wait([
      widget.repo.bookings(),
      widget.repo.notifications().then((value) => value.$2).catchError((_) => 0),
    ]);
    final bookings = results[0] as List<BookingSummary>;
    final today = isoDate(DateTime.now());
    final upcoming = bookings.where((b) => stageIsUpcoming(b.stage) && b.date.compareTo(today) >= 0).toList();
    final past = bookings.where((b) => b.stage == Stage.completed).toList()
      ..sort((a, b) => b.date.compareTo(a.date));
    return _HomeData(
      next: upcoming.isEmpty ? null : upcoming.first,
      last: past.isEmpty ? null : past.first,
      hasHistory: bookings.isNotEmpty,
      unread: results[1] as int,
    );
  }

  Future<void> _refresh() async {
    setState(() => _future = _load());
    await _future;
  }

  void _openGroup(String key) {
    Navigator.of(context)
        .push(MaterialPageRoute<void>(builder: (_) => ServiceDiscovery(repo: widget.repo, group: groupFor(key))))
        .then((_) => _refresh());
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      bottom: false,
      child: RefreshIndicator(
        onRefresh: _refresh,
        child: FutureBuilder<_HomeData>(
          future: _future,
          builder: (context, snapshot) {
            final data = snapshot.data;
            final today = isoDate(DateTime.now());
            final cleanToday = data?.next != null && data!.next!.date == today;
            return ListView(
              padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 120),
              children: [
                Row(
                  children: [
                    // The logo shrinks before the Sign in button does, for large text settings.
                    const Expanded(
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: FittedBox(fit: BoxFit.scaleDown, child: Art('brand_lockup', height: 30)),
                      ),
                    ),
                    const SizedBox(width: 12),
                    if (_guest)
                      MButton.text(
                        'Sign in',
                        icon: Icons.person_outline_rounded,
                        onPressed: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(builder: (_) => SignInScreen(session: widget.repo.session)),
                        ),
                      )
                    else
                      MIconCircle(
                        icon: Icons.notifications_none_rounded,
                        badge: data?.unread ?? 0,
                        onTap: () => Navigator.of(context)
                            .push(MaterialPageRoute<void>(builder: (_) => NotificationsScreen(repo: widget.repo)))
                            .then((_) => _refresh()),
                      ),
                  ],
                ),
                const SizedBox(height: 20),
                if (data == null && snapshot.connectionState != ConnectionState.done)
                  const MLoading()
                else if (data?.next == null) ...[
                  const Text('What do you need?', style: MT.display),
                  const SizedBox(height: 20),
                ] else ...[
                  const Text('Book', style: MT.display),
                  const SizedBox(height: 16),
                  _NextCleanCard(booking: data!.next!, today: cleanToday, repo: widget.repo, onChanged: _refresh),
                  const SizedBox(height: 4),
                  MButton.secondary(
                    'Manage booking',
                    onPressed: () => Navigator.of(context)
                        .push(MaterialPageRoute<void>(builder: (_) => ManageBookingScreen(repo: widget.repo, bookingId: data.next!.id)))
                        .then((_) => _refresh()),
                  ),
                  const MSectionTitle('Book a service'),
                ],
                _ServiceGrid(onOpen: _openGroup),
                if (data?.last != null) ...[
                  const SizedBox(height: 20),
                  InkWell(
                    onTap: () => Navigator.of(context)
                        .push(MaterialPageRoute<void>(builder: (_) => RebookScreen(repo: widget.repo, last: data!.last!)))
                        .then((_) => _refresh()),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Book your last clean again',
                              style: MT.cardTitle.copyWith(color: MC.purple),
                            ),
                          ),
                          const Icon(Icons.chevron_right_rounded, color: MC.purple),
                        ],
                      ),
                    ),
                  ),
                ],
                const MSectionTitle('From the blog'),
                SizedBox(
                  // Photo + two lines of title, growing with the phone's font size.
                  height: 150 + 8 + _twoLines(context) + 16,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    children: const [
                      _BlogCard(art: 'blog_fresh', title: 'Keeping your home fresh between cleans'),
                      _BlogCard(art: 'blog_guests', title: 'Getting your space ready for guests'),
                      _BlogCard(art: 'pop_oneoff', title: 'Getting ready for your first clean'),
                    ],
                  ),
                ),
                const MSectionTitle('Popular services'),
                SizedBox(
                  height: 120 + 8 + _twoLines(context) + 8,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    children: [
                      _PopularCard(art: 'pop_regular', label: 'Regular cleaning', onTap: () => _openGroup('house')),
                      _PopularCard(art: 'pop_oneoff', label: 'One-off cleaning', onTap: () => _openGroup('house')),
                      _PopularCard(art: 'pop_laundry', label: 'Laundry', onTap: () => _openGroup('house')),
                      _PopularCard(art: 'pop_ironing', label: 'Ironing', onTap: () => _openGroup('house')),
                      _PopularCard(art: 'svc_recovery', label: 'Recovery cleaning', onTap: () => _openGroup('recovery')),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// Height of two lines of [MT.label] at the phone's font size, so the
/// fixed-height carousels don't cut their titles off on larger text settings.
double _twoLines(BuildContext context) => MediaQuery.textScalerOf(context).scale(MT.label.fontSize!) * MT.label.height! * 2;

class _HomeData {
  const _HomeData({this.next, this.last, required this.hasHistory, required this.unread});

  final BookingSummary? next;
  final BookingSummary? last;
  final bool hasHistory;
  final int unread;
}

class _NextCleanCard extends StatelessWidget {
  const _NextCleanCard({required this.booking, required this.today, required this.repo, required this.onChanged});

  final BookingSummary booking;
  final bool today;
  final CustomerRepo repo;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context) {
    final who = booking.cleanerName;
    return MCard(
      padding: const EdgeInsets.all(18),
      radius: MS.featureCard,
      color: today ? MC.porcelain : Colors.white,
      onTap: () => Navigator.of(context)
          .push(MaterialPageRoute<void>(builder: (_) => BookingDetailScreen(repo: repo, bookingId: booking.id)))
          .then((_) => onChanged()),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(today ? 'Your clean is today' : 'Your next clean', style: MT.sectionTitle),
          const SizedBox(height: 8),
          Text(
            today
                ? [if (who != null) who, booking.time].join(' · ')
                : '${longDate(booking.date)} · ${booking.time}',
            style: MT.bodyMuted,
          ),
          if (booking.stage == Stage.matching) ...[
            const SizedBox(height: 10),
            const MStatusChip('Finding your cleaner', tone: MChipTone.warning, icon: Icons.hourglass_top_rounded),
          ],
        ],
      ),
    );
  }
}

class _ServiceGrid extends StatelessWidget {
  const _ServiceGrid({required this.onOpen});

  final ValueChanged<String> onOpen;

  @override
  Widget build(BuildContext context) {
    return MArtGrid(
      aspect: 1.05,
      children: [
        for (final (key, label, art) in const [
          ('house', 'House', 'svc_house'),
          ('moving', 'Moving in/out', 'svc_moving'),
          ('office', 'Office', 'svc_office'),
          ('airbnb', 'Airbnb', 'svc_airbnb'),
        ])
          Material(
            color: MC.tile,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.featureCard)),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: () => onOpen(key),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(10, 10, 12, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(child: Center(child: Art(art, height: 120))),
                    Row(
                      children: [
                        Flexible(child: Text(label, style: MT.cardTitle.copyWith(fontSize: 15))),
                        const SizedBox(width: 4),
                        const Icon(Icons.north_east_rounded, size: 16, color: MC.plum),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _BlogCard extends StatelessWidget {
  const _BlogCard({required this.art, required this.title});

  final String art;
  final String title;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 240,
      margin: const EdgeInsets.only(right: MS.gap),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ArtPhoto(art, height: 150),
          const SizedBox(height: 8),
          Text(title, style: MT.label, maxLines: 2, overflow: TextOverflow.ellipsis),
        ],
      ),
    );
  }
}

class _PopularCard extends StatelessWidget {
  const _PopularCard({required this.art, required this.label, required this.onTap});

  final String art;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 150,
      margin: const EdgeInsets.only(right: MS.gap),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(MS.card),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ArtPhoto(art, height: 120),
            const SizedBox(height: 8),
            Text(label, style: MT.label, maxLines: 2, overflow: TextOverflow.ellipsis),
          ],
        ),
      ),
    );
  }
}

/// "Reviewed V2 / Discovery — House" and friends: the services in a group.
class ServiceDiscovery extends StatelessWidget {
  const ServiceDiscovery({super.key, required this.repo, required this.group});

  final CustomerRepo repo;
  final ServiceGroup group;

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: group.title,
      children: [
        Container(
          height: 200,
          decoration: BoxDecoration(color: MC.tile, borderRadius: BorderRadius.circular(MS.featureCard)),
          child: Center(child: Art(group.art, height: 170)),
        ),
        const SizedBox(height: 20),
        Text(group.title, style: MT.screenTitle),
        const SizedBox(height: 6),
        Text(group.intro, style: MT.bodyMuted),
        const SizedBox(height: 20),
        for (final service in group.services)
          MCard(
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => BookingFlow(repo: repo, service: service)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(service.label, style: MT.cardTitle),
                      const SizedBox(height: 4),
                      Text(service.blurb, style: MT.caption),
                      const SizedBox(height: 8),
                      Text('From ${hoursLabel(service.hours)}', style: MT.label.copyWith(color: MC.purple)),
                    ],
                  ),
                ),
                const Icon(Icons.chevron_right_rounded, color: MC.plum),
              ],
            ),
          ),
      ],
    );
  }
}
