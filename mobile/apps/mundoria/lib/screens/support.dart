import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/catalog.dart';
import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/widgets.dart';

/// "34 → 34B → 34C → 34D": report an issue with a clean.
class ReportIssueFlow extends StatefulWidget {
  const ReportIssueFlow({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  State<ReportIssueFlow> createState() => _ReportIssueFlowState();
}

class _ReportIssueFlowState extends State<ReportIssueFlow> {
  int _step = 0;
  IssueOption? _issue;
  final _description = TextEditingController();
  final List<String> _photos = [];
  String? _resolution;
  bool _busy = false;
  String? _caseId;

  @override
  void dispose() {
    _description.dispose();
    super.dispose();
  }

  Future<void> _addPhoto(bool camera) async {
    final picked = camera ? await pickCameraImage() : await pickGalleryImage();
    if (picked == null) return;
    setState(() => _busy = true);
    try {
      final url = await widget.repo.uploadMedia(picked, 'issue-${widget.detail.id}');
      setState(() => _photos.add(url));
    } catch (error) {
      if (mounted) showMessage(context, 'The photo didn’t upload. $error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      final id = await widget.repo.reportIssue(
        bookingId: widget.detail.id,
        optionKey: _issue!.key,
        path: _issue!.path,
        description: _description.text.trim(),
        photos: _photos,
        resolution: _resolution,
      );
      setState(() {
        _caseId = id;
        _step = 3;
      });
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _context() {
    final d = widget.detail;
    return MCard(
      child: Row(
        children: [
          const Art('regular_clean', height: 48),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(d.serviceName, style: MT.cardTitle),
                Text(timeRange(d.time, d.hours), style: MT.caption.copyWith(color: MC.plum)),
                Text('${d.cleaner == null ? '' : 'With ${d.cleaner!.name} · '}${stageLabel(d.stage)}', style: MT.caption),
              ],
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final back = _step > 0 && _step < 3;
    return PopScope(
      canPop: !back,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) setState(() => _step -= 1);
      },
      child: switch (_step) {
        0 => MPage(
            title: 'Help with your clean',
            bottom: MButton('Continue', onPressed: _issue == null ? null : () => setState(() => _step = 1)),
            children: [
              const MHeading('Something not quite right?', subtitle: 'Tell us what happened so we can help put things right.'),
              _context(),
              const MSectionTitle('What happened?', top: 8, trailing: Text('Choose one', style: MT.caption)),
              for (final option in issueOptions)
                MOptionCard(title: option.label, subtitle: option.group, selected: _issue == option, onTap: () => setState(() => _issue = option)),
              const SizedBox(height: 8),
              const MInfoBox(icon: Icons.support_agent_rounded, title: 'We’re here to help.', text: 'Our support team will review your concern and help find an appropriate resolution.'),
            ],
          ),
        1 => MPage(
            title: 'Help with your clean',
            bottom: MButton('Review report', onPressed: () {
              final needsDetail = _issue!.key == 'other';
              if (needsDetail && _description.text.trim().length < 10) {
                showMessage(context, 'Tell us a little more about the issue.');
                return;
              }
              setState(() => _step = 2);
            }),
            children: [
              const MHeading('Tell us a little more.', subtitle: 'Help us understand what went wrong.'),
              MStatusChip('${_issue!.group} · ${_issue!.label}'),
              const SizedBox(height: 16),
              MNoteField(controller: _description, label: 'Describe the issue', hint: 'E.g. Some kitchen surfaces were missed during the clean.', optional: false, minLines: 4, maxLength: 3000),
              const MSectionTitle('Add photos', top: 4, trailing: Text('Optional', style: MT.caption)),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  for (final url in _photos)
                    Stack(
                      children: [
                        ClipRRect(borderRadius: BorderRadius.circular(12), child: Image.network(url, width: 88, height: 88, fit: BoxFit.cover)),
                        Positioned(
                          right: 2,
                          top: 2,
                          child: InkWell(
                            onTap: () => setState(() => _photos.remove(url)),
                            child: const CircleAvatar(radius: 12, backgroundColor: Colors.white, child: Icon(Icons.close_rounded, size: 16, color: MC.plum)),
                          ),
                        ),
                      ],
                    ),
                  if (_photos.length < 6)
                    InkWell(
                      onTap: _busy ? null : () => _choosePhoto(),
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        width: 88,
                        height: 88,
                        decoration: BoxDecoration(color: MC.selection, borderRadius: BorderRadius.circular(12), border: Border.all(color: MC.lilac)),
                        child: _busy
                            ? const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2)))
                            : const Icon(Icons.add_a_photo_outlined, color: MC.purple),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 4),
              const Text('Show us the areas affected.', style: MT.caption),
              const MSectionTitle('How can we put things right?', trailing: Text('Optional', style: MT.caption)),
              for (final (key, label) in resolutionOptions)
                MOptionCard(title: label, selected: _resolution == key, onTap: () => setState(() => _resolution = key)),
            ],
          ),
        2 => MPage(
            title: 'Help with your clean',
            bottom: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                MButton('Send report', busy: _busy, onPressed: _submit),
                MButton.text('Edit details', onPressed: () => setState(() => _step = 1)),
              ],
            ),
            children: [
              const MHeading('Review your report.', subtitle: 'Make sure we’ve got everything right.'),
              _context(),
              MCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${_issue!.group} · ${_issue!.label}', style: MT.cardTitle),
                    if (_description.text.trim().isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(_description.text.trim(), style: MT.body),
                    ],
                    if (_photos.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text('${_photos.length} photo${_photos.length == 1 ? '' : 's'} attached', style: MT.caption),
                    ],
                    if (_resolution != null) ...[
                      const Divider(height: 24),
                      const Text('Preferred resolution', style: MT.caption),
                      Text(resolutionOptions.firstWhere((r) => r.$1 == _resolution).$2, style: MT.label),
                    ],
                  ],
                ),
              ),
            ],
          ),
        _ => MPage(
            title: 'Help with your clean',
            showBack: false,
            onClose: () => Navigator.of(context).pop(),
            bottom: MButton(
              'Track your support case',
              onPressed: _caseId == null
                  ? () => Navigator.of(context).pop()
                  : () => Navigator.of(context).pushReplacement(MaterialPageRoute<void>(builder: (_) => CaseScreen(repo: widget.repo, caseId: _caseId!))),
            ),
            children: const [
              MStatusHero(
                art: 'support_case',
                title: 'Report received.',
                body: 'Thanks for letting us know. Our support team will review it and update you here.',
              ),
              MInfoBox(text: 'If your payment for this clean hadn’t been taken yet, we’ve paused it while we look into this.'),
            ],
          ),
      },
    );
  }

  void _choosePhoto() {
    showModalBottomSheet<void>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(MS.margin, 0, MS.margin, MS.margin),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              MMenuRow(icon: Icons.photo_camera_outlined, label: 'Camera', onTap: () {
                Navigator.of(sheet).pop();
                _addPhoto(true);
              }),
              MMenuRow(icon: Icons.photo_library_outlined, label: 'Photo library', onTap: () {
                Navigator.of(sheet).pop();
                _addPhoto(false);
              }),
            ],
          ),
        ),
      ),
    );
  }
}

