import 'format.dart';

Map<String, dynamic> asMap(Object? raw) =>
    raw is Map ? Map<String, dynamic>.from(raw) : <String, dynamic>{};

List<Map<String, dynamic>> asMaps(Object? raw) =>
    raw is List ? raw.whereType<Map>().map((row) => Map<String, dynamic>.from(row)).toList() : const [];

int asInt(Object? raw) => raw is num ? raw.round() : int.tryParse('$raw') ?? 0;

double asDouble(Object? raw) => raw is num ? raw.toDouble() : double.tryParse('$raw') ?? 0;

double? asDoubleOrNull(Object? raw) => raw == null ? null : asDouble(raw);

String? asStr(Object? raw) => raw is String && raw.isNotEmpty ? raw : null;

List<String> asStrings(Object? raw) =>
    raw is List ? raw.map((item) => '$item').where((item) => item.isNotEmpty).toList() : const [];

/// Where a booking is, in the customer's words.
enum Stage {
  matching,
  awaitingPayment,
  confirmed,
  onTheWay,
  inProgress,
  awaitingConfirmation,
  completed,
  cancelled,
  noCleaner,
  noShow,
  disputed,
}

Stage stageOf(String status, {String? cancellationReason}) {
  switch (status) {
    case 'pending_match':
    case 'matched':
      return Stage.matching;
    case 'awaiting_payment':
      return Stage.awaitingPayment;
    case 'confirmed':
      return Stage.confirmed;
    case 'cleaner_en_route':
      return Stage.onTheWay;
    case 'in_progress':
      return Stage.inProgress;
    case 'awaiting_customer_confirmation':
      return Stage.awaitingConfirmation;
    case 'completed':
      return Stage.completed;
    case 'no_show':
      return Stage.noShow;
    case 'disputed':
      return Stage.disputed;
    case 'cancelled':
      final reason = (cancellationReason ?? '').toLowerCase();
      return reason.contains('no cleaner') || reason.contains('no pro')
          ? Stage.noCleaner
          : Stage.cancelled;
    default:
      return Stage.matching;
  }
}

String stageLabel(Stage stage) => switch (stage) {
      Stage.matching => 'Finding your cleaner',
      Stage.awaitingPayment => 'Payment needed',
      Stage.confirmed => 'Confirmed',
      Stage.onTheWay => 'On the way',
      Stage.inProgress => 'In progress',
      Stage.awaitingConfirmation => 'Clean finished',
      Stage.completed => 'Completed',
      Stage.cancelled => 'Cancelled',
      Stage.noCleaner => 'No cleaner found',
      Stage.noShow => 'Missed visit',
      Stage.disputed => 'Under review',
    };

bool stageIsUpcoming(Stage stage) => const {
      Stage.matching,
      Stage.awaitingPayment,
      Stage.confirmed,
      Stage.onTheWay,
      Stage.inProgress,
    }.contains(stage);

class BookingSummary {
  const BookingSummary({
    required this.id,
    required this.status,
    required this.serviceType,
    required this.date,
    required this.time,
    required this.hours,
    required this.isRecurring,
    required this.amountPence,
    this.city,
    this.addressLabel,
    this.cleanerId,
    this.cleanerName,
    this.cleanerAvatar,
    this.cancellationReason,
    this.pattern,
  });

  final String id;
  final String status;
  final String serviceType;
  final String date;
  final String time;
  final double hours;
  final bool isRecurring;
  final int amountPence;
  final String? city;
  final String? addressLabel;
  final String? cleanerId;
  final String? cleanerName;
  final String? cleanerAvatar;
  final String? cancellationReason;
  final String? pattern;

  Stage get stage => stageOf(status, cancellationReason: cancellationReason);

  String get place => [addressLabel ?? 'Home', if (city != null) city].join(' · ');

  DateTime get when => parseDate(date) ?? DateTime(2000);

  factory BookingSummary.fromRow(Map<String, dynamic> row, Map<String, Map<String, dynamic>> cleaners) {
    final address = asMap(row['address']);
    final cleanerId = asStr(row['cleaner_id']);
    final cleaner = cleanerId == null ? null : cleaners[cleanerId];
    return BookingSummary(
      id: '${row['id']}',
      status: '${row['status'] ?? ''}',
      serviceType: '${row['service_type'] ?? ''}',
      date: '${row['scheduled_date'] ?? ''}',
      time: '${row['scheduled_start_time'] ?? ''}'.padRight(5).substring(0, 5).trim(),
      hours: asDouble(row['estimated_duration_hours']),
      isRecurring: row['is_recurring'] == true,
      amountPence: asInt(row['amount_total']),
      city: asStr(address['city']),
      addressLabel: asStr(address['label']),
      cleanerId: cleanerId,
      cleanerName: cleaner == null ? null : shortName('${cleaner['full_name'] ?? ''}'),
      cleanerAvatar: cleaner == null ? null : asStr(cleaner['avatar_url']),
      cancellationReason: asStr(row['cancellation_reason']),
      pattern: asStr(row['recurrence_pattern']),
    );
  }
}

