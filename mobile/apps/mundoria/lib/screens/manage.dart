import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/catalog.dart';
import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../shell.dart';
import '../ui/calendar.dart';
import '../ui/widgets.dart';
import 'messages.dart';

/// Shared "done" page for every change: art, title, body, back to booking.
class ResultPage extends StatelessWidget {
  const ResultPage({super.key, required this.art, required this.title, required this.body, this.popCount = 2, this.child});

  final String art;
  final String title;
  final String body;
  final int popCount;
  final Widget? child;

  @override
  Widget build(BuildContext context) {
    void done() {
      CustomerShell.of(context)?.refreshAll();
      var popped = 0;
      Navigator.of(context).popUntil((route) => popped++ >= popCount || route.isFirst);
    }

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) done();
      },
      child: MPage(
        title: 'Manage booking',
        showBack: false,
        onClose: done,
        bottom: MButton('Back to my booking', onPressed: done),
        children: [
          MStatusHero(art: art, title: title, body: body),
          if (child != null) child!,
        ],
      ),
    );
  }
}

/// The booking a change applies to, shown at the top of each manage page.
class _Context extends StatelessWidget {
  const _Context({required this.detail});

  final BookingDetail detail;

  @override
  Widget build(BuildContext context) {
    final d = detail;
    final when = parseDate(d.date);
    return MCard(
      child: Row(
        children: [
          if (when != null) MDateTile(date: when, color: MC.mauve),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(d.serviceName, style: MT.cardTitle),
                Text('${d.time} · ${hoursLabel(d.hours)}', style: MT.caption.copyWith(color: MC.plum)),
                Text(d.place, style: MT.caption),
              ],
            ),
          ),
          MStatusChip(stageLabel(d.stage), tone: d.stage == Stage.confirmed ? MChipTone.purple : MChipTone.warning),
        ],
      ),
    );
  }
}

/// "26 — Manage booking".
class ManageBookingScreen extends StatefulWidget {
  const ManageBookingScreen({super.key, required this.repo, required this.bookingId});

  final CustomerRepo repo;
  final String bookingId;

  @override
  State<ManageBookingScreen> createState() => _ManageBookingScreenState();
}

class _ManageBookingScreenState extends State<ManageBookingScreen> {
  late Future<BookingDetail> _future = widget.repo.detail(widget.bookingId);

