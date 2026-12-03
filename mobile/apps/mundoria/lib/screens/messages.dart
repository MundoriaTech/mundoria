import 'dart:async';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';

import '../data/catalog.dart';
import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../ui/widgets.dart';
import 'booking_detail.dart';
import 'cleaner_profile.dart';
import 'support.dart';

export 'support.dart' show SupportConversationScreen;

class _Thread {
  _Thread({required this.bookingId, required this.last, required this.at, required this.unread});

  final String bookingId;
  final String last;
  final DateTime at;
  int unread;
  String name = 'Your cleaner';
  String? avatar;
  String service = '';
}

/// "36 — Messages dashboard" and "36B — Empty messages".
class MessagesInbox extends StatefulWidget {
  const MessagesInbox({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  State<MessagesInbox> createState() => _MessagesInboxState();
}

class _MessagesInboxState extends State<MessagesInbox> {
  late Future<(List<_Thread>, Map<String, dynamic>?)> _future = _load();

  Future<(List<_Thread>, Map<String, dynamic>?)> _load() async {
    final session = widget.repo.session;
    final uid = session.profile?.id ?? '';
    final rows = await session.client
        .from('messages')
        .select('booking_id,content,created_at,sender_id,is_read,attachments')
        .or('sender_id.eq.$uid,receiver_id.eq.$uid')
        .order('created_at', ascending: false)
        .limit(200);
    final threads = <String, _Thread>{};
    for (final row in rows) {
      final id = '${row['booking_id']}';
      final mine = row['sender_id'] == uid;
      final thread = threads.putIfAbsent(
        id,
        () => _Thread(
          bookingId: id,
          last: _preview(row),
          at: DateTime.tryParse('${row['created_at']}')?.toLocal() ?? DateTime.now(),
          unread: 0,
        ),
      );
      if (!mine && row['is_read'] != true) thread.unread += 1;
    }
    if (threads.isNotEmpty) {
      final bookings = await session.client
          .from('bookings')
          .select('id,cleaner_id,service_type')
          .inFilter('id', threads.keys.toList());
      final cleanerIds = {for (final b in bookings) if (b['cleaner_id'] != null) '${b['cleaner_id']}'};
      final people = cleanerIds.isEmpty
          ? const <Map<String, dynamic>>[]
          : await session.client.from('cleaner_public_profiles').select('id,full_name,avatar_url').inFilter('id', cleanerIds.toList());
      for (final booking in bookings) {
        final thread = threads['${booking['id']}'];
        if (thread == null) continue;
        thread.service = serviceFor('${booking['service_type']}')?.label ?? '';
        for (final person in people) {
          if (person['id'] == booking['cleaner_id']) {
            thread.name = shortName('${person['full_name'] ?? ''}');
            thread.avatar = asStr(person['avatar_url']);
          }
        }
      }
    }
    Map<String, dynamic>? support;
    try {
      final conversations = await widget.repo.supportConversations();
      if (conversations.isNotEmpty) support = conversations.first;
    } catch (_) {}
    return (threads.values.toList(), support);
  }

  static String _preview(Map<String, dynamic> row) {
    final text = '${row['content'] ?? ''}'.trim();
    if (text.isNotEmpty) return text;
    final types = asMaps(row['attachments']).map((a) => a['type']).toSet();
    if (types.contains('audio')) return 'Voice note';
    if (types.contains('video')) return 'Video';
    return 'Photo';
  }

  Future<void> _refresh() async {
    setState(() => _future = _load());
    await _future;
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      bottom: false,
      child: RefreshIndicator(
        onRefresh: _refresh,
        child: FutureBuilder<(List<_Thread>, Map<String, dynamic>?)>(
          future: _future,
          builder: (context, snapshot) {
            final data = snapshot.data;
            final threads = data?.$1 ?? const <_Thread>[];
            final support = data?.$2;
            final unread = threads.fold<int>(0, (sum, t) => sum + t.unread) + asInt(support?['unread_user']);
            return ListView(
              padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 120),
              children: [
                const Text('Messages', style: MT.display),
                const SizedBox(height: 4),
                Text(unread == 0 ? 'Your conversations' : 'Your conversations · $unread unread', style: MT.bodyMuted),
                const SizedBox(height: 16),
                if (snapshot.connectionState != ConnectionState.done) const MLoading(),
                if (snapshot.hasError) MErrorView(message: '${snapshot.error}', onRetry: _refresh),
                if (data != null && threads.isEmpty && support == null)
                  const MEmpty(
                    art: 'empty_conversations',
                    title: 'Nothing to catch up on.',
                    body: 'Your conversations with cleaners and Mundoria support will appear here.',
                  ),
                if (support != null)
                  _InboxRow(
                    avatar: Container(
                      width: 48,
                      height: 48,
                      decoration: const BoxDecoration(color: MC.purple, shape: BoxShape.circle),
                      alignment: Alignment.center,
                      child: Text('M', style: MT.cardTitle.copyWith(color: Colors.white)),
                    ),
                    name: 'Mundoria support',
                    subtitle: '${support['last_message_preview'] ?? 'Customer support'}',
                    at: DateTime.tryParse('${support['last_message_at']}')?.toLocal(),
                    unread: asInt(support['unread_user']),
                    onTap: () => Navigator.of(context)
                        .push(MaterialPageRoute<void>(builder: (_) => SupportConversationScreen(repo: widget.repo, conversationId: '${support['id']}')))
                        .then((_) => _refresh()),
                  ),
                for (final thread in threads)
                  _InboxRow(
                    avatar: MAvatar(name: thread.name, url: thread.avatar, size: 48),
                    name: thread.name,
                    subtitle: thread.last,
                    caption: thread.service,
                    at: thread.at,
                    unread: thread.unread,
                    onTap: () => Navigator.of(context)
                        .push(MaterialPageRoute<void>(builder: (_) => ConversationScreen(repo: widget.repo, bookingId: thread.bookingId)))
                        .then((_) => _refresh()),
                  ),
                if (data != null && support == null && threads.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  MDetailRow(
                    icon: Icons.support_agent_rounded,
                    title: 'Message Mundoria support',
                    onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => SupportConversationScreen(repo: widget.repo))),
                  ),
                ],
              ],
            );
          },
        ),
      ),
    );
  }
}