String shortName(String full) {
  final parts = full.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return 'Your cleaner';
  if (parts.length == 1) return parts.first;
  return '${parts.first} ${parts.last[0]}.';
}

class CleanerBrief {
  const CleanerBrief({
    required this.id,
    required this.name,
    this.avatarUrl,
    this.rating,
    this.completedCleans = 0,
    this.yearsExperience,
    this.favourite = false,
  });

  final String id;
  final String name;
  final String? avatarUrl;
  final double? rating;
  final int completedCleans;
  final int? yearsExperience;
  final bool favourite;

  String get first => name.split(' ').first;

  factory CleanerBrief.fromJson(Map<String, dynamic> json) => CleanerBrief(
        id: '${json['id']}',
        name: '${json['name'] ?? 'Your cleaner'}',
        avatarUrl: asStr(json['avatarUrl']),
        rating: asDoubleOrNull(json['rating']),
        completedCleans: asInt(json['completedCleans']),
        yearsExperience: json['yearsExperience'] == null ? null : asInt(json['yearsExperience']),
        favourite: json['favourite'] == true,
      );
}

class BookingDetail {
  BookingDetail(this.json);

  final Map<String, dynamic> json;

  Map<String, dynamic> get _b => asMap(json['booking']);
  Map<String, dynamic> get _can => asMap(json['can']);

  String get id => '${_b['id']}';
  String get status => '${_b['status']}';
  String get serviceType => '${_b['serviceType']}';
  String get serviceName => '${_b['serviceName'] ?? ''}';
  String get date => '${_b['date']}';
  String get time => '${_b['time']}';
  double get hours => asDouble(_b['durationHours']);
  bool get isRecurring => _b['isRecurring'] == true;
  String? get pattern => asStr(_b['recurrencePattern']);
  int get totalPence => asInt(_b['amountTotalPence']);
  int get discountPence => asInt(_b['discountPence']);
  int get tipPence => asInt(_b['tipPence']);
  String get paymentStatus => '${_b['paymentStatus'] ?? ''}';
  String get reference => '${_b['reference'] ?? ''}';
  String? get accessInstructions => asStr(_b['accessInstructions']);
  String? get specialInstructions => asStr(_b['specialInstructions']);
  List<String> get priorityAreas => asStrings(_b['priorityAreas']);
  String? get priorityNote => asStr(_b['priorityNote']);
  String? get cancellationReason => asStr(_b['cancellationReason']);
  String? get cancelledAt => asStr(_b['cancelledAt']);
  String? get actualStart => asStr(_b['actualStartTime']);
  String? get actualEnd => asStr(_b['actualEndTime']);
  Map<String, dynamic> get address => asMap(_b['address']);
  String get place => [asStr(address['label']) ?? 'Home', if (asStr(address['city']) != null) address['city']].join(' · ');
  String get addressLine => [address['line1'], address['postcode']].where((p) => p != null && '$p'.isNotEmpty).join(', ');

  Stage get stage => stageOf(status, cancellationReason: cancellationReason);

  bool get canCancel => _can['cancel'] == true;
  bool get canReschedule => _can['reschedule'] == true;
  bool get canChangeCleaner => _can['changeCleaner'] == true;
  bool get canRate => _can['rate'] == true;
  bool get canReport => _can['reportIssue'] == true;
  /// Cancelled because the card hold failed, and still restorable online.
  bool get canRestore => _can['restore'] == true;
  bool get rated => json['rated'] == true;
  int get openCases => asInt(json['openCases']);

  CleanerBrief? get cleaner {
    final raw = json['cleaner'];
    return raw is Map ? CleanerBrief.fromJson(Map<String, dynamic>.from(raw)) : null;
  }

  List<Map<String, dynamic>> get addOns => asMaps(json['addOns']);

  Map<String, dynamic>? get extraTime => json['extraTime'] is Map ? asMap(json['extraTime']) : null;

  Map<String, dynamic>? get proposal => json['proposal'] is Map ? asMap(json['proposal']) : null;

  Map<String, dynamic>? get routine => json['routine'] is Map ? asMap(json['routine']) : null;

  bool get paused => routine?['pauseEndsOn'] != null;

  DateTime? get startAt => parseDate('${date}T$time:00');

  DateTime? get finishAt => startAt?.add(Duration(minutes: (hours * 60).round()));
}