  void _open(Widget screen) {
    Navigator.of(context)
        .push(MaterialPageRoute<void>(builder: (_) => screen))
        .then((_) => setState(() => _future = widget.repo.detail(widget.bookingId)));
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<BookingDetail>(
      future: _future,
      builder: (context, snapshot) {
        final d = snapshot.data;
        if (d == null) {
          return MPage(title: 'Your booking', children: [
            if (snapshot.hasError) MErrorView(message: '${snapshot.error}') else const MLoading(),
          ]);
        }
        final cleaner = d.cleaner;
        return MPage(
          title: 'Your booking',
          children: [
            const MHeading('Manage booking', subtitle: 'Plans change. We’ve made it easy.'),
            _Context(detail: d),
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
                          Text('Your cleaner${d.isRecurring ? ' · ${frequencyLabel(d.pattern)}' : ''}', style: MT.caption),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            const MSectionTitle('Make a change', top: 12),
            if (!d.canReschedule && !d.canCancel)
              const MInfoBox(tone: MInfoTone.warning, text: 'This booking can no longer be changed online. Message us and we’ll see what we can do.'),
            if (d.canReschedule) ...[
              MMenuRow(icon: Icons.event_outlined, label: 'Reschedule', onTap: () => _open(RescheduleScreen(repo: widget.repo, detail: d))),
              MMenuRow(icon: Icons.timelapse_rounded, label: 'Change cleaning duration', onTap: () => _open(DurationScreen(repo: widget.repo, detail: d))),
              MMenuRow(icon: Icons.tune_rounded, label: 'Edit cleaning preferences', onTap: () => _open(PreferencesScreen(repo: widget.repo, detail: d))),
            ],
            if (d.isRecurring)
              MMenuRow(icon: Icons.repeat_rounded, label: 'Manage recurring cleans', onTap: () => _open(RoutineScreen(repo: widget.repo, bookingId: d.id))),
            if (d.canChangeCleaner)
              MMenuRow(icon: Icons.group_outlined, label: 'Change your cleaner', onTap: () => _open(ChangeCleanerScreen(repo: widget.repo, detail: d))),
            if (d.canCancel)
              MMenuRow(icon: Icons.event_busy_outlined, label: 'Cancel booking', danger: true, onTap: () => _open(CancelScreen(repo: widget.repo, detail: d))),
            const SizedBox(height: 16),
            MCard(
              color: MC.porcelain,
              border: false,
              child: Row(
                children: [
                  const Art('booking_support', height: 56),
                  const SizedBox(width: 12),
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Need a hand?', style: MT.cardTitle),
                        Text('We’re here to help with your booking.', style: MT.caption),
                      ],
                    ),
                  ),
                  MButton.text(
                    'Get help',
                    onPressed: () => _open(SupportConversationScreen(repo: widget.repo, starter: 'About my booking ${d.reference}: ')),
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

// ---------------------------------------------------------------------------
// 27 / 27B — Reschedule
// ---------------------------------------------------------------------------

class RescheduleScreen extends StatefulWidget {
  const RescheduleScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<RescheduleScreen> createState() => _RescheduleScreenState();
}

class _RescheduleScreenState extends State<RescheduleScreen> {
  DateTime? _date;
  final List<String> _times = [];
  bool _review = false;
  bool _busy = false;

  Future<void> _send() async {
    setState(() => _busy = true);
    try {
      await widget.repo.reschedule(widget.detail.id, date: isoDate(_date!), time: _times.first, reason: 'Rescheduled in the app');
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => const ResultPage(
          art: 'change_request',
          title: 'Changes requested.',
          body: 'We’ll let you know when your updated booking details are confirmed.',
        ),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.detail;
    if (_review) {
      return MPage(
        title: 'Manage booking',
        bottom: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MButton('Send request', busy: _busy, onPressed: _send),
            MButton.text('Edit date and time', onPressed: () => setState(() => _review = false)),
          ],
        ),
        children: [
          const MHeading('Review your changes.', subtitle: 'Check your new appointment before sending the request.'),
          _Compare(before: '${longDate(d.date)} · ${d.time}', after: '${longDate(isoDate(_date!))} · ${_times.first}'),
          if (d.cleaner != null)
            MInfoBox(text: '${d.cleaner!.first} will be asked to confirm the new time. If they can’t, we’ll find another cleaner.'),
        ],
      );
    }
    return MPage(
      title: 'Manage booking',
      bottom: MButton('Review changes', onPressed: _date == null || _times.isEmpty ? null : () => setState(() => _review = true)),
      children: [
        const MHeading('Find another day.', subtitle: 'Choose a new date and preferred arrival time.'),
        ArrivalPicker(
          date: _date,
          times: _times,
          multi: false,
          hours: d.hours,
          onDate: (date) => setState(() {
            _date = date;
            _times.removeWhere((t) => !slotAllowed(date, t, hours: d.hours));
          }),
          onToggleTime: (time) => setState(() {
            _times
              ..clear()
              ..add(time);
          }),
        ),
      ],
    );
  }
}

class _Compare extends StatelessWidget {
  const _Compare({required this.before, required this.after, this.beforeLabel = 'Current', this.afterLabel = 'New'});

  final String before;
  final String after;
  final String beforeLabel;
  final String afterLabel;

  @override
  Widget build(BuildContext context) {
    return MCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(beforeLabel, style: MT.caption),
          Text(before, style: MT.body.copyWith(color: MC.muted, decoration: TextDecoration.lineThrough)),
          const Divider(height: 24),
          Text(afterLabel, style: MT.caption),
          Text(after, style: MT.cardTitle),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// 28 / 28B — Duration
// ---------------------------------------------------------------------------

class DurationScreen extends StatefulWidget {
  const DurationScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<DurationScreen> createState() => _DurationScreenState();
}

class _DurationScreenState extends State<DurationScreen> {
  // Booked (paid) hours. A first visit with the free hour is stored with it
  // included, so the server says how many of the hours on site are free.
  late double _current = widget.detail.hours;
  late double _hours = widget.detail.hours;
  double _free = 0;
  Map<String, dynamic>? _preview;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    widget.repo.editValues(widget.detail.id).then((body) {
      final values = body['values'];
      if (!mounted || values is! Map) return;
      final booked = values['bookedHours'];
      final free = values['freeHours'];
      if (booked is num) {
        setState(() {
          _current = booked.toDouble();
          _hours = booked.toDouble();
          _free = free is num ? free.toDouble() : 0;
        });
      }
    }).catchError((_) {});
  }

  Future<void> _review() async {
    setState(() => _busy = true);
    try {
      final preview = await widget.repo.editPreview(widget.detail.id, {'bookedHours': _hours});
      setState(() => _preview = preview);
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      await widget.repo.edit(widget.detail.id, {'bookedHours': _hours});
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => ResultPage(
          art: 'status_check',
          title: 'Duration updated.',
          body: _preview?['cleanerMustReconfirm'] == true
              ? 'We’ve asked your cleaner to confirm the new length.'
              : 'Your clean is now ${hoursLabel(_hours)}.',
        ),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.detail;
    final preview = _preview;
    if (preview != null) {
      return MPage(
        title: 'Manage booking',
        bottom: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MButton('Confirm change', busy: _busy, onPressed: _save),
            MButton.text('Edit duration', onPressed: () => setState(() => _preview = null)),
          ],
        ),
        children: [
          const MHeading('A little more time.', subtitle: 'Review your updated cleaning duration.'),
          _Compare(before: hoursLabel(_current), after: hoursLabel(_hours), beforeLabel: 'Current duration', afterLabel: 'New duration'),
          MCard(
            child: Column(
              children: [
                const MKeyValue('Applies to', 'This clean only'),
                MKeyValue('Current total', money(asInt(preview['oldTotalPence']))),
                MKeyValue('Revised booking total', money(asInt(preview['newTotalPence'])), strong: true),
              ],
            ),
          ),
          if (preview['holdNeedsReplacing'] == true)
            const MInfoBox(text: 'We’ll update the amount held on your card to match.'),
        ],
      );
    }
    return MPage(
      title: 'Manage booking',
      bottom: MButton('Review changes', busy: _busy, onPressed: _hours == _current ? null : _review),
      children: [
        const MHeading('Need a little more time?', subtitle: 'Choose how long you’d like your next clean to last.'),
        MCard(
          color: MC.porcelain,
          border: false,
          child: Row(
            children: [
              const Art('duration', height: 56),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('CURRENT DURATION', style: MT.kicker),
                    Text(hoursLabel(_current), style: MT.sectionTitle),
                    Text(d.serviceName, style: MT.caption),
                  ],
                ),
              ),
            ],
          ),
        ),
        const MSectionTitle('New cleaning duration', top: 12),
        MDurationGrid(
          // The website's change-duration choices: 2h to 11h in half hours.
          options: [for (var h = 2.0; h <= 11; h += 0.5) h],
          selected: _hours,
          onChanged: (h) => setState(() => _hours = h),
        ),
        if (_free > 0)
          MInfoBox(
            text: 'Your first visit includes ${hoursLabel(_free)} free on top of the hours you book, '
                'so your cleaner stays ${hoursLabel(_hours + _free)}.',
          ),
        const SizedBox(height: 16),
        const MSectionTitle('Apply changes to', top: 4),
        const MOptionCard(title: 'This clean only', selected: true, onTap: _noop),
        if (d.isRecurring)
          const MInfoBox(text: 'To change the length of every clean in your routine, change it on each visit or message us and we’ll update your routine.'),
      ],
    );
  }
}

void _noop() {}

// ---------------------------------------------------------------------------
// 29 / 29B — Preferences
// ---------------------------------------------------------------------------

class PreferencesScreen extends StatefulWidget {
  const PreferencesScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<PreferencesScreen> createState() => _PreferencesScreenState();
}

class _PreferencesScreenState extends State<PreferencesScreen> {
  Map<String, dynamic>? _values;
  final Set<String> _addOns = {};
  late final _note = TextEditingController();
  Map<String, dynamic>? _preview;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final body = await widget.repo.editValues(widget.detail.id);
      final values = asMap(body['values']);
      setState(() {
        _values = body;
        _addOns.addAll(asStrings(values['addOns']));
        _note.text = '${values['specialInstructions'] ?? ''}';
      });
    } on MundoriaApiException catch (error) {
      setState(() => _error = error.message);
    }
  }

  Map<String, dynamic> get _changes => {'addOns': _addOns.toList(), 'specialInstructions': _note.text.trim()};

  Future<void> _review() async {
    setState(() => _busy = true);
    try {
      final preview = await widget.repo.editPreview(widget.detail.id, _changes);
      setState(() => _preview = preview);
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      await widget.repo.edit(widget.detail.id, _changes);
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => const ResultPage(art: 'status_check', title: 'Preferences updated.', body: 'Your cleaner will see your updated preferences.'),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final values = _values;
    if (values == null) {
      return MPage(title: 'Manage booking', children: [if (_error != null) MErrorView(message: _error!) else const MLoading()]);
    }
    final options = asMaps(values['addOnOptions']);
    final extraOptions = options.where((o) => !supplies.any((s) => s.id == o['id'])).toList();
    final supplyOptions = options.where((o) => supplies.any((s) => s.id == o['id'])).toList();
    final preview = _preview;
    if (preview != null) {
      final changes = asMaps(preview['changes']);
      return MPage(
        title: 'Manage booking',
        bottom: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MButton('Confirm changes', busy: _busy, onPressed: changes.isEmpty ? null : _save),
            MButton.text('Edit preferences', onPressed: () => setState(() => _preview = null)),
          ],
        ),
        children: [
          const MHeading('The little details.', subtitle: 'Review your updated cleaning preferences.'),
          const MSectionTitle('Your updated clean', top: 0),
          MCard(
            child: Column(
              children: [
                if (changes.isEmpty) const Text('Nothing has changed yet.', style: MT.bodyMuted),
                for (final change in changes) MKeyValue('${change['field']}', '${change['to'] ?? change['after'] ?? ''}'),
                if (asInt(preview['newTotalPence']) != asInt(preview['oldTotalPence']))
                  MKeyValue('Revised booking total', money(asInt(preview['newTotalPence'])), strong: true),
              ],
            ),
          ),
        ],
      );
    }
    return MPage(
      title: 'Manage booking',
      bottom: MButton('Review changes', busy: _busy, onPressed: _review),
      children: [
        const MHeading('Your clean, your way.', subtitle: 'Update the little details that make your clean work for you.'),
        MSectionTitle('Extras', top: 0, trailing: Text('${_addOns.where((id) => extraOptions.any((o) => o['id'] == id)).length} selected', style: MT.caption)),
        for (final option in extraOptions)
          MOptionCard(
            multi: true,
            title: '${option['label']}',
            selected: _addOns.contains(option['id']),
            onTap: () => setState(() => _addOns.contains(option['id']) ? _addOns.remove(option['id']) : _addOns.add('${option['id']}')),
          ),
        if (supplyOptions.isNotEmpty) ...[
          const MSectionTitle('Products & equipment'),
          for (final option in supplyOptions)
            MOptionCard(
              multi: true,
              title: '${option['label']}',
              selected: _addOns.contains(option['id']),
              onTap: () => setState(() => _addOns.contains(option['id']) ? _addOns.remove(option['id']) : _addOns.add('${option['id']}')),
            ),
        ],
        const MSectionTitle('Note for your cleaner'),
        MNoteField(controller: _note, hint: 'Anything your cleaner should know', minLines: 3),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 30 — Your cleaning routine (and 30B–30I)
// ---------------------------------------------------------------------------

class RoutineScreen extends StatefulWidget {
  const RoutineScreen({super.key, required this.repo, required this.bookingId});

  final CustomerRepo repo;
  final String bookingId;

  @override
  State<RoutineScreen> createState() => _RoutineScreenState();
}

class _RoutineScreenState extends State<RoutineScreen> {
  late Future<BookingDetail> _future = widget.repo.detail(widget.bookingId);

  void _reload() => setState(() => _future = widget.repo.detail(widget.bookingId));

  Future<void> _open(Widget screen) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));
    _reload();
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<BookingDetail>(
      future: _future,
      builder: (context, snapshot) {
        final d = snapshot.data;
        if (d == null) {
          return MPage(title: 'Manage booking', children: [if (snapshot.hasError) MErrorView(message: '${snapshot.error}') else const MLoading()]);
        }
        final routine = d.routine ?? const {};
        final upcoming = asMaps(routine['upcoming']);
        final paused = asStr(routine['pauseEndsOn']) != null;
        final cleaner = d.cleaner;
        return MPage(
          title: 'Manage booking',
          children: [
            const MHeading('Your cleaning routine.', subtitle: 'A clean home, on your terms.'),
            MCard(
              radius: MS.featureCard,
              color: paused ? MC.champagne : MC.porcelain,
              border: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(paused ? 'ROUTINE PAUSED' : 'YOUR ROUTINE', style: MT.kicker),
                  Text(frequencyLabel(asStr(routine['pattern']) ?? d.pattern), style: MT.screenTitle),
                  Text('${d.serviceName} · ${hoursLabel(d.hours)}', style: MT.caption.copyWith(color: MC.plum)),
                  if (paused)
                    Text('Requested restart: ${dayMonth(_dayAfter(asStr(routine['pauseEndsOn'])!))}', style: MT.caption)
                  else if (upcoming.isNotEmpty)
                    Text(_cadence(asStr(routine['pattern']), weekdayName(parseDate('${upcoming.first['date']}')!)), style: MT.caption),
                ],
              ),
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
                        children: [Text(cleaner.name, style: MT.cardTitle), const Text('Your regular cleaner', style: MT.caption)],
                      ),
                    ),
                  ],
                ),
              ),
            const MSectionTitle('Upcoming cleans', top: 12),
            if (upcoming.isEmpty) const Text('No upcoming cleans in this routine.', style: MT.bodyMuted),
            for (final visit in upcoming)
              MCard(
                padding: const EdgeInsets.all(12),
                child: Row(
                  children: [
                    MDateTile(date: parseDate('${visit['date']}')!),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(d.serviceName, style: MT.label),
                          Text(timeRange('${visit['time']}', d.hours), style: MT.caption),
                          const SizedBox(height: 4),
                          MStatusChip(stageLabel(stageOf('${visit['status']}')), tone: MChipTone.neutral),
                        ],
                      ),
                    ),
                    MButton.text('Skip', onPressed: () => _open(SkipScreen(repo: widget.repo, detail: d, visitId: '${visit['id']}', date: '${visit['date']}', time: '${visit['time']}'))),
                  ],
                ),
              ),
            const MSectionTitle('Manage your routine'),
            MMenuRow(icon: Icons.event_repeat_rounded, label: 'Change frequency', onTap: () => _open(FrequencyScreen(repo: widget.repo, detail: d))),
            if (paused)
              MMenuRow(icon: Icons.play_circle_outline_rounded, label: 'Restart my routine', onTap: () => _open(RestartScreen(repo: widget.repo, detail: d)))
            else
              MMenuRow(icon: Icons.pause_circle_outline_rounded, label: 'Pause recurring cleans', onTap: () => _open(PauseScreen(repo: widget.repo, detail: d))),
            MMenuRow(icon: Icons.stop_circle_outlined, label: 'End recurring cleans', danger: true, onTap: () => _open(EndRoutineScreen(repo: widget.repo, detail: d))),
            const SizedBox(height: 12),
            MDetailRow(
              icon: Icons.help_outline_rounded,
              title: 'Need help with your routine?',
              onTap: () => _open(SupportConversationScreen(repo: widget.repo, starter: 'About my cleaning routine (${d.reference}): ')),
            ),
          ],
        );
      },
    );
  }

  static String _cadence(String? pattern, String weekday) => switch (pattern) {
        'weekly' => 'Every $weekday',
        'fortnightly' => 'Every other $weekday',
        'monthly' => 'Once a month',
        _ => 'On your chosen dates',
      };

  static String _dayAfter(String iso) => isoDate(parseDate(iso)!.add(const Duration(days: 1)));
}