class _InboxRow extends StatelessWidget {
  const _InboxRow({required this.avatar, required this.name, required this.subtitle, required this.onTap, this.at, this.unread = 0, this.caption});

  final Widget avatar;
  final String name;
  final String subtitle;
  final String? caption;
  final DateTime? at;
  final int unread;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(
          children: [
            avatar,
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(child: Text(name, style: MT.cardTitle.copyWith(fontSize: 15))),
                      if (at != null) Text(relativeDay(at!) == 'Today' ? clockOf(at!) : relativeDay(at!), style: MT.caption),
                    ],
                  ),
                  if (caption != null && caption!.isNotEmpty) Text(caption!, style: MT.caption.copyWith(color: MC.purple)),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          subtitle,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: MT.body.copyWith(color: unread > 0 ? MC.plum : MC.muted, fontWeight: unread > 0 ? FontWeight.w600 : FontWeight.w400),
                        ),
                      ),
                      if (unread > 0)
                        Container(
                          margin: const EdgeInsets.only(left: 8),
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(color: MC.purple, borderRadius: BorderRadius.circular(10)),
                          child: Text('$unread', style: MT.caption.copyWith(color: Colors.white, fontSize: 11)),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Message {
  _Message(this.row, String uid)
      : mine = row['sender_id'] == uid,
        text = '${row['content'] ?? ''}',
        at = DateTime.tryParse('${row['created_at']}')?.toLocal(),
        attachments = asMaps(row['attachments']);

  final Map<String, dynamic> row;
  final bool mine;
  final String text;
  final DateTime? at;
  final List<Map<String, dynamic>> attachments;
}

/// "37 — Cleaner conversation", with photo (37B) and voice note (37C).
class ConversationScreen extends StatefulWidget {
  const ConversationScreen({super.key, required this.repo, required this.bookingId});

  final CustomerRepo repo;
  final String bookingId;

  @override
  State<ConversationScreen> createState() => _ConversationScreenState();
}

class _ConversationScreenState extends State<ConversationScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  BookingDetail? _detail;
  List<_Message> _messages = const [];
  bool _busy = false;
  Timer? _poll;

  // Voice note state.
  final _recorder = AudioRecorder();
  bool _recording = false;
  DateTime? _recordStart;
  String? _recordedPath;
  Duration _recorded = Duration.zero;
  Timer? _ticker;

  String get _uid => widget.repo.session.profile?.id ?? '';

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(const Duration(seconds: 15), (_) => _loadMessages());
  }

  @override
  void dispose() {
    _poll?.cancel();
    _ticker?.cancel();
    _recorder.dispose();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final detail = await widget.repo.detail(widget.bookingId);
      if (mounted) setState(() => _detail = detail);
    } catch (_) {}
    await _loadMessages();
  }

  Future<void> _loadMessages() async {
    final client = widget.repo.session.client;
    final rows = await client
        .from('messages')
        .select('id,content,created_at,sender_id,receiver_id,is_read,attachments')
        .eq('booking_id', widget.bookingId)
        .order('created_at');
    if (!mounted) return;
    setState(() => _messages = rows.map((row) => _Message(Map<String, dynamic>.from(row), _uid)).toList());
    final unread = rows.where((row) => row['receiver_id'] == _uid && row['is_read'] != true).map((row) => row['id']).toList();
    if (unread.isNotEmpty) {
      await client.from('messages').update({'is_read': true}).inFilter('id', unread);
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
    });
  }

  Future<void> _send({String? text, List<Map<String, dynamic>>? attachments}) async {
    final content = text ?? _input.text.trim();
    if (content.isEmpty && (attachments == null || attachments.isEmpty)) return;
    setState(() => _busy = true);
    try {
      await widget.repo.api.post('/api/messages', {
        'bookingId': widget.bookingId,
        'content': content,
        if (attachments != null) 'attachments': attachments,
      });
      if (text == null) _input.clear();
      await _loadMessages();
    } on MundoriaApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } catch (error) {
      if (mounted) showMessage(context, '$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendPhoto(bool camera) async {
    final picked = camera ? await pickCameraImage() : await pickGalleryImage();
    if (picked == null) return;
    setState(() => _busy = true);
    try {
      final url = await widget.repo.uploadMedia(picked, widget.bookingId);
      await _send(text: '', attachments: [
        {'url': url, 'type': 'image', 'mime': picked.mime, 'name': picked.name},
      ]);
    } catch (error) {
      if (mounted) showMessage(context, 'The photo didn’t send. $error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _attach() {
    showModalBottomSheet<void>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(MS.margin, 0, MS.margin, MS.margin),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Share with your cleaner', style: MT.sectionTitle),
              const SizedBox(height: 8),
              MMenuRow(icon: Icons.photo_camera_outlined, label: 'Camera', onTap: () {
                Navigator.of(sheet).pop();
                _sendPhoto(true);
              }),
              MMenuRow(icon: Icons.photo_library_outlined, label: 'Photo library', onTap: () {
                Navigator.of(sheet).pop();
                _sendPhoto(false);
              }),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _startRecording() async {
    if (!await _recorder.hasPermission()) {
      if (mounted) showMessage(context, 'Allow microphone access in Settings to send voice notes.');
      return;
    }
    final dir = await getTemporaryDirectory();
    final path = '${dir.path}/voice-${DateTime.now().millisecondsSinceEpoch}.m4a';
    await _recorder.start(const RecordConfig(encoder: AudioEncoder.aacLc, bitRate: 64000), path: path);
    setState(() {
      _recording = true;
      _recordStart = DateTime.now();
      _recordedPath = null;
    });
    _ticker = Timer.periodic(const Duration(milliseconds: 250), (_) {
      if (!mounted) return;
      final elapsed = DateTime.now().difference(_recordStart!);
      setState(() => _recorded = elapsed);
      if (elapsed.inMinutes >= 5) _stopRecording();
    });
  }

  Future<void> _stopRecording() async {
    _ticker?.cancel();
    final path = await _recorder.stop();
    setState(() {
      _recording = false;
      _recordedPath = path;
    });
  }

  Future<void> _sendVoice() async {
    final path = _recordedPath;
    if (path == null) return;
    setState(() => _busy = true);
    try {
      final bytes = await File(path).readAsBytes();
      final media = PickedMedia(bytes: bytes, name: 'voice-note.m4a', mime: 'audio/mp4');
      final url = await widget.repo.uploadMedia(media, '${widget.bookingId}-voice');
      await _send(text: '', attachments: [
        {'url': url, 'type': 'audio', 'mime': 'audio/mp4', 'name': 'Voice note', 'durationMs': _recorded.inMilliseconds},
      ]);
      setState(() => _recordedPath = null);
    } catch (error) {
      if (mounted) showMessage(context, 'The voice note didn’t send. $error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _clock(Duration d) => '${d.inMinutes}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';

  @override
  Widget build(BuildContext context) {
    final detail = _detail;
    final cleaner = detail?.cleaner;
    final name = cleaner?.name ?? 'Your cleaner';
    final canTalk = detail != null && cleaner != null;
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: InkWell(
          onTap: cleaner == null ? null : () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => CleanerProfileScreen(repo: widget.repo, cleanerId: cleaner.id))),
          child: Row(
            children: [
              MAvatar(name: name, url: cleaner?.avatarUrl, size: 36),
              const SizedBox(width: 10),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(name, style: MT.cardTitle),
                  const Text('Your cleaner', style: MT.caption),
                ],
              ),
            ],
          ),
        ),
        actions: [
          if (canTalk)
            IconButton(
              icon: const Icon(Icons.call_outlined, color: MC.purple),
              onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => CallScreen(repo: widget.repo, bookingId: widget.bookingId, name: cleaner.first))),
            ),
          if (detail != null)
            IconButton(
              icon: const Icon(Icons.info_outline_rounded, color: MC.plum),
              onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ConversationDetailsScreen(repo: widget.repo, detail: detail))),
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            if (detail != null)
              InkWell(
                onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BookingDetailScreen(repo: widget.repo, bookingId: detail.id))),
                child: Container(
                  width: double.infinity,
                  color: MC.porcelain,
                  padding: const EdgeInsets.symmetric(horizontal: MS.margin, vertical: 10),
                  child: Row(
                    children: [
                      const Icon(Icons.event_outlined, color: MC.purple, size: 20),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          '${detail.serviceName} · ${weekdayName(parseDate(detail.date) ?? DateTime.now())} · ${timeRange(detail.time, detail.hours)}',
                          style: MT.caption.copyWith(color: MC.plum),
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded, color: MC.plum, size: 20),
                    ],
                  ),
                ),
              ),
            Expanded(
              child: ListView(
                controller: _scroll,
                padding: const EdgeInsets.all(MS.margin),
                children: [
                  const Center(child: Text('Keep your booking conversations here.', style: MT.caption)),
                  const SizedBox(height: 12),
                  for (var i = 0; i < _messages.length; i++) ...[
                    if (i == 0 || relativeDay(_messages[i].at ?? DateTime.now()) != relativeDay(_messages[i - 1].at ?? DateTime.now()))
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: Center(child: MStatusChip(relativeDay(_messages[i].at ?? DateTime.now()), tone: MChipTone.neutral)),
                      ),
                    _bubble(_messages[i]),
                  ],
                ],
              ),
            ),
            if (!canTalk && detail != null)
              const Padding(
                padding: EdgeInsets.all(MS.margin),
                child: MInfoBox(text: 'You can message your cleaner once they’ve been confirmed.'),
              )
            else if (_recording || _recordedPath != null)
              _VoiceBar(
                recording: _recording,
                length: _clock(_recorded),
                busy: _busy,
                onStop: _stopRecording,
                onDiscard: () => setState(() => _recordedPath = null),
                onSend: _sendVoice,
                path: _recordedPath,
              )
            else
              Composer(controller: _input, busy: _busy, onSend: () => _send(), onAttach: _attach, onMic: _startRecording),
          ],
        ),
      ),
    );
  }

  Widget _bubble(_Message message) {
    final images = message.attachments.where((a) => a['type'] == 'image').toList();
    final audio = message.attachments.where((a) => a['type'] == 'audio').toList();
    return Bubble(
      mine: message.mine,
      text: message.text,
      time: message.at,
      child: images.isEmpty && audio.isEmpty
          ? null
          : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final image in images)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: Image.network('${image['url']}', width: 220, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const Text('Photo')),
                    ),
                  ),
                for (final clip in audio)
                  VoiceNotePlayer(url: '${clip['url']}', mine: message.mine, durationMs: asInt(clip['durationMs'])),
              ],
            ),
    );
  }
}

