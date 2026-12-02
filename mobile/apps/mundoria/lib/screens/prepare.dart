import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/catalog.dart';
import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/widgets.dart';

/// "16 — What matters most to you?" then "16B — Your preferences are saved."
class PrioritiesScreen extends StatefulWidget {
  const PrioritiesScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<PrioritiesScreen> createState() => _PrioritiesScreenState();
}

class _PrioritiesScreenState extends State<PrioritiesScreen> {
  late final Set<String> _areas = widget.detail.priorityAreas.toSet();
  late final _note = TextEditingController(text: widget.detail.priorityNote ?? '');
  bool _busy = false;
  bool _saved = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      await widget.repo.savePriorities(widget.detail.id, _areas.toList(), _note.text.trim());
      setState(() => _saved = true);
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.detail;
    if (_saved) {
      return MPage(
        title: 'Priority areas',
        bottom: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MButton('Done', onPressed: () => Navigator.of(context).pop()),
            MButton.text('Edit priorities', onPressed: () => setState(() => _saved = false)),
          ],
        ),
        children: [
          const MStatusHero(
            art: 'status_check',
            title: 'Your preferences are saved.',
            body: 'Your cleaner can review the areas you’d like them to prioritise.',
          ),
          MCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(d.serviceName, style: MT.cardTitle),
                Text('${dayMonth(d.date)} · ${d.time}', style: MT.caption),
                const SizedBox(height: 8),
                if (d.cleaner != null) const MStatusChip('Cleaner confirmed', icon: Icons.verified_rounded),
                const Divider(height: 24),
                const Text('Priority areas', style: MT.caption),
                Text(_areas.isEmpty ? 'None chosen' : _areas.join(' · '), style: MT.label),
              ],
            ),
          ),
        ],
      );
    }
    return MPage(
      title: 'Priority areas',
      bottom: MButton('Save priorities', busy: _busy, onPressed: _save),
      children: [
        const MHeading('What matters most to you?', subtitle: 'Choose the areas you’d like your cleaner to focus on.'),
        MArtGrid(
          children: [
            for (final area in priorityAreas)
              MArtTile(
                art: area.art,
                label: area.label,
                selected: _areas.contains(area.label),
                onTap: () => setState(() => _areas.contains(area.label) ? _areas.remove(area.label) : _areas.add(area.label)),
              ),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(child: Text('${_areas.length} priority area${_areas.length == 1 ? '' : 's'} selected', style: MT.label)),
            if (_areas.isNotEmpty) MButton.text('Clear all', onPressed: () => setState(_areas.clear)),
          ],
        ),
        const SizedBox(height: 8),
        MNoteField(
          controller: _note,
          label: 'Anything specific?',
          hint: 'E.g. Please pay extra attention to the kitchen worktops.',
          minLines: 3,
          maxLength: 1000,
        ),
        const MInfoBox(text: 'Your cleaner will prioritise these areas within your booked cleaning time.'),
      ],
    );
  }
}

/// "17 — How will we get in?"
class AccessScreen extends StatefulWidget {
  const AccessScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<AccessScreen> createState() => _AccessScreenState();
}

class _AccessScreenState extends State<AccessScreen> {
  static const _methods = <(String, String, String)>[
    ('home', 'Someone will be home', 'access_someone_home'),
    ('keysafe', 'Key safe', 'access_key_safe'),
    ('concierge', 'Concierge or reception', 'access_home'),
    ('other', 'Something else', 'access_other'),
  ];

  late final _note = TextEditingController(text: _stripMethod(widget.detail.accessInstructions ?? ''));
  late String? _method = _methodOf(widget.detail.accessInstructions);
  bool _busy = false;

  static String? _methodOf(String? text) {
    if (text == null) return null;
    for (final (key, label, _) in _methods) {
      if (text.startsWith('$label.')) return key;
    }
    return null;
  }

  static String _stripMethod(String text) {
    for (final (_, label, _) in _methods) {
      if (text.startsWith('$label.')) return text.substring(label.length + 1).trim();
    }
    return text;
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final label = _methods.where((m) => m.$1 == _method).map((m) => m.$2).firstOrNull;
    final text = [if (label != null) '$label.', _note.text.trim()].where((p) => p.isNotEmpty).join(' ');
    setState(() => _busy = true);
    try {
      await widget.repo.saveAccess(widget.detail.id, text);
      if (mounted) {
        showMessage(context, 'Access instructions saved.');
        Navigator.of(context).pop();
      }
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Access instructions',
      bottom: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          MButton('Save instructions', busy: _busy, onPressed: _save),
          MButton.text('I’ll do this later', onPressed: () => Navigator.of(context).pop()),
        ],
      ),
      children: [
        const MHeading('How will we get in?', subtitle: 'Let your cleaner know how to access your home.'),
        MArtGrid(
          children: [
            for (final (key, label, art) in _methods)
              MArtTile(art: art, label: label, selected: _method == key, onTap: () => setState(() => _method = _method == key ? null : key)),
          ],
        ),
        const SizedBox(height: 16),
        MNoteField(
          controller: _note,
          label: 'Access instructions',
          hint: 'E.g. Please ring the doorbell when you arrive.',
          minLines: 3,
          maxLength: 900,
        ),
        const MInfoBox(
          icon: Icons.lock_outline_rounded,
          title: 'Private by design',
          text: 'Access details are intended only for your assigned cleaner.',
        ),
      ],
    );
  }
}