/// 30D — Skip your next clean?
class SkipScreen extends StatefulWidget {
  const SkipScreen({super.key, required this.repo, required this.detail, required this.visitId, required this.date, required this.time});

  final CustomerRepo repo;
  final BookingDetail detail;
  final String visitId;
  final String date;
  final String time;

  @override
  State<SkipScreen> createState() => _SkipScreenState();
}

class _SkipScreenState extends State<SkipScreen> {
  bool _busy = false;

  Future<void> _skip() async {
    setState(() => _busy = true);
    try {
      await widget.repo.skip(widget.visitId);
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => ResultPage(
          art: 'status_check',
          title: 'Clean skipped.',
          body: 'Your clean on ${longDate(widget.date)} is skipped. Your routine continues after that.',
          popCount: 1,
        ),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Manage booking',
      bottom: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          MButton('Skip this clean', busy: _busy, onPressed: _skip),
          MButton.text('Keep my current routine', onPressed: () => Navigator.of(context).pop()),
        ],
      ),
      children: [
        const MHeading('Skip your next clean?', subtitle: 'Your regular routine will continue after this appointment.'),
        MCard(
          child: Row(
            children: [
              MDateTile(date: parseDate(widget.date)!, color: MC.mauve),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(widget.detail.serviceName, style: MT.cardTitle),
                    Text(timeRange(widget.time, widget.detail.hours), style: MT.caption),
                  ],
                ),
              ),
            ],
          ),
        ),
        const MInfoBox(text: 'Nothing is charged for a skipped clean. Any amount held for it is released.'),
      ],
    );
  }
}

