import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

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
import 'offers.dart';

/// "01/02/03 Book": new customer, returning customer, clean today.
class BookHome extends StatefulWidget {
  const BookHome({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<BookHome> createState() => _BookHomeState();
}

class _BookHomeState extends State<BookHome> {
  late Future<_HomeData> _future = _load();
  // The Mag loads on its own so a slow blog never holds up booking.
  late final Future<List<MagPost>> _mag = widget.repo.magPosts().catchError((_) => <MagPost>[]);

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
                  if (!_guest) _Hello(name: widget.repo.session.profile!.firstName),
                  const Text('What do you need?', style: MT.display),
                  const SizedBox(height: 20),
                ] else ...[
                  if (!_guest) _Hello(name: widget.repo.session.profile!.firstName),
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
                const SizedBox(height: 12),
                InkWell(
                  onTap: () => Navigator.of(context)
                      .push(MaterialPageRoute<void>(builder: (_) => OffersRewardsScreen(repo: widget.repo)))
                      .then((_) => _refresh()),
                  child: const Padding(
                    padding: EdgeInsets.symmetric(vertical: 14),
                    child: Row(
                      children: [
                        Expanded(child: Text('Offers & rewards', style: MT.cardTitle)),
                        Icon(Icons.chevron_right_rounded, color: MC.ink),
                      ],
                    ),
                  ),
                ),
                FutureBuilder<List<MagPost>>(
                  future: _mag,
                  builder: (context, mag) {
                    final posts = mag.data ?? const <MagPost>[];
                    if (posts.isEmpty) return const SizedBox.shrink();
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        MSectionTitle(
                          'From the Mundoria Mag',
                          trailing: InkWell(
                            onTap: () => openExternalUrl('${MundoriaConfig.apiBase}/blog'),
                            child: Text('See all', style: MT.label.copyWith(color: MC.purple)),
                          ),
                        ),
                        SizedBox(
                          // Photo + category + two lines of title, growing with the phone's font size.
                          height: 150 + 8 + _twoLines(context) * 1.5 + 16,
                          child: ListView(
                            scrollDirection: Axis.horizontal,
                            children: [for (final post in posts) _MagCard(post: post)],
                          ),
                        ),
                      ],
                    );
                  },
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

class _Hello extends StatelessWidget {
  const _Hello({required this.name});

  final String name;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Text(name.isEmpty ? 'Hello' : 'Hello, $name', style: MT.body.copyWith(color: MC.muted)),
    );
  }
}

/// A Mundoria Mag article, opening on the website.
class _MagCard extends StatelessWidget {
  const _MagCard({required this.post});

  final MagPost post;

  @override
  Widget build(BuildContext context) {
    final cover = post.coverUrl;
    final src = cover == null ? null : (cover.startsWith('/') ? '${MundoriaConfig.apiBase}$cover' : cover);
    return Container(
      width: 240,
      margin: const EdgeInsets.only(right: MS.gap),
      child: InkWell(
        borderRadius: BorderRadius.circular(MS.card),
        onTap: () => openExternalUrl('${MundoriaConfig.apiBase}/blog/${Uri.encodeComponent(post.slug)}'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(MS.card),
              child: SizedBox(
                height: 150,
                width: double.infinity,
                child: src == null
                    ? const ArtPhoto('blog_fresh', height: 150)
                    : Image.network(
                        src,
                        fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => const ArtPhoto('blog_fresh', height: 150),
                      ),
              ),
            ),
            const SizedBox(height: 8),
            if (post.category != null) Text(post.category!.toUpperCase(), style: MT.kicker, maxLines: 1),
            Text(post.title, style: MT.label, maxLines: 2, overflow: TextOverflow.ellipsis),
          ],
        ),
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
