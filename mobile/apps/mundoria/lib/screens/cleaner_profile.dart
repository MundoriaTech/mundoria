import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/widgets.dart';

/// "38 — Your cleaner".
class CleanerProfileScreen extends StatefulWidget {
  const CleanerProfileScreen({super.key, required this.repo, required this.cleanerId});

  final CustomerRepo repo;
  final String cleanerId;

  @override
  State<CleanerProfileScreen> createState() => _CleanerProfileScreenState();
}

class _CleanerProfileScreenState extends State<CleanerProfileScreen> {
  Map<String, dynamic>? _data;
  Object? _error;
  int _filter = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final data = await widget.repo.cleanerProfile(widget.cleanerId);
      if (mounted) setState(() => _data = data);
    } catch (error) {
      if (mounted) setState(() => _error = error);
    }
  }

  Future<void> _toggleFavourite(bool on) async {
    try {
      await widget.repo.setFavourite(widget.cleanerId, on);
      await _load();
      if (mounted) showMessage(context, on ? 'Added to your favourite cleaners.' : 'Removed from favourites.');
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    if (data == null) {
      return MPage(title: 'Your cleaner', children: [if (_error != null) MErrorView(message: '$_error', onRetry: _load) else const MLoading()]);
    }
    final c = asMap(data['cleaner']);
    final reviews = asMaps(data['reviews']);
    final shown = switch (_filter) {
      1 => reviews.where((r) => asInt(r['stars']) == 5).toList(),
      2 => reviews.where((r) => asInt(r['stars']) == 4).toList(),
      _ => reviews,
    };
    final name = '${c['name']}';
    final first = name.split(' ').first;
    final favourite = c['favourite'] == true;
    final years = c['yearsExperience'];
    return MPage(
      title: 'Your cleaner',
      actions: [
        IconButton(
          icon: Icon(favourite ? Icons.favorite_rounded : Icons.favorite_border_rounded, color: MC.purple),
          onPressed: () => _toggleFavourite(!favourite),
        ),
      ],
      children: [
        Center(child: MAvatar(name: name, url: asStr(c['avatarUrl']), size: 96)),
        const SizedBox(height: 12),
        Center(child: Text(name, style: MT.screenTitle)),
        if (c['verified'] == true)
          const Center(child: MStatusChip('Verified cleaning professional', icon: Icons.verified_rounded)),
        const SizedBox(height: 16),
        MCard(
          child: Row(
            children: [
              Expanded(child: _Stat(value: asDoubleOrNull(c['rating']) == null || asDouble(c['rating']) == 0 ? 'New' : asDouble(c['rating']).toStringAsFixed(1), label: 'Customer rating')),
              Expanded(child: _Stat(value: '${asInt(c['completedCleans'])}', label: 'Completed cleans')),
              Expanded(child: _Stat(value: years == null ? '—' : '$years yrs', label: 'Experience')),
            ],
          ),
        ),
        if (asStr(c['about']) != null) ...[
          MSectionTitle('About $first', top: 12),
          Text('${c['about']}', style: MT.body),
        ],
        if (asStrings(c['services']).isNotEmpty) ...[
          const MSectionTitle('Cleaning expertise'),
          Wrap(spacing: 8, runSpacing: 8, children: [for (final s in asStrings(c['services'])) MStatusChip(s, tone: MChipTone.neutral)]),
        ],
        const SizedBox(height: 16),
        MInfoBox(
          icon: Icons.verified_user_outlined,
          title: 'Professionally verified',
          text: c['verified'] == true
              ? 'Screened through Mundoria’s professional onboarding process, including ID and DBS checks.'
              : 'Screened through Mundoria’s professional onboarding process.',
        ),
        const MSectionTitle('Customer reviews'),
        Wrap(
          spacing: 8,
          children: [
            MPill(label: 'All', selected: _filter == 0, onTap: () => setState(() => _filter = 0)),
            MPill(label: '5 stars', selected: _filter == 1, onTap: () => setState(() => _filter = 1)),
            MPill(label: '4 stars', selected: _filter == 2, onTap: () => setState(() => _filter = 2)),
          ],
        ),
        const SizedBox(height: 12),
        if (shown.isEmpty) const Text('No written reviews yet.', style: MT.bodyMuted),
        for (final review in shown)
          MCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    for (var i = 0; i < 5; i++)
                      Icon(i < asInt(review['stars']) ? Icons.star_rounded : Icons.star_outline_rounded, size: 16, color: MC.gold),
                    const Spacer(),
                    Text('${review['name']} · ${relativeDay(DateTime.tryParse('${review['createdAt']}') ?? DateTime.now())}', style: MT.caption),
                  ],
                ),
                if (asStr(review['comment']) != null) ...[
                  const SizedBox(height: 6),
                  Text('${review['comment']}', style: MT.body),
                ],
                if (asStrings(review['highlights']).isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Wrap(spacing: 6, runSpacing: 6, children: [for (final h in asStrings(review['highlights'])) MStatusChip(h)]),
                ],
              ],
            ),
          ),
      ],
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.value, required this.label});

  final String value;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text(value, style: MT.sectionTitle),
        Text(label, textAlign: TextAlign.center, style: MT.caption),
      ],
    );
  }
}