/// 30B / 30E — Find your rhythm, then review.
class FrequencyScreen extends StatefulWidget {
  const FrequencyScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<FrequencyScreen> createState() => _FrequencyScreenState();
}

class _FrequencyScreenState extends State<FrequencyScreen> {
  late String _pattern = widget.detail.pattern ?? 'weekly';
  bool _review = false;
  bool _busy = false;

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      await widget.repo.changeFrequency(widget.detail.id, _pattern);
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => ResultPage(
          art: 'status_check',
          title: 'Routine updated.',
          body: 'From your next unconfirmed clean we’ll come ${frequencyLabel(_pattern).toLowerCase()}.',
          popCount: 1,
        ),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final current = widget.detail.pattern;
    if (_review) {
      return MPage(
        title: 'Manage booking',
        bottom: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MButton('Confirm new routine', busy: _busy, onPressed: _save),
            MButton.text('Keep my current routine', onPressed: () => Navigator.of(context).pop()),
          ],
        ),
        children: [
          const MHeading('Review your changes.', subtitle: 'Check your requested cleaning routine.'),
          _Compare(before: frequencyLabel(current), after: frequencyLabel(_pattern), beforeLabel: 'Current routine', afterLabel: 'New routine'),
          const MInfoBox(text: 'Cleans a cleaner has already accepted stay as they are. Later cleans follow your new routine.'),
        ],
      );
    }
    return MPage(
      title: 'Manage booking',
      bottom: MButton('Review changes', onPressed: _pattern == current ? null : () => setState(() => _review = true)),
      children: [
        const MHeading('Find your rhythm.', subtitle: 'Choose how often you’d like us to come.'),
        for (final option in frequencies)
          MOptionCard(
            title: option.label,
            subtitle: option.value == current ? 'Your current routine' : option.subtitle,
            selected: _pattern == option.value,
            onTap: () => setState(() => _pattern = option.value),
          ),
      ],
    );
  }
}