class _VoiceBar extends StatelessWidget {
  const _VoiceBar({
    required this.recording,
    required this.length,
    required this.busy,
    required this.onStop,
    required this.onDiscard,
    required this.onSend,
    this.path,
  });

  final bool recording;
  final String length;
  final bool busy;
  final VoidCallback onStop;
  final VoidCallback onDiscard;
  final VoidCallback onSend;
  final String? path;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 12),
      decoration: const BoxDecoration(color: Colors.white, border: Border(top: BorderSide(color: MC.divider))),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Icon(recording ? Icons.fiber_manual_record_rounded : Icons.graphic_eq_rounded, color: recording ? MC.error : MC.purple),
              const SizedBox(width: 10),
              Expanded(child: Text(recording ? 'Recording…  $length' : 'Voice note · $length', style: MT.label)),
              if (recording)
                IconButton.filled(style: IconButton.styleFrom(backgroundColor: MC.purple), onPressed: onStop, icon: const Icon(Icons.stop_rounded, color: Colors.white)),
            ],
          ),
          if (!recording && path != null) ...[
            VoiceNotePlayer(url: path!, mine: false, local: true),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(child: MButton.secondary('Discard', onPressed: busy ? null : onDiscard)),
                const SizedBox(width: 10),
                Expanded(child: MButton('Send voice note', busy: busy, onPressed: onSend)),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// Plays a voice note from a URL (or a local file before sending).
class VoiceNotePlayer extends StatefulWidget {
  const VoiceNotePlayer({super.key, required this.url, required this.mine, this.local = false, this.durationMs = 0});

  final String url;
  final bool mine;
  final bool local;
  final int durationMs;

  @override
  State<VoiceNotePlayer> createState() => _VoiceNotePlayerState();
}

class _VoiceNotePlayerState extends State<VoiceNotePlayer> {
  final _player = AudioPlayer();
  bool _playing = false;
  Duration _position = Duration.zero;
  Duration _total = Duration.zero;
  final _subs = <StreamSubscription<Object?>>[];

  @override
  void initState() {
    super.initState();
    _total = Duration(milliseconds: widget.durationMs);
    _subs.add(_player.onPositionChanged.listen((p) => setState(() => _position = p)));
    _subs.add(_player.onDurationChanged.listen((d) => setState(() => _total = d)));
    _subs.add(_player.onPlayerComplete.listen((_) => setState(() {
          _playing = false;
          _position = Duration.zero;
        })));
  }

  @override
  void dispose() {
    for (final sub in _subs) {
      sub.cancel();
    }
    _player.dispose();
    super.dispose();
  }

  Future<void> _toggle() async {
    if (_playing) {
      await _player.pause();
      setState(() => _playing = false);
      return;
    }
    await _player.play(widget.local ? DeviceFileSource(widget.url) : UrlSource(widget.url));
    setState(() => _playing = true);
  }

  @override
  Widget build(BuildContext context) {
    final fg = widget.mine ? Colors.white : MC.purple;
    final progress = _total.inMilliseconds == 0 ? 0.0 : (_position.inMilliseconds / _total.inMilliseconds).clamp(0.0, 1.0);
    final shown = _playing || _position > Duration.zero ? _position : _total;
    return SizedBox(
      width: 220,
      child: Row(
        children: [
          IconButton(onPressed: _toggle, icon: Icon(_playing ? Icons.pause_rounded : Icons.play_arrow_rounded, color: fg)),
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: progress,
                minHeight: 4,
                color: fg,
                backgroundColor: widget.mine ? Colors.white24 : MC.lilac,
              ),
            ),
          ),
          const SizedBox(width: 8),
          Text(
            '${shown.inMinutes}:${(shown.inSeconds % 60).toString().padLeft(2, '0')}',
            style: MT.caption.copyWith(color: widget.mine ? Colors.white70 : MC.muted),
          ),
        ],
      ),
    );
  }
}