class SavedCard {
  const SavedCard({required this.id, required this.brand, required this.last4, required this.isDefault, required this.expiry});

  final String id;
  final String brand;
  final String last4;
  final bool isDefault;
  final String expiry;

  String get label => '${brand[0].toUpperCase()}${brand.substring(1)} •••• $last4';

  factory SavedCard.fromJson(Map<String, dynamic> json) => SavedCard(
        id: '${json['id']}',
        brand: '${json['brand'] ?? 'card'}',
        last4: '${json['last4'] ?? ''}',
        isDefault: json['isDefault'] == true,
        expiry: '${json['expMonth']}/${'${json['expYear']}'.substring('${json['expYear']}'.length >= 2 ? '${json['expYear']}'.length - 2 : 0)}',
      );
}

class AppNotification {
  const AppNotification({
    required this.id,
    required this.title,
    required this.body,
    required this.type,
    required this.read,
    required this.createdAt,
    this.bookingId,
    this.disputeId,
  });

  final String id;
  final String title;
  final String body;
  final String type;
  final bool read;
  final DateTime createdAt;
  final String? bookingId;
  final String? disputeId;

  factory AppNotification.fromJson(Map<String, dynamic> json) {
    final data = asMap(json['data']);
    return AppNotification(
      id: '${json['id']}',
      title: '${json['title'] ?? ''}',
      body: '${json['body'] ?? ''}',
      type: '${json['type'] ?? ''}',
      read: json['is_read'] == true,
      createdAt: DateTime.tryParse('${json['created_at']}')?.toLocal() ?? DateTime.now(),
      bookingId: asStr(data['booking_id']),
      disputeId: asStr(data['dispute_id']),
    );
  }
}

class SupportCase {
  SupportCase(this.json);

  final Map<String, dynamic> json;

  String get id => '${json['id']}';
  String get reference => '${json['reference']}';
  String get stage => '${json['stage']}';
  String get bookingId => '${json['bookingId']}';
  String get issueLabel => '${json['issueLabel'] ?? 'Issue'}';
  String get description => '${json['description'] ?? ''}';
  List<String> get photos => asStrings(json['photos']);
  String? get preferredResolution => asStr(json['preferredResolution']);
  String? get infoRequest => asStr(json['infoRequest']);
  String? get customerReply => asStr(json['customerReply']);
  String? get resolutionOffer => asStr(json['resolutionOffer']);
  String? get offerStatus => asStr(json['resolutionOfferStatus']);
  String? get resolutionNotes => asStr(json['resolutionNotes']);
  Map<String, dynamic> get service => asMap(json['service']);
  DateTime get createdAt => DateTime.tryParse('${json['createdAt']}')?.toLocal() ?? DateTime.now();
}

/// A published Mundoria Mag article (the website's /blog).
class MagPost {
  const MagPost({required this.title, required this.slug, this.excerpt, this.category, this.coverUrl});

  factory MagPost.fromRow(Map<String, dynamic> row) => MagPost(
        title: asStr(row['title']) ?? '',
        slug: asStr(row['slug']) ?? '',
        excerpt: asStr(row['excerpt']),
        category: asStr(row['category']),
        coverUrl: asStr(row['cover_url']),
      );

  final String title;
  final String slug;
  final String? excerpt;
  final String? category;
  final String? coverUrl;
}

/// One of the customer's own voucher codes (referral reward or welcome gift).
class Voucher {
  const Voucher({required this.code, required this.pence, required this.kind, this.validUntil});

  factory Voucher.fromRow(Map<String, dynamic> row) => Voucher(
        code: asStr(row['code']) ?? '',
        pence: asInt(row['discount_value']),
        kind: asStr(row['kind']) ?? '',
        validUntil: asStr(row['valid_until']),
      );

  final String code;
  final int pence;
  final String kind;
  final String? validUntil;

  /// Same names as the website's Payments page.
  String get label => switch (kind) {
        'referral_reward' => 'Referral reward',
        'referral_invite' => 'Welcome gift',
        _ => 'Promo',
      };
}

/// A customer Help Centre article (the website's /help).
class HelpArticle {
  const HelpArticle({required this.title, required this.slug, required this.summary, required this.body, required this.topic});

  factory HelpArticle.fromRow(Map<String, dynamic> row) => HelpArticle(
        title: asStr(row['title']) ?? '',
        slug: asStr(row['slug']) ?? '',
        summary: asStr(row['summary']) ?? '',
        body: asStr(row['body']) ?? '',
        topic: asStr(row['topic']) ?? 'More help',
      );

  final String title;
  final String slug;
  final String summary;
  final String body;
  final String topic;
}