/// 30C / 30F / 30G — Pause until a date.
class PauseScreen extends StatefulWidget {
  const PauseScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<PauseScreen> createState() => _PauseScreenState();
}

class _PauseScreenState extends State<PauseScreen> {
  DateTime? _returnOn;
  bool _review = false;
  bool _busy = false;

  Future<void> _pause() async {
    setState(() => _busy = true);
    try {
      final today = DateTime.now();
      await widget.repo.pause(
        widget.detail.id,
        startsOn: isoDate(today),
        endsOn: isoDate(_returnOn!.subtract(const Duration(days: 1))),
      );
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => ResultPage(
          art: 'status_check',
          title: 'Your routine is paused.',
          body: 'Your cleaning preferences are kept for when you return.',
          popCount: 1,
          child: MCard(
            color: MC.champagne,
            border: false,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('ROUTINE PAUSED', style: MT.kicker),
                Text(frequencyLabel(widget.detail.pattern), style: MT.sectionTitle),
                Text('Requested restart: ${dayMonth(isoDate(_returnOn!))}', style: MT.caption),
              ],
            ),
          ),
        ),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_review) {
      return MPage(
        title: 'Manage booking',
        bottom: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MButton('Pause my routine', busy: _busy, onPressed: _pause),
            MButton.text('Keep my current routine', onPressed: () => Navigator.of(context).pop()),
          ],
        ),
        children: [
          const MHeading('Review your pause.', subtitle: 'Check when your cleaning routine will restart.'),
          MCard(
            child: Column(
              children: [
                const MKeyValue('Pause from', 'Today'),
                MKeyValue('Restart on', fullDate(isoDate(_returnOn!)), strong: true),
              ],
            ),
          ),
          const MInfoBox(text: 'Cleans in the pause are cancelled free of charge, and any amount held for them is released.'),
        ],
      );
    }
    final earliest = DateTime.now().add(const Duration(days: 7));
    return MPage(
      title: 'Manage booking',
      bottom: MButton('Review pause', onPressed: _returnOn == null ? null : () => setState(() => _review = true)),
      children: [
        const MHeading('Taking a little break?', subtitle: 'Pause your cleaning routine and choose when you’d like to restart.'),
        const Text('When should we return?', style: MT.sectionTitle),
        const SizedBox(height: 12),
        MonthCalendar(
          selected: _returnOn,
          onSelect: (date) => setState(() => _returnOn = date),
          isEnabled: (date) => !date.isBefore(DateTime(earliest.year, earliest.month, earliest.day)),
        ),
        if (_returnOn != null) MInfoBox(icon: Icons.event_available_outlined, text: 'We’ll be back from ${fullDate(isoDate(_returnOn!))}.'),
      ],
    );
  }
}