/// All of the customer's cases (optionally for one booking).
class CasesScreen extends StatefulWidget {
  const CasesScreen({super.key, required this.repo, this.bookingId});

  final CustomerRepo repo;
  final String? bookingId;

  @override
  State<CasesScreen> createState() => _CasesScreenState();
}

class _CasesScreenState extends State<CasesScreen> {
  late Future<List<SupportCase>> _future = widget.repo.cases(bookingId: widget.bookingId);

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<SupportCase>>(
      future: _future,
      builder: (context, snapshot) {
        final cases = snapshot.data;
        return MPage(
          title: 'Support cases',
          children: [
            const MHeading('Your support cases', subtitle: 'Issues you’ve reported and where they are.'),
            if (snapshot.hasError) MErrorView(message: '${snapshot.error}', onRetry: () => setState(() => _future = widget.repo.cases(bookingId: widget.bookingId))),
            if (cases == null && !snapshot.hasError) const MLoading(),
            if (cases != null && cases.isEmpty) const MEmpty(art: 'support_case', title: 'No cases.', body: 'Anything you report will appear here.'),
            for (final item in cases ?? const <SupportCase>[])
              MCard(
                onTap: () => Navigator.of(context)
                    .push(MaterialPageRoute<void>(builder: (_) => CaseScreen(repo: widget.repo, caseId: item.id)))
                    .then((_) => setState(() => _future = widget.repo.cases(bookingId: widget.bookingId))),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(item.issueLabel, style: MT.cardTitle),
                          Text('${item.reference} · ${relativeDay(item.createdAt)}', style: MT.caption),
                        ],
                      ),
                    ),
                    _StageChip(stage: item.stage),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }
}

class _StageChip extends StatelessWidget {
  const _StageChip({required this.stage});

