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
      widget.repo.notifications().then<(List<AppNotification>, int)>((v) => v).catchError((_) => (<AppNotification>[], 0)),
    ]);
    final (notes, unread) = results[1] as (List<AppNotification>, int);
    final bookings = results[0] as List<BookingSummary>;
    final today = isoDate(DateTime.now());
    final upcoming = bookings.where((b) => stageIsUpcoming(b.stage) && b.date.compareTo(today) >= 0).toList();
    final past = bookings.where((b) => b.stage == Stage.completed).toList()..sort((a, b) => b.date.compareTo(a.date));
    return _HomeData(
      next: upcoming.isEmpty ? null : upcoming.first,
      last: past.isEmpty ? null : past.first,
      hasHistory: bookings.isNotEmpty,
      unread: unread,
      latest: notes.isEmpty ? null : notes.first,
    );
  }

  Future<void> _refresh() async {
    setState(() => _future = _load());
    await _future;
  }

  void _openGroup(String key) {
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ServiceDiscovery(repo: widget.repo, group: groupFor(key)))).then((_) => _refresh());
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
                        // Sized up front: an image with no size yet would break FittedBox.
                        child: FittedBox(fit: BoxFit.scaleDown, child: SizedBox(width: 186, height: 30, child: Art('brand_lockup', height: 30))),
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
                        onTap: () =>
                            Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => NotificationsScreen(repo: widget.repo))).then((_) => _refresh()),
                      ),
                  ],
                ),
                const SizedBox(height: 24),
                Text(
                  _guest || widget.repo.session.profile!.firstName.isEmpty
                      ? 'What do you need?'
                      : 'Hello ${widget.repo.session.profile!.firstName}, what do you need?',
                  style: MT.display,
                ),
                const SizedBox(height: 20),
                if (data == null && snapshot.connectionState != ConnectionState.done)
                  const MLoading()
                else if (data?.next != null) ...[
                  _NextCleanCard(booking: data!.next!, today: cleanToday, repo: widget.repo, onChanged: _refresh),
                  const SizedBox(height: 4),
                  MButton.secondary(
                    'Manage booking',
                    onPressed: () => Navigator.of(context)
                        .push(MaterialPageRoute<void>(builder: (_) => ManageBookingScreen(repo: widget.repo, bookingId: data.next!.id)))
                        .then((_) => _refresh()),
                  ),
                  const SizedBox(height: 20),
                ],
                _CategoryGrid(onOpen: _openGroup),
                const SizedBox(height: 8),
                if (data?.last != null)
                  _ArrowRow(
                    label: 'Book your last clean again',
                    onTap: () => Navigator.of(context)
                        .push(MaterialPageRoute<void>(builder: (_) => RebookScreen(repo: widget.repo, last: data!.last!)))
                        .then((_) => _refresh()),
                  ),
                _ArrowRow(
                  label: 'Offers & rewards',
                  onTap: () =>
                      Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => OffersRewardsScreen(repo: widget.repo))).then((_) => _refresh()),
                ),
                if (data?.latest != null) ...[
                  const SizedBox(height: 4),
                  _NotificationCard(
                    note: data!.latest!,
                    onTap: () =>
                        Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => NotificationsScreen(repo: widget.repo))).then((_) => _refresh()),
                  ),
                ],
                const MSectionTitle('Popular services', top: 12),
                SizedBox(
                  height: 132 + _twoLines(context, MT.cardTitle) + 28,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    clipBehavior: Clip.none,
                    children: [
                      for (final value in const ['regular', 'deep_clean', 'one_off', 'end_of_tenancy', 'office'])
                        if (serviceFor(value) case final service?)
                          _PhotoCard(
                            photo: servicePhoto(service),
                            label: service.label,
                            titleStyle: MT.cardTitle,
                            onTap: () => Navigator.of(context)
                                .push(MaterialPageRoute<void>(builder: (_) => BookingFlow(repo: widget.repo, service: service)))
                                .then((_) => _refresh()),
                          ),
                    ],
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
                          'From the blog',
                          trailing: TextButton(
                            onPressed: () => Navigator.of(context).push(
                              MaterialPageRoute<void>(builder: (_) => BlogScreen(repo: widget.repo)),
                            ),
                            child: Text('See all', style: MT.body.copyWith(color: MC.purple, fontWeight: FontWeight.w600)),
                          ),
                        ),
                        SizedBox(
                          height: 132 + _twoLines(context, MT.body) + 28,
                          child: ListView(
                            scrollDirection: Axis.horizontal,
                            clipBehavior: Clip.none,
                            children: [for (final post in posts) _MagCard(post: post)],
                          ),
                        ),
                      ],
                    );
                  },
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
double _twoLines(BuildContext context, TextStyle style) => MediaQuery.textScalerOf(context).scale(style.fontSize!) * style.height! * 2;