/// 30H — Ready to get back to it?
class RestartScreen extends StatefulWidget {
  const RestartScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<RestartScreen> createState() => _RestartScreenState();
}

class _RestartScreenState extends State<RestartScreen> {
  bool _busy = false;

  Future<void> _restart() async {
    setState(() => _busy = true);
    try {
      await widget.repo.endPause(widget.detail.id);
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => const ResultPage(art: 'status_check', title: 'Welcome back.', body: 'Your routine restarts from the next available date.', popCount: 1),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Manage booking',
      bottom: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          MButton('Restart my routine', busy: _busy, onPressed: _restart),
          MButton.text('Keep my routine paused', onPressed: () => Navigator.of(context).pop()),
        ],
      ),
      children: [
        const MHeading('Ready to get back to it?', subtitle: 'Check the details of your requested restart.'),
        MCard(
          child: Column(
            children: [
              MKeyValue('Routine', frequencyLabel(widget.detail.pattern)),
              MKeyValue('Clean', '${widget.detail.serviceName} · ${hoursLabel(widget.detail.hours)}'),
              const MKeyValue('Restarts', 'From the next available date', strong: true),
            ],
          ),
        ),
      ],
    );
  }
}

/// 30I — End your cleaning routine?
class EndRoutineScreen extends StatefulWidget {
  const EndRoutineScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<EndRoutineScreen> createState() => _EndRoutineScreenState();
}

class _EndRoutineScreenState extends State<EndRoutineScreen> {
  Map<String, dynamic>? _preview;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    widget.repo.cancelPreview(widget.detail.id, 'series').then((value) {
      if (mounted) setState(() => _preview = value);
    }).catchError((Object error) {
      if (mounted) showMessage(context, error is MundoriaApiException ? error.message : '$error');
    });
  }

  Future<void> _end() async {
    setState(() => _busy = true);
    try {
      await widget.repo.cancel(widget.detail.id, reason: 'Ended recurring cleans in the app', scope: 'series');
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => const ResultPage(art: 'cancellation', title: 'Routine ended.', body: 'Your recurring cleans have been cancelled.', popCount: 3),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final visits = asMaps(_preview?['visits']);
    return MPage(
      title: 'Manage booking',
      bottom: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          MButton('End my routine', kind: MButtonKind.danger, busy: _busy, onPressed: _preview == null ? null : _end),
          MButton.text('Keep my routine', onPressed: () => Navigator.of(context).pop()),
        ],
      ),
      children: [
        const MHeading('End your cleaning routine?', subtitle: 'Review your upcoming appointments before ending your recurring cleans.'),
        if (_preview == null) const MLoading(),
        for (final visit in visits)
          MDetailRow(icon: Icons.event_busy_outlined, title: longDate('${visit['date']}'), subtitle: '${visit['time']}'),
        if (_preview != null)
          MCard(child: MKeyValue('Applicable charges', money(asInt(_preview!['cancellationFeePence'])), strong: true)),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 31 / 31B / 31C — Change your cleaner
// ---------------------------------------------------------------------------

class ChangeCleanerScreen extends StatefulWidget {
  const ChangeCleanerScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<ChangeCleanerScreen> createState() => _ChangeCleanerScreenState();
}

class _ChangeCleanerScreenState extends State<ChangeCleanerScreen> {
  String _scope = 'visit';
  final Set<String> _reasons = {};
  final _note = TextEditingController();
  bool _review = false;
  bool _busy = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() => _busy = true);
    try {
      final result = await widget.repo.changeCleaner(widget.detail.id, reasons: _reasons.toList(), note: _note.text.trim(), scope: _scope);
      if (!mounted) return;
      final requested = result['requested'] == true;
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => ResultPage(
          art: 'find_cleaner',
          title: requested ? 'Request sent to our team.' : 'We’re finding your new cleaner.',
          body: requested
              ? 'Your cleaner has already accepted, so our team will arrange the change and let you know.'
              : 'We’ll be in touch as soon as we have someone suitable for your booking.',
        ),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cleaner = widget.detail.cleaner;
    if (_review) {
      return MPage(
        title: 'Manage booking',
        bottom: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MButton('Send request', busy: _busy, onPressed: _send),
            MButton.text('Edit request', onPressed: () => setState(() => _review = false)),
          ],
        ),
        children: [
          const MHeading('Ready for a change?', subtitle: 'Review your request for a different cleaner.'),
          MCard(
            child: Column(
              children: [
                MKeyValue('Appointments', _scope == 'series' ? 'This and future cleans' : 'This clean only'),
                MKeyValue('Reasons', _reasons.isEmpty ? 'Not given' : _reasons.join(', ')),
                if (_note.text.trim().isNotEmpty) MKeyValue('Note', _note.text.trim()),
              ],
            ),
          ),
          const MInfoBox(title: 'We’ll take care of the switch.', text: 'Your cleaning preferences will be kept when we look for your new cleaner.'),
        ],
      );
    }
    return MPage(
      title: 'Manage booking',
      bottom: MButton('Review request', onPressed: () => setState(() => _review = true)),
      children: [
        const MHeading('A better fit for you.', subtitle: 'Let us find another cleaner who suits your needs.'),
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
                      const Text('YOUR CURRENT CLEANER', style: MT.kicker),
                      Text(cleaner.name, style: MT.cardTitle),
                      MRating(rating: cleaner.rating, suffix: 'customer rating'),
                    ],
                  ),
                ),
              ],
            ),
          ),
        const MSectionTitle('Which appointments?', top: 8),
        MOptionCard(title: 'This clean only', selected: _scope == 'visit', onTap: () => setState(() => _scope = 'visit')),
        if (widget.detail.isRecurring)
          MOptionCard(title: 'This and future cleans', selected: _scope == 'series', onTap: () => setState(() => _scope = 'series')),
        const MSectionTitle('What could work better?', trailing: Text('Optional', style: MT.caption)),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final reason in changeCleanerReasons)
              MPill(label: reason, selected: _reasons.contains(reason), onTap: () => setState(() => _reasons.contains(reason) ? _reasons.remove(reason) : _reasons.add(reason))),
          ],
        ),
        const SizedBox(height: 16),
        MNoteField(controller: _note, label: 'Anything else?', hint: 'Tell us what you’d prefer from your next cleaner...', minLines: 3),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 32 / 32B / 32C — Cancel