  final String stage;

  @override
  Widget build(BuildContext context) => switch (stage) {
        'resolved' => const MStatusChip('Resolved', tone: MChipTone.success),
        'action_required' => const MStatusChip('Action required', tone: MChipTone.error),
        'resolution_offered' => const MStatusChip('Resolution offered', tone: MChipTone.gold),
        'reviewing' => const MStatusChip('Under review', tone: MChipTone.warning),
        _ => const MStatusChip('Received'),
      };
}

/// "35 / 35B–35E — Your support case".
class CaseScreen extends StatefulWidget {
  const CaseScreen({super.key, required this.repo, required this.caseId});

  final CustomerRepo repo;
  final String caseId;

  @override
  State<CaseScreen> createState() => _CaseScreenState();
}

class _CaseScreenState extends State<CaseScreen> {
  SupportCase? _case;
  Object? _error;
  final _reply = TextEditingController();
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _reply.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final item = await widget.repo.caseById(widget.caseId);
      if (mounted) setState(() => _case = item);
    } catch (error) {
      if (mounted) setState(() => _error = error);
    }
  }

  Future<void> _act(Future<SupportCase> Function() action, String done) async {
    setState(() => _busy = true);
    try {
      final item = await action();
      if (!mounted) return;
      setState(() => _case = item);
      _reply.clear();
      showMessage(context, done);
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = _case;
    if (c == null) {
      return MPage(title: 'Help with your clean', children: [if (_error != null) MErrorView(message: '$_error', onRetry: _load) else const MLoading()]);
    }
    final stage = c.stage;
    const order = ['received', 'reviewing', 'action_required', 'resolution_offered', 'resolved'];
    final at = order.indexOf(stage);
    final service = c.service;
    return MPage(
      title: 'Help with your clean',
      children: [
        MHeading('Your support case', subtitle: 'Case reference: ${c.reference}'),
        const MSectionTitle('Case progress', top: 0),
        MSteps(steps: [
          const MStep('Report received', done: true),
          MStep('Under review', done: at >= 1, current: at == 1),
          if (stage == 'action_required') const MStep('We need more information', current: true),
          if (stage == 'resolution_offered' || c.offerStatus != null)
            MStep('Resolution offered', done: at >= 3 && stage != 'resolution_offered', current: stage == 'resolution_offered'),
          MStep('Resolved', done: stage == 'resolved', current: stage == 'resolved'),
        ]),
        if (stage == 'action_required' && c.infoRequest != null) ...[
          MCard(
            color: MC.peach,
            border: false,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('A message from our team', style: MT.cardTitle),
                const SizedBox(height: 6),
                Text(c.infoRequest!, style: MT.body),
              ],
            ),
          ),
          MNoteField(controller: _reply, label: 'Your reply', hint: 'Type your answer', optional: false, minLines: 3),
          MButton('Respond to support', busy: _busy, onPressed: () {
            if (_reply.text.trim().length < 2) return;
            _act(() => widget.repo.replyToCase(c.id, _reply.text.trim()), 'Reply sent.');
          }),
          const SizedBox(height: 12),
        ],
        if (stage == 'resolution_offered' && c.resolutionOffer != null) ...[
          MCard(
            color: MC.champagne,
            border: false,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Our proposed resolution', style: MT.kicker),
                const SizedBox(height: 6),
                Text(c.resolutionOffer!, style: MT.body),
                const SizedBox(height: 12),
                MButton('Accept resolution', busy: _busy, onPressed: () => _act(() => widget.repo.answerOffer(c.id, true), 'Thanks. We’ll arrange it.')),
                const SizedBox(height: 8),
                MButton.secondary('Discuss with support', onPressed: _busy ? null : () => _act(() => widget.repo.answerOffer(c.id, false), 'We’ll be in touch to talk it through.')),
              ],
            ),
          ),
        ],
        if (stage == 'resolved')
          MInfoBox(
            tone: MInfoTone.success,
            icon: Icons.check_circle_outline_rounded,
            title: 'Case resolved',
            text: c.resolutionNotes ?? 'Thanks for your patience.',
          ),
        const MSectionTitle('Your report', top: 8),
        MCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (service.isNotEmpty)
                Text('${dayMonth('${service['date']}')} · ${service['time'] ?? ''}', style: MT.caption),
              Text(c.issueLabel, style: MT.cardTitle),
              const SizedBox(height: 6),
              Text(c.description, style: MT.body),
              if (c.photos.isNotEmpty) ...[
                const SizedBox(height: 10),
                SizedBox(
                  height: 72,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    children: [
                      for (final url in c.photos)
                        Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.network(url, width: 72, height: 72, fit: BoxFit.cover)),
                        ),
                    ],
                  ),
                ),
              ],
              if (c.preferredResolution != null) ...[
                const Divider(height: 24),
                const Text('Preferred resolution', style: MT.caption),
                Text(
                  resolutionOptions.firstWhere((r) => r.$1 == c.preferredResolution, orElse: () => ('', c.preferredResolution!)).$2,
                  style: MT.label,
                ),
              ],
              if (c.customerReply != null) ...[
                const Divider(height: 24),
                const Text('Your latest reply', style: MT.caption),
                Text(c.customerReply!, style: MT.body),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

/// "35F — Support conversation" with Mundoria support.
class SupportConversationScreen extends StatefulWidget {
  const SupportConversationScreen({super.key, required this.repo, this.conversationId, this.starter});

  final CustomerRepo repo;
  final String? conversationId;
  final String? starter;

  @override
  State<SupportConversationScreen> createState() => _SupportConversationScreenState();
}

class _SupportConversationScreenState extends State<SupportConversationScreen> {
  String? _id;
  List<Map<String, dynamic>> _messages = const [];
  late final _input = TextEditingController(text: widget.starter ?? '');
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _id = widget.conversationId;
    _load();
  }

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      if (_id == null) {
        final conversations = await widget.repo.supportConversations();
        final open = conversations.where((c) => c['status'] != 'closed').toList();
        if (open.isNotEmpty) _id = '${open.first['id']}';
      }
      if (_id != null) {
        final thread = await widget.repo.supportThread(_id!);
        _messages = asMaps(thread['messages']);
      }
    } catch (_) {
      // Start a fresh conversation instead.
    }
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty) return;
    setState(() => _busy = true);
    try {
      await widget.repo.sendSupport(_id, text);
      _input.clear();
      _id = null;
      await _load();
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: Row(
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: const BoxDecoration(color: MC.purple, shape: BoxShape.circle),
              alignment: Alignment.center,
              child: Text('M', style: MT.cardTitle.copyWith(color: Colors.white)),
            ),
            const SizedBox(width: 10),
            const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Mundoria support', style: MT.cardTitle),
                Text('Customer support', style: MT.caption),
              ],
            ),
          ],
        ),
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: _loading
                  ? const MLoading()
                  : ListView(
                      padding: const EdgeInsets.all(MS.margin),
                      children: [
                        if (_messages.isEmpty)
                          const MInfoBox(text: 'Send us a message and our team will reply here. We usually answer within a few hours.'),
                        for (final message in _messages)
                          Bubble(
                            mine: message['sender_type'] != 'admin' && message['sender_type'] != 'system',
                            text: '${message['content'] ?? ''}',
                            time: DateTime.tryParse('${message['created_at']}')?.toLocal(),
                          ),
                      ],
                    ),
            ),
            Composer(controller: _input, busy: _busy, onSend: _send),
          ],
        ),
      ),
    );
  }
}

