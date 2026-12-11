import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

void openCleanerInbox(BuildContext context, MundoriaSession session) {
  Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => CleanerInboxPage(session: session),
    ),
  );
}

void openOnboarding(BuildContext context) {
  Navigator.of(context).push(
    MaterialPageRoute<void>(builder: (_) => const OnboardingPage()),
  );
}

class CleanerInboxPage extends StatefulWidget {
  const CleanerInboxPage({super.key, required this.session});

  final MundoriaSession session;

  @override
  State<CleanerInboxPage> createState() => _CleanerInboxPageState();
}

class _CleanerInboxPageState extends State<CleanerInboxPage> {
  String? _bookingId;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Messages')),
      body: _bookingId == null
          ? FutureBuilder<List<MundoriaMessage>>(
              future: widget.session.messages(),
              builder: (context, snapshot) {
                final messages = snapshot.data ?? const <MundoriaMessage>[];
                return ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    if (messages.isEmpty)
                      const Text(
                        'No messages yet.',
                        style: TextStyle(color: MundoriaColors.muted),
                      ),
                    for (final message in messages)
                      ListTile(
                        title: Text(
                          message.content.isEmpty ? 'Photo' : message.content,
                        ),
                        onTap: () => setState(() => _bookingId = message.bookingId),
                      ),
                  ],
                );
              },
            )
          : ListView(
              padding: const EdgeInsets.all(20),
              children: [
                BookingThread(session: widget.session, bookingId: _bookingId!),
              ],
            ),
    );
  }
}

int _visitStreak(List<Visit> jobs) {
  final ordered = jobs
      .where((job) => ['completed', 'cancelled', 'no_show'].contains(job.status))
      .toList()
    ..sort(
      (left, right) => '${right.date}T${right.startTime}'.compareTo(
        '${left.date}T${left.startTime}',
      ),
    );
  var count = 0;
  for (final job in ordered) {
    if (job.status != 'completed') break;
    count += 1;
  }
  return count;
}

class PerformancePanel extends StatelessWidget {
  const PerformancePanel({super.key, required this.session});

  final MundoriaSession session;

  @override
  Widget build(BuildContext context) {
    final id = session.profile?.id;
    if (id == null) return const SizedBox.shrink();
    return FutureBuilder<Map<String, dynamic>?>(
      future: session.client
          .from('cleaner_profiles')
          .select(
            'performance_score, total_jobs, rating, cancellation_count, on_time_rate, status, onboarding_complete',
          )
          .eq('id', id)
          .maybeSingle(),
      builder: (context, snapshot) {
        final row = snapshot.data;
        if (row == null) {
          return const Text(
            'Finish onboarding to see your reliability score.',
            style: TextStyle(color: MundoriaColors.muted),
          );
        }
        final score = row['performance_score'];
        return Container(
          width: double.infinity,
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: MundoriaColors.line),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Performance',
                style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 18),
              ),
              const SizedBox(height: 6),
              Text('Reliability score $score'),
              FutureBuilder<List<Visit>>(
                future: session.cleanerVisits(),
                builder: (context, jobs) {
                  final streak = _visitStreak(jobs.data ?? const []);
                  return Text(
                    streak == 0
                        ? 'Streak: none yet'
                        : 'Streak: $streak finished visits in a row',
                  );
                },
              ),
              Text('Jobs ${row['total_jobs']} · rating ${row['rating']}'),
              Text(
                'On time ${row['on_time_rate']}% · cancellations ${row['cancellation_count']}',
              ),
              Text('Status ${row['status']}'),
            ],
          ),
        );
      },
    );
  }
}

class PayoutActions extends StatefulWidget {
  const PayoutActions({super.key, required this.session});

  final MundoriaSession session;

  @override
  State<PayoutActions> createState() => _PayoutActionsState();
}

class _PayoutActionsState extends State<PayoutActions> {
  String? _status;
  bool _busy = false;

  Future<void> _open(String path) async {
    setState(() {
      _busy = true;
      _status = null;
    });
    try {
      final body = await MundoriaApi(widget.session).post(path);
      final url = (body as Map)['url'];
      if (url is! String || url.isEmpty) {
        throw StateError('Stripe did not return a link.');
      }
      await openExternalUrl(url);
    } on MundoriaApiException catch (error) {
      setState(() => _status = error.message);
    } catch (error) {
      setState(() => _status = '$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        OutlinedButton(
          onPressed: _busy ? null : () => _open('/api/cleaner/stripe-connect'),
          child: const Text('Set up payouts'),
        ),
        const SizedBox(height: 8),
        OutlinedButton(
          onPressed: _busy ? null : () => _open('/api/cleaner/stripe-dashboard'),
          child: const Text('Open Stripe payouts'),
        ),
        if (_status != null) ...[
          const SizedBox(height: 8),
          Text(_status!, style: const TextStyle(color: MundoriaColors.orange)),
        ],
      ],
    );
  }
}

class DiaryBoard extends StatefulWidget {
  const DiaryBoard({super.key, required this.session});

  final MundoriaSession session;

  @override
  State<DiaryBoard> createState() => _DiaryBoardState();
}