/// "37D — Conversation details".
class ConversationDetailsScreen extends StatelessWidget {
  const ConversationDetailsScreen({super.key, required this.repo, required this.detail});

  final CustomerRepo repo;
  final BookingDetail detail;

  @override
  Widget build(BuildContext context) {
    final cleaner = detail.cleaner;
    return MPage(
      title: 'Conversation details',
      children: [
        const MHeading('Conversation details', subtitle: 'Manage your conversation with your cleaner.'),
        if (cleaner != null)
          MCard(
            child: Row(
              children: [
                MAvatar(name: cleaner.name, url: cleaner.avatarUrl, size: 56),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(cleaner.name, style: MT.sectionTitle),
                      MRating(rating: cleaner.rating, suffix: '${cleaner.completedCleans} cleans'),
                    ],
                  ),
                ),
              ],
            ),
          ),
        if (cleaner != null)
          MMenuRow(
            icon: Icons.person_outline_rounded,
            label: 'View cleaner profile',
            onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => CleanerProfileScreen(repo: repo, cleanerId: cleaner.id))),
          ),
        MMenuRow(
          icon: Icons.event_outlined,
          label: 'View booking',
          value: dayMonth(detail.date),
          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BookingDetailScreen(repo: repo, bookingId: detail.id))),
        ),
        if (cleaner != null)
          MMenuRow(
            icon: Icons.call_outlined,
            label: 'Call through Mundoria',
            onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => CallScreen(repo: repo, bookingId: detail.id, name: cleaner.first))),
          ),
        MMenuRow(
          icon: Icons.flag_outlined,
          label: 'Report a problem with this conversation',
          danger: true,
          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(
            builder: (_) => SupportConversationScreen(repo: repo, starter: 'I’d like to report a problem with my conversation for booking ${detail.reference}: '),
          )),
        ),
        const SizedBox(height: 8),
        const MInfoBox(icon: Icons.lock_outline_rounded, text: 'Messages and calls go through Mundoria, so your phone number stays private.'),
      ],
    );
  }
}