/// "Messages / Reviewed bubble".
class Bubble extends StatelessWidget {
  const Bubble({super.key, required this.mine, required this.text, this.time, this.child});

  final bool mine;
  final String text;
  final DateTime? time;
  final Widget? child;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.75),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: mine ? MC.purple : MC.selection,
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(18),
            topRight: const Radius.circular(18),
            bottomLeft: Radius.circular(mine ? 18 : 4),
            bottomRight: Radius.circular(mine ? 4 : 18),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (child != null) child!,
            if (text.isNotEmpty) Text(text, style: MT.body.copyWith(color: mine ? Colors.white : MC.ink)),
            if (time != null)
              Align(
                alignment: Alignment.centerRight,
                child: Text(clockOf(time!), style: MT.caption.copyWith(fontSize: 11, color: mine ? Colors.white70 : MC.muted)),
              ),
          ],
        ),
      ),
    );
  }
}

/// "Messages / Reviewed composer": attach, text field, mic/send.
class Composer extends StatelessWidget {
  const Composer({super.key, required this.controller, required this.onSend, this.busy = false, this.onAttach, this.onMic});

  final TextEditingController controller;
  final VoidCallback onSend;
  final bool busy;
  final VoidCallback? onAttach;
  final VoidCallback? onMic;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      decoration: const BoxDecoration(color: Colors.white, border: Border(top: BorderSide(color: MC.divider))),
      child: Row(
        children: [
          if (onAttach != null)
            IconButton(onPressed: busy ? null : onAttach, icon: const Icon(Icons.add_circle_outline_rounded, color: MC.purple)),
          Expanded(
            child: TextField(
              controller: controller,
              minLines: 1,
              maxLines: 4,
              textCapitalization: TextCapitalization.sentences,
              style: MT.body,
              decoration: InputDecoration(
                hintText: 'Write a message',
                contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: const BorderSide(color: MC.divider)),
                enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: const BorderSide(color: MC.divider)),
              ),
            ),
          ),
          const SizedBox(width: 6),
          ValueListenableBuilder<TextEditingValue>(
            valueListenable: controller,
            builder: (context, value, _) {
              final empty = value.text.trim().isEmpty;
              if (empty && onMic != null) {
                return IconButton.filled(
                  style: IconButton.styleFrom(backgroundColor: MC.selection),
                  onPressed: busy ? null : onMic,
                  icon: const Icon(Icons.mic_none_rounded, color: MC.purple),
                );
              }
              return IconButton.filled(
                style: IconButton.styleFrom(backgroundColor: MC.purple),
                onPressed: busy || empty ? null : onSend,
                icon: busy
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : const Icon(Icons.arrow_upward_rounded, color: Colors.white),
              );
            },
          ),
        ],
      ),
    );
  }
}