class _DiaryBoardState extends State<DiaryBoard> {
  final _title = TextEditingController();
  final _start = TextEditingController();
  final _end = TextEditingController();
  final _awayStart = TextEditingController();
  final _awayEnd = TextEditingController();
  late Future<Map<String, dynamic>> _future;
  String? _status;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final today = todayIso();
    _start.text = '${today}T09:00:00';
    _end.text = '${today}T10:00:00';
    _awayStart.text = today;
    _awayEnd.text = today;
    _future = _load();
  }

  @override
  void dispose() {
    _title.dispose();
    _start.dispose();
    _end.dispose();
    _awayStart.dispose();
    _awayEnd.dispose();
    super.dispose();
  }

  String get _from => todayIso();
  String get _to => todayIso(DateTime.now().add(const Duration(days: 14)));

  Future<Map<String, dynamic>> _load() async {
    final body = await MundoriaApi(widget.session).get(
      '/api/cleaner/diary?from=$_from&to=$_to',
    );
    return Map<String, dynamic>.from(body as Map);
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _status = null;
    });
    try {
      await action();
      _title.clear();
      if (mounted) {
        setState(() {
          _status = 'Saved.';
          _future = _load();
        });
      }
    } on MundoriaApiException catch (error) {
      if (mounted) setState(() => _status = error.message);
    } catch (error) {
      if (mounted) setState(() => _status = '$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _iso(String raw) {
    return DateTime.parse(raw.trim())
        .toUtc()
        .toIso8601String()
        .replaceFirst(RegExp(r'\.\d+'), '');
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Map<String, dynamic>>(
      future: _future,
      builder: (context, snapshot) {
        final body = snapshot.data;
        final jobs = (body?['jobs'] as List?) ?? const [];
        final events = (body?['events'] as List?) ?? const [];
        final absences = (body?['absences'] as List?) ?? const [];
        return ListView(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 32),
          children: [
            const Text(
              'Diary',
              style: TextStyle(
                color: MundoriaColors.ink,
                fontSize: 28,
                fontWeight: FontWeight.w700,
                letterSpacing: -0.6,
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              'Jobs, plans, and time off for the next two weeks.',
              style: TextStyle(color: MundoriaColors.muted),
            ),
            const SizedBox(height: 16),
            if (snapshot.hasError)
              Text('${snapshot.error}', style: const TextStyle(color: MundoriaColors.orange)),
            for (final job in jobs)
              _line(
                serviceLabel('${(job as Map)['service_type']}'),
                '${job['scheduled_date']} ${job['scheduled_start_time']} · ${job['area'] ?? ''}',
              ),
            for (final event in events)
              _line(
                '${(event as Map)['title']}',
                '${event['starts_at']} - ${event['ends_at']}',
                onDelete: () => _run(
                  () => MundoriaApi(widget.session).delete(
                    '/api/cleaner/diary?id=${event['id']}',
                  ),
                ),
              ),
            for (final absence in absences)
              _line(
                'Time off',
                '${(absence as Map)['starts_on']} - ${absence['ends_on']}',
                onDelete: () => _run(
                  () => MundoriaApi(widget.session).delete(
                    '/api/cleaner/absence?id=${absence['id']}',
                  ),
                ),
              ),
            const SizedBox(height: 16),
            TextField(
              controller: _title,
              decoration: const InputDecoration(labelText: 'Plan name'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _start,
              decoration: const InputDecoration(labelText: 'Starts (YYYY-MM-DDTHH:MM:SS)'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _end,
              decoration: const InputDecoration(labelText: 'Ends (YYYY-MM-DDTHH:MM:SS)'),
            ),
            const SizedBox(height: 8),
            FilledButton(
              onPressed: _busy
                  ? null
                  : () => _run(
                        () => MundoriaApi(widget.session).post('/api/cleaner/diary', {
                          'title': _title.text.trim(),
                          'startsAt': _iso(_start.text),
                          'endsAt': _iso(_end.text),
                        }),
                      ),
              child: const Text('Add a plan'),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _awayStart,
              decoration: const InputDecoration(labelText: 'Away from'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _awayEnd,
              decoration: const InputDecoration(labelText: 'Away until'),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: _busy
                  ? null
                  : () => _run(
                        () => MundoriaApi(widget.session).post('/api/cleaner/absence', {
                          'startsOn': _awayStart.text.trim(),
                          'endsOn': _awayEnd.text.trim(),
                          'cancelExisting': false,
                        }),
                      ),
              child: const Text('Add time off'),
            ),
            if (_status != null) ...[
              const SizedBox(height: 12),
              Text(_status!),
            ],
          ],
        );
      },
    );
  }

  Widget _line(String title, String subtitle, {VoidCallback? onDelete}) {
    return ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(title),
      subtitle: Text(subtitle),
      trailing: onDelete == null
          ? null
          : IconButton(onPressed: onDelete, icon: const Icon(Icons.close)),
    );
  }
}

class OnboardingPage extends StatefulWidget {
  const OnboardingPage({super.key, this.openUrl = openExternalUrl});

  final Future<void> Function(String) openUrl;

  @override
  State<OnboardingPage> createState() => _OnboardingPageState();
}

class _OnboardingPageState extends State<OnboardingPage> {
  bool _opening = false;
  String? _error;

  Future<void> _openOnboarding() async {
    setState(() {
      _opening = true;
      _error = null;
    });
    try {
      final url = Uri.parse(MundoriaConfig.apiBase).resolve('/cleaner/dashboard');
      await widget.openUrl(url.toString());
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Couldn’t open the website. Try again.');
      }
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Cleaner onboarding')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text('Continue your application on the Mundoria website.'),
          const SizedBox(height: 12),
          const Text(
            'If you already started a draft, use the same browser you used to upload your documents.',
          ),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: _opening ? null : _openOnboarding,
            child: const Text('Open onboarding in browser'),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!),
          ],
        ],
      ),
    );
  }
}