class _HomeData {
  const _HomeData({this.next, this.last, this.latest, required this.hasHistory, required this.unread});

  final AppNotification? latest;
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
      onTap: () =>
          Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BookingDetailScreen(repo: repo, bookingId: booking.id))).then((_) => onChanged()),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(today ? 'Your clean is today' : 'Your next clean', style: MT.sectionTitle),
          const SizedBox(height: 8),
          Text(
            today ? [if (who != null) who, booking.time].join(' · ') : '${longDate(booking.date)} · ${booking.time}',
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

/// Figma home tiles: House, Workspace and Recovery, each with its 3D render.
class _CategoryGrid extends StatelessWidget {
  const _CategoryGrid({required this.onOpen});

  final ValueChanged<String> onOpen;

  @override
  Widget build(BuildContext context) {
    return MArtGrid(
      aspect: 1.25,
      children: [
        for (final group in serviceGroups)
          Material(
            // The renders' own background, so the tile reads as one piece.
            color: const Color(0xFFFBF8FF),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.card)),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: () => onOpen(group.key),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(14, 12, 10, 0),
                    child: Row(
                      children: [
                        Expanded(child: Text(group.title, style: MT.cardTitle, maxLines: 1, overflow: TextOverflow.ellipsis)),
                        const _ArrowCircle(icon: Icons.north_east_rounded),
                      ],
                    ),
                  ),
                  Expanded(child: Image.asset('assets/art/${group.art}.png', fit: BoxFit.cover, alignment: Alignment.bottomCenter)),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// Figma's lilac arrow circle on tiles and rows.
class _ArrowCircle extends StatelessWidget {
  const _ArrowCircle({required this.icon});

  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 28,
      height: 28,
      decoration: const BoxDecoration(color: MC.lilac, shape: BoxShape.circle),
      child: Icon(icon, size: 18, color: MC.purple),
    );
  }
}

/// "Offers & rewards  →" style row.
class _ArrowRow extends StatelessWidget {
  const _ArrowRow({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 16),
        child: Row(
          children: [
            Expanded(child: Text(label, style: MT.cardTitle.copyWith(fontWeight: FontWeight.w500))),
            const _ArrowCircle(icon: Icons.arrow_forward_rounded),
          ],
        ),
      ),
    );
  }
}

/// Figma "Notification" card: the latest notification on the home screen.
class _NotificationCard extends StatelessWidget {
  const _NotificationCard({required this.note, required this.onTap});

  final AppNotification note;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return MCard(
      color: MC.cardTint,
      border: false,
      padding: const EdgeInsets.all(20),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(child: Text('Notification', style: MT.sectionTitle)),
              if (!note.read) Container(width: 10, height: 10, decoration: const BoxDecoration(color: MC.orange, shape: BoxShape.circle)),
            ],
          ),
          const SizedBox(height: 6),
          if (note.title.isNotEmpty) Text(note.title, style: MT.body.copyWith(fontWeight: FontWeight.w600)),
          if (note.body.isNotEmpty) Text(note.body, style: MT.body, maxLines: 3, overflow: TextOverflow.ellipsis),
        ],
      ),
    );
  }
}

/// Figma photo card: stock photo on top, title on a tinted panel below.
class _PhotoCard extends StatelessWidget {
  const _PhotoCard({required this.label, required this.onTap, required this.titleStyle, this.photo, this.image});