/// "37E — Call cleaner": Mundoria rings your phone, then connects you.
class CallScreen extends StatefulWidget {
  const CallScreen({super.key, required this.repo, required this.bookingId, required this.name});

  final CustomerRepo repo;
  final String bookingId;
  final String name;

  @override
  State<CallScreen> createState() => _CallScreenState();
}

class _CallScreenState extends State<CallScreen> {
  String _state = 'connecting';
  String? _error;

  @override
  void initState() {
    super.initState();
    _start();
  }

  Future<void> _start() async {
    setState(() {
      _state = 'connecting';
      _error = null;
    });
    try {
      await widget.repo.call(widget.bookingId);
      if (mounted) setState(() => _state = 'ringing');
    } on MundoriaApiException catch (error) {
      if (mounted) {
        setState(() {
          _state = 'failed';
          _error = error.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: MC.plum,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(MS.margin),
          child: Column(
            children: [
              Align(
                alignment: Alignment.topLeft,
                child: IconButton(icon: const Icon(Icons.close_rounded, color: Colors.white), onPressed: () => Navigator.of(context).pop()),
              ),
              const Spacer(),
              Container(
                width: 120,
                height: 120,
                decoration: BoxDecoration(color: Colors.white.withOpacity(0.12), shape: BoxShape.circle),
                child: Icon(_state == 'failed' ? Icons.call_end_rounded : Icons.call_rounded, color: Colors.white, size: 52),
              ),
              const SizedBox(height: 24),
              Text(
                _state == 'failed' ? 'We couldn’t connect you.' : 'Calling ${widget.name}…',
                textAlign: TextAlign.center,
                style: MT.screenTitle.copyWith(color: Colors.white),
              ),
              const SizedBox(height: 8),
              Text(
                switch (_state) {
                  'ringing' => 'Your phone will ring in a moment. Answer it and we’ll connect you to ${widget.name}.',
                  'failed' => _error ?? 'Try again or send a message.',
                  _ => 'Connecting through Mundoria.',
                },
                textAlign: TextAlign.center,
                style: MT.body.copyWith(color: Colors.white70),
              ),
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                decoration: BoxDecoration(color: Colors.white.withOpacity(0.12), borderRadius: BorderRadius.circular(20)),
                child: Text('Mundoria call · numbers stay private', style: MT.caption.copyWith(color: Colors.white)),
              ),
              const Spacer(),
              if (_state == 'failed')
                MButton('Try again', onPressed: _start)
              else
                MButton.secondary('Done', onPressed: () => Navigator.of(context).pop()),
            ],
          ),
        ),
      ),
    );
  }
}