// ---------------------------------------------------------------------------

class CancelScreen extends StatefulWidget {
  const CancelScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<CancelScreen> createState() => _CancelScreenState();
}

class _CancelScreenState extends State<CancelScreen> {
  // A regular clean asks which one: skip this clean or end the plan. No
  // default, so nobody cancels one visit at a time by accident.
  late String? _scope = widget.detail.isRecurring ? null : 'visit';
  String? _reason;
  final _other = TextEditingController();
  Map<String, dynamic>? _preview;
  bool _busy = false;

  @override
  void dispose() {
    _other.dispose();
    super.dispose();
  }

  String get _reasonText {
    if (_reason == 'Other' && _other.text.trim().length >= 3) return _other.text.trim();
    return _reason ?? 'Cancelled in the app';
  }

  Future<void> _review() async {
    setState(() => _busy = true);
    try {
      final preview = await widget.repo.cancelPreview(widget.detail.id, _scope ?? 'visit');
      setState(() => _preview = preview);
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _cancel() async {
    setState(() => _busy = true);
    try {
      final result = await widget.repo.cancel(widget.detail.id, reason: _reasonText, scope: _scope ?? 'visit');
      if (!mounted) return;
      final fee = asInt(result['cancellationFeePence']);
      final refund = asInt(result['refundPence']);
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
        builder: (_) => ResultPage(
          art: 'cancellation',
          title: _scope == 'series'
              ? 'Regular clean ended.'
              : widget.detail.isRecurring
                  ? 'Clean skipped.'
                  : 'Booking cancelled.',
          body: _scope == 'series'
              ? 'Every upcoming clean is cancelled and no new ones will be booked.'
              : widget.detail.isRecurring
                  ? 'This clean is cancelled. Your regular clean carries on with the next visit.'
                  : 'Your appointment has been cancelled.',
          popCount: 3,
          child: MCard(
            child: Column(
              children: [
                MKeyValue('Cancellation charge', money(fee)),
                MKeyValue('Refund, if applicable', refund > 0 ? money(refund) : 'Not applicable', strong: true),
              ],
            ),
          ),
        ),
      ));
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final preview = _preview;
    if (preview != null) {
      final fee = asInt(preview['cancellationFeePence']);
      final refund = asInt(preview['refundPence']);
      final visits = asMaps(preview['visits']);
      return MPage(
        title: 'Manage booking',
        bottom: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            MButton(
              _scope == 'series' ? 'End my regular clean' : widget.detail.isRecurring ? 'Skip this clean' : 'Cancel booking',
              kind: MButtonKind.danger,
              busy: _busy,
              onPressed: preview['allowed'] == false ? null : _cancel,
            ),
            MButton.text('Keep my booking', onPressed: () => Navigator.of(context).pop()),
          ],
        ),
        children: [
          const MHeading('Review your cancellation.', subtitle: 'Here’s what will happen when you confirm.'),
          const MSectionTitle('Cancellation summary', top: 0),
          _Context(detail: widget.detail),
          if (visits.length > 1) Text('${visits.length} upcoming cleans will be cancelled.', style: MT.label),
          MCard(
            child: Column(
              children: [
                MKeyValue('Original booking total', money(asInt(preview['originalTotalPence']))),
                MKeyValue('Cancellation charge', money(fee)),
                MKeyValue('Refund, if applicable', refund > 0 ? money(refund) : 'Not applicable', strong: true),
              ],
            ),
          ),
          if (fee > 0)
            MInfoBox(
              tone: MInfoTone.warning,
              text: 'You’re inside the free cancellation window (${asInt(preview['freeCancelHours'])} hours before your clean), so a charge applies.',
            )
          else
            const MInfoBox(tone: MInfoTone.success, icon: Icons.check_circle_outline_rounded, text: 'No charge: you’re cancelling in good time.'),
          if (preview['allowed'] == false)
            const MInfoBox(tone: MInfoTone.error, text: 'This booking can no longer be cancelled online. Message us through Help.'),
        ],
      );
    }
    return MPage(
      title: 'Manage booking',
      bottom: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          MButton('Review cancellation', busy: _busy, onPressed: _scope == null ? null : _review),
          MButton.text('Keep my booking', onPressed: () => Navigator.of(context).pop()),
        ],
      ),
      children: [
        const MHeading('Need to cancel?', subtitle: 'We understand. Sometimes plans change.'),
        _Context(detail: widget.detail),
        if (widget.detail.isRecurring) ...[
          const MSectionTitle('What would you like to do?', top: 8),
          MOptionCard(
            title: 'Skip this clean only',
            subtitle: '${longDate(widget.detail.date)}. Your regular clean carries on with the next visit.',
            selected: _scope == 'visit',
            onTap: () => setState(() => _scope = 'visit'),
          ),
          MOptionCard(
            title: 'End my regular clean',
            subtitle: 'Cancel this and every upcoming clean. No new cleans are booked.',
            selected: _scope == 'series',
            onTap: () => setState(() => _scope = 'series'),
          ),
        ],
        const MSectionTitle('Is there a reason?', trailing: Text('Optional', style: MT.caption)),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final reason in cancelReasons)
              MPill(label: reason, selected: _reason == reason, onTap: () => setState(() => _reason = _reason == reason ? null : reason)),
          ],
        ),
        const SizedBox(height: 12),
        if (_reason == 'Other') MNoteField(controller: _other, hint: 'Tell us a little more', minLines: 2, optional: false),
        const SizedBox(height: 8),
        if (widget.detail.canReschedule)
          MCard(
            color: MC.porcelain,
            border: false,
            child: Row(
              children: [
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Just need another day?', style: MT.cardTitle),
                      Text('You can move your appointment instead.', style: MT.caption),
                    ],
                  ),
                ),
                MButton.text(
                  'Reschedule',
                  onPressed: () => Navigator.of(context).pushReplacement(
                    MaterialPageRoute<void>(builder: (_) => RescheduleScreen(repo: widget.repo, detail: widget.detail)),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 33 / 33B / 33C / 33D — Refund and payment status
// ---------------------------------------------------------------------------

class RefundStatusScreen extends StatelessWidget {
  const RefundStatusScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  Widget build(BuildContext context) {
    final d = detail;
    final status = d.paymentStatus;
    // refunded: money went back; released: kept (charge) or hold released; unpaid: nothing taken.
    final (title, headline, amount, steps) = switch (status) {
      'refunded' => (
          'Refund on its way.',
          'Refund amount',
          d.totalPence,
          const [
            MStep('Booking cancelled', done: true),
            MStep('Refund issued', done: true),
            MStep('With your bank', current: true, subtitle: 'Usually 5–10 working days'),
          ],
        ),
      'released' => (
          'Cancellation charge applied.',
          'Cancellation charge',
          d.totalPence,
          const [MStep('Booking cancelled', done: true), MStep('Charge taken', done: true)],
        ),
      _ => (
          'Payment hold released.',
          'Amount collected',
          0,
          const [MStep('Booking cancelled', done: true), MStep('No payment taken', done: true)],
        ),
    };
    return MPage(
      title: 'Payment details',
      children: [
        MStatusHero(art: 'refund_status', title: title),
        MCard(
          radius: MS.featureCard,
          color: MC.porcelain,
          border: false,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(headline, style: MT.caption),
              Text(money(amount), style: MT.display),
            ],
          ),
        ),
        MCard(
          child: Column(
            children: [
              const MKeyValue('Original payment method', 'Your saved card'),
              MKeyValue('Cancelled on', fullDate(d.cancelledAt?.substring(0, 10))),
              MKeyValue('Booking reference', d.reference),
            ],
          ),
        ),
        const MSectionTitle('Refund progress', top: 8),
        MSteps(steps: steps),
        const MSectionTitle('Cancellation breakdown', top: 8),
        MCard(
          child: Column(
            children: [
              MKeyValue('Original booking total', money(d.totalPence)),
              MKeyValue('Amount collected', status == 'released' ? money(d.totalPence) : money(0)),
              MKeyValue('Cancellation charge', status == 'released' ? money(d.totalPence) : money(0)),
              MKeyValue('Refund amount', status == 'refunded' ? money(d.totalPence) : 'Not applicable', strong: true),
            ],
          ),
        ),
        MDetailRow(
          icon: Icons.help_outline_rounded,
          title: 'Need help with your payment?',
          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(
            builder: (_) => SupportConversationScreen(repo: repo, starter: 'About the payment for ${d.reference}: '),
          )),
        ),
      ],
    );
  }
}