  final String? photo;
  final Widget? image;
  final String label;
  final TextStyle titleStyle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 220,
      margin: const EdgeInsets.only(right: MS.gap),
      child: Material(
        color: MC.cardTint,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.card)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(height: 132, child: image ?? Photo(photo!, radius: 0)),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: Text(label, style: titleStyle, maxLines: 2, overflow: TextOverflow.ellipsis),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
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
    const fallback = ArtPhoto('blog_fresh', height: 132, radius: 0);
    return _PhotoCard(
      label: post.title,
      titleStyle: MT.body,
      image: src == null ? fallback : Image.network(src, fit: BoxFit.cover, errorBuilder: (_, __, ___) => fallback),
      onTap: () => openArticle(context, post),
    );
  }
}

/// Opens a Mag article on the website, saying so if the phone can't.
Future<void> openArticle(BuildContext context, MagPost post) async {
  try {
    await openExternalUrl('${MundoriaConfig.apiBase}/blog/${Uri.encodeComponent(post.slug)}');
  } catch (_) {
    if (context.mounted) showMessage(context, 'We couldn’t open this article. Please try again.');
  }
}

/// "From the blog → See all": every published Mundoria Mag article.
class BlogScreen extends StatefulWidget {
  const BlogScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<BlogScreen> createState() => _BlogScreenState();
}

class _BlogScreenState extends State<BlogScreen> {
  late Future<List<MagPost>> _posts = widget.repo.magPosts(limit: 50);

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<MagPost>>(
      future: _posts,
      builder: (context, snapshot) {
        final posts = snapshot.data;
        return MPage(
          title: 'From the blog',
          children: [
            const Text('From the blog', style: MT.display),
            const SizedBox(height: 6),
            const Text('Tips and stories from the Mundoria Mag.', style: MT.bodyMuted),
            const SizedBox(height: 20),
            if (snapshot.hasError)
              MErrorView(message: '${snapshot.error}', onRetry: () => setState(() => _posts = widget.repo.magPosts(limit: 50)))
            else if (posts == null)
              const MLoading()
            else if (posts.isEmpty)
              const Text('No articles yet. Check back soon.', style: MT.bodyMuted)
            else
              for (final post in posts) _BlogRow(post: post),
          ],
        );
      },
    );
  }
}

class _BlogRow extends StatelessWidget {
  const _BlogRow({required this.post});

  final MagPost post;

  @override
  Widget build(BuildContext context) {
    final cover = post.coverUrl;
    final src = cover == null ? null : (cover.startsWith('/') ? '${MundoriaConfig.apiBase}$cover' : cover);
    const fallback = ArtPhoto('blog_fresh', height: 80, radius: MS.button);
    return Padding(
      padding: const EdgeInsets.only(bottom: MS.gap),
      child: Material(
        color: MC.cardTint,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.card)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => openArticle(context, post),
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Row(
              children: [
                SizedBox(
                  width: 112,
                  height: 80,
                  child: src == null
                      ? fallback
                      : ClipRRect(
                          borderRadius: BorderRadius.circular(MS.button),
                          child: Image.network(src, fit: BoxFit.cover, errorBuilder: (_, __, ___) => fallback),
                        ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (post.category != null) Text(post.category!.toUpperCase(), style: MT.kicker, maxLines: 1),
                      Text(post.title, style: MT.itemTitle, maxLines: 3, overflow: TextOverflow.ellipsis),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Figma "House" / "Workspace" / "Recovery": the services in a group, each
/// with its stock photo.
class ServiceDiscovery extends StatelessWidget {
  const ServiceDiscovery({super.key, required this.repo, required this.group});

  final CustomerRepo repo;
  final ServiceGroup group;

  @override
  Widget build(BuildContext context) {
    return MPage(
      children: [
        Text(group.title, style: MT.display),
        const SizedBox(height: 6),
        Text(group.intro, style: MT.bodyMuted),
        const SizedBox(height: 20),
        for (final service in group.services)
          Padding(
            padding: const EdgeInsets.only(bottom: MS.gap),
            child: Material(
              color: MC.cardTint,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.card)),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => BookingFlow(repo: repo, service: service)),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(10),
                  child: Row(
                    children: [
                      Photo(servicePhoto(service), width: 112, height: 80),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(service.label, style: MT.cardTitle),
                            const SizedBox(height: 2),
                            Text(service.blurb, style: MT.bodyMuted),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
