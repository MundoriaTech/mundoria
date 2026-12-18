import 'dart:io';

import 'package:mundoria_core/mundoria_core.dart';
import 'package:path_provider/path_provider.dart';

import 'models.dart';

/// Every call the customer app makes, in one place.
class CustomerRepo {
  CustomerRepo(this.session) : api = MundoriaApi(session);

  final MundoriaSession session;
  final MundoriaApi api;

  String get _uid => session.profile?.id ?? '';

  // -------------------------------------------------------------------------
  // Bookings
  // -------------------------------------------------------------------------

  Future<List<BookingSummary>> bookings() async {
    final rows = await session.client
        .from('bookings')
        .select(
          'id,status,service_type,scheduled_date,scheduled_start_time,estimated_duration_hours,is_recurring,recurrence_pattern,amount_total,cleaner_id,cancellation_reason,address:addresses(label,city)',
        )
        .eq('customer_id', _uid)
        .order('scheduled_date')
        .order('scheduled_start_time');
    final ids = <String>{
      for (final row in rows)
        if (row['cleaner_id'] is String) row['cleaner_id'] as String,
    };
    final cleaners = <String, Map<String, dynamic>>{};
    if (ids.isNotEmpty) {
      final people = await session.client
          .from('cleaner_public_profiles')
          .select('id,full_name,avatar_url,rating')
          .inFilter('id', ids.toList());
      for (final person in people) {
        cleaners['${person['id']}'] = Map<String, dynamic>.from(person);
      }
    }
    return rows.map((row) => BookingSummary.fromRow(Map<String, dynamic>.from(row), cleaners)).toList();
  }

  Future<BookingDetail> detail(String id) async =>
      BookingDetail(asMap(await api.get('/api/bookings/$id/detail')));

  Future<Map<String, dynamic>> cancelPreview(String id, String scope) async =>
      asMap(await api.post('/api/bookings/$id/cancel', {'preview': true, 'scope': scope}));

  Future<Map<String, dynamic>> cancel(String id, {required String reason, required String scope}) async =>
      asMap(await api.post('/api/bookings/$id/cancel', {'reason': reason, 'scope': scope}));

  Future<void> reschedule(String id, {required String date, required String time, String? reason}) =>
      api.post('/api/bookings/$id/reschedule', {
        'scheduledDate': date,
        'scheduledStartTime': time,
        if (reason != null && reason.isNotEmpty) 'reason': reason,
      });

  Future<Map<String, dynamic>> editValues(String id) async => asMap(await api.get('/api/bookings/$id/edit'));

  Future<Map<String, dynamic>> editPreview(String id, Map<String, dynamic> changes) async =>
      asMap(await api.post('/api/bookings/$id/edit', {...changes, 'preview': true}));

  Future<Map<String, dynamic>> edit(String id, Map<String, dynamic> changes) async =>
      asMap(await api.post('/api/bookings/$id/edit', changes));

  Future<void> skip(String id) => api.post('/api/bookings/$id/skip');

  Future<void> changeFrequency(String id, String pattern) =>
      api.post('/api/bookings/$id/frequency', {'pattern': pattern});

  Future<void> pause(String id, {required String startsOn, required String endsOn}) =>
      api.post('/api/bookings/$id/pause', {'startsOn': startsOn, 'endsOn': endsOn});

  Future<void> endPause(String id) => api.delete('/api/bookings/$id/pause');

  Future<Map<String, dynamic>> changeCleaner(
    String id, {
    required List<String> reasons,
    String? note,
    required String scope,
  }) async =>
      asMap(await api.post('/api/bookings/$id/change-pro', {
        'reasons': reasons,
        if (note != null && note.isNotEmpty) 'note': note,
        'scope': scope,
      }));

  Future<void> savePriorities(String id, List<String> areas, String note) =>
      api.post('/api/bookings/$id/priorities', {'areas': areas, 'note': note});

  Future<void> saveAccess(String id, String instructions) =>
      api.post('/api/bookings/$id/access-instructions', {'instructions': instructions});

  Future<void> decideExtraTime(String id, String extensionId, bool approve) =>
      api.post('/api/bookings/$id/extra-time', {
        'decision': approve ? 'approved' : 'declined',
        'extensionId': extensionId,
      });

  Future<Map<String, dynamic>> decideProposal(String id, bool accept) async =>
      asMap(await api.post('/api/bookings/$id/time-proposal', {'decision': accept ? 'accept' : 'decline'}));

  Future<void> confirmCompletion(String id) =>
      api.post('/api/bookings/$id/confirm-completion', {'unchecked_items': <Object>[]});

  Future<void> rate(String id, {required String mood, required List<String> highlights, String? comment}) =>
      api.post('/api/ratings', {
        'booking_id': id,
        'mood': mood,
        'highlights': highlights,
        if (comment != null && comment.isNotEmpty) 'comment': comment,
      });

  Future<void> tip(String id, int pence) async {
    final created = asMap(await api.post('/api/bookings/$id/tip', {'amountPence': pence}));
    if (created['success'] == true) return;
    // The bank asked for a check (3-D Secure): finish it in the Stripe sheet.
    final intentId = await confirmApiPayment(created);
    await api.post('/api/bookings/$id/tip/confirm', {'paymentIntentId': intentId});
  }

  Future<void> sos(String id, String note) => api.post('/api/bookings/$id/sos', {'note': note});

  Future<void> call(String id) => api.post('/api/bookings/$id/call');

  Future<void> payVisit(String id) async {
    final created = asMap(await api.post('/api/payments/create-intent', {'booking_id': id}));
    await confirmApiPayment(created);
    await api.post('/api/bookings/$id/confirm-payment');
  }

  /// Fixed prices of paid extras in pence (admin-editable on the website).
  Future<Map<String, int>> extraPrices() async {
    final pricing = asMap(asMap(await api.getPublic('/api/pricing'))['pricing']);
    final addOns = asMap(pricing['addOns']);
    return {for (final entry in addOns.entries) entry.key: asInt(entry.value)};
  }

  /// Name and phone for accounts that have no phone yet (Google or Apple
  /// sign-in), the same step as the website's "Complete your profile".
  Future<void> completeProfile({required String fullName, required String phone}) async {
    await api.post('/api/auth/complete-profile', {'full_name': fullName.trim(), 'phone': phone.trim()});
    await session.reloadProfile();
  }

  /// Emails a confirmation link to the new address; the old one stays active
  /// until it is confirmed. Returns the message to show.
  Future<String> changeEmail({required String newEmail, required String password}) async {
    final result = asMap(await api.post('/api/auth/change-email', {'newEmail': newEmail.trim(), 'password': password}));
    return asStr(result['message']) ?? 'Check the new inbox for a confirmation link.';
  }

  /// Pushes a saved name and phone to Zoho CRM and the admin Leads page, as
  /// the website does after its account form saves.
  Future<void> syncProfileToCrm() async {
    try {
      await api.post('/api/profile/crm-sync', <String, dynamic>{});
    } catch (_) {
      // The profile is saved; the CRM catches up on the next sync.
    }
  }

  /// Invoices and refund credit notes, newest first (website: Payments &
  /// receipts).
  Future<List<Map<String, dynamic>>> documents() async {
    final list = asMap(await api.get('/api/documents'))['documents'];
    return list is List ? list.map(asMap).toList() : const [];
  }

  /// Opens one document's PDF in the browser through a 10-minute signed link.
  Future<void> openDocument(String id) async {
    final url = asStr(asMap(await api.post('/api/documents/$id/link', <String, dynamic>{}))['url']);
    if (url == null || url.isEmpty) throw MundoriaApiException('This document isn’t available.');
    await openExternalUrl(url);
  }

  /// UK address suggestions (same Geoapify search as the website).
  /// Also returns what was read from the typed text ({housenumber, street}),
  /// used when the picked suggestion has no house number.
  Future<(List<Map<String, dynamic>>, Map<String, dynamic>)> lookupAddress(String query) async {
    final result = asMap(await api.getPublic('/api/addresses/lookup?q=${Uri.encodeQueryComponent(query)}'));
    final list = result['suggestions'];
    return (list is List ? list.map(asMap).toList() : <Map<String, dynamic>>[], asMap(result['typed']));
  }

  /// Opens the booking's PDF invoice in the browser, through a 10-minute
  /// link the server signs for this customer (the browser can't send the
  /// app's sign-in).
  Future<void> openInvoice(String id) async => openExternalUrl(await _invoiceLink(id));

  Future<String> _invoiceLink(String id) async {
    final result = asMap(await api.post('/api/bookings/$id/invoice/link', <String, dynamic>{}));
    final url = result['url'];
    if (url is! String || url.isEmpty) throw MundoriaApiException('Your invoice isn’t ready yet.');
    return url;
  }

  /// Saves the booking's PDF receipt to the phone's temporary folder, for
  /// sharing. Uses the same short-lived signed link as [openInvoice].
  Future<File> downloadInvoice(String id, String reference) async {
    final url = await _invoiceLink(id);
    final client = HttpClient();
    try {
      final response = await (await client.getUrl(Uri.parse(url))).close();
      if (response.statusCode != 200) throw MundoriaApiException('We couldn’t download your receipt. Please try again.');
      final dir = await getTemporaryDirectory();
      final safe = reference.replaceAll(RegExp(r'[^A-Za-z0-9-]'), '');
      final file = File('${dir.path}/Mundoria-receipt-${safe.isEmpty ? id : safe}.pdf');
      await response.pipe(file.openWrite());
      return file;
    } finally {
      client.close();
    }
  }

  /// Brings back a booking cancelled because the card hold failed: the
  /// customer approves a new hold in the Stripe sheet, then the server
  /// reinstates the visit (same flow as the website's restore page).
  Future<void> restoreBooking(String id) async {
    final started = asMap(await api.post('/api/bookings/$id/restore', <String, dynamic>{}));
    final intentId = await confirmApiPayment(started);
    await api.post('/api/bookings/$id/restore/complete', {'intentId': intentId});
  }

  // -------------------------------------------------------------------------
  // New bookings
  // -------------------------------------------------------------------------

  Future<List<Map<String, dynamic>>> addresses() async {
    final rows = await session.client
        .from('addresses')
        .select(
          'id,label,address_line_1,address_line_2,city,postcode,property_type,num_bedrooms,num_bathrooms,special_requirements,is_default',
        )
        .eq('customer_id', _uid)
        .order('created_at');
    return rows.map((row) => Map<String, dynamic>.from(row)).toList();
  }

  Future<String> saveAddress(Map<String, dynamic> body) async {
    if (body['id'] != null) {
      await api.patch('/api/addresses', body);
      return '${body['id']}';
    }
    final saved = asMap(await api.post('/api/addresses', body));
    return '${asMap(saved['address'])['id']}';
  }

  Future<void> deleteAddress(String id) async {
    await session.client.from('addresses').delete().eq('id', id).eq('customer_id', _uid);
  }

  /// Whether this customer has the first-visit free hour waiting (callback
  /// leads from the free-hour page and pop-up). Same check as the website.
  Future<bool> freeHourOfferEligible() async {
    final result = asMap(await api.get('/api/bookings/first-visit-offer'));
    return result['eligible'] == true;
  }

  /// The first-visit offer waiting on this account: a free hour, or a
  /// percentage off the first clean (which replaces the free hour), exactly
  /// as the website works it out.
  Future<({int freeHours, int percentOff})> firstVisitOffer() async {
    final result = asMap(await api.get('/api/bookings/first-visit-offer'));
    return (freeHours: asInt(result['freeHours']), percentOff: asInt(result['percentOff']));
  }

  /// The customer's usable voucher codes, as on the website's Payments page.
  Future<List<Voucher>> vouchers() async {
    final rows = await session.client
        .from('promo_codes')
        .select('code, discount_value, uses_count, max_uses, kind, valid_until, is_active')
        .eq('owner_user_id', _uid)
        .eq('is_active', true)
        .order('created_at', ascending: false);
    final now = DateTime.now();
    return asMaps(rows)
        .where((row) => row['max_uses'] == null || asInt(row['uses_count']) < asInt(row['max_uses']))
        .where((row) {
          final until = DateTime.tryParse(asStr(row['valid_until']) ?? '');
          return until == null || until.isAfter(now);
        })
        .map(Voucher.fromRow)
        .toList();
  }

  // -------------------------------------------------------------------------
  // Mundoria Mag
  // -------------------------------------------------------------------------

  /// Latest published Mag articles, straight from the website's blog table.
  Future<List<MagPost>> magPosts({int limit = 6}) async {
    final rows = await session.client
        .from('blog_posts')
        .select('title, slug, excerpt, category, cover_url')
        .eq('published', true)
        .order('published_at', ascending: false)
        .limit(limit);
    return asMaps(rows).map(MagPost.fromRow).where((post) => post.title.isNotEmpty && post.slug.isNotEmpty).toList();
  }

  /// Published customer Help Centre articles, in the website's order.
  Future<List<HelpArticle>> helpArticles() async {
    final rows = await session.client
        .from('help_articles')
        .select('title, slug, summary, body, topic, sort_order, collection:help_collections!inner(audience, sort_order)')
        .eq('published', true)
        .inFilter('collection.audience', ['customers', 'both'])
        .order('sort_order', ascending: true);
    final list = asMaps(rows);
    list.sort((a, b) {
      final byCollection = asInt(asMap(a['collection'])['sort_order']).compareTo(asInt(asMap(b['collection'])['sort_order']));
      return byCollection != 0 ? byCollection : asInt(a['sort_order']).compareTo(asInt(b['sort_order']));
    });
    return list.map(HelpArticle.fromRow).where((a) => a.title.isNotEmpty).toList();
  }

  /// Null when the account can be deleted now, otherwise the reason it can't.
  Future<String?> accountDeletionBlocker() async {
    final result = asMap(await api.get('/api/account/delete'));
    if (result['allowed'] == true) return null;
    return '${result['reason'] ?? 'Your account can’t be deleted right now.'}';
  }

  /// Erases the customer's personal details on the server, then signs out here.
  Future<void> deleteAccount(String confirmation) async {
    await api.post('/api/account/delete', {'confirm': confirmation});
    await session.signOut();
  }

  Future<Map<String, dynamic>> quote(Map<String, dynamic> draft) async =>
      asMap(await api.post('/api/bookings/payment-intent?quote=1', draft));

  /// Saves the card (or reuses a saved one) and creates the booking.
  Future<Map<String, dynamic>> book(Map<String, dynamic> draft, {String? paymentMethodId}) async {
    final intent = asMap(await api.post('/api/bookings/payment-intent', {
      ...draft,
      if (paymentMethodId != null) 'paymentMethodId': paymentMethodId,
    }));
    final setupIntentId = asStr(intent['setupIntentId']);
    if (intent['confirmed'] != true) {
      final secret = asStr(intent['clientSecret']);
      if (secret == null || setupIntentId == null) {
        throw MundoriaApiException('Payment could not be started.');
      }
      await confirmSetupIntent(clientSecret: secret);
    }
    return asMap(await api.post('/api/bookings', {...draft, 'setupIntentId': setupIntentId}));
  }

  Future<List<SavedCard>> savedCards() async {
    final body = asMap(await api.get('/api/stripe/payment-methods'));
    return asMaps(body['paymentMethods']).map(SavedCard.fromJson).toList();
  }

  Future<String?> cardPortalUrl() async => asStr(asMap(await api.post('/api/stripe/customer-portal'))['url']);

  Future<List<CleanerBrief>> previousCleaners() async {
    final rows = await session.client
        .from('bookings')
        .select('cleaner_id,scheduled_date')
        .eq('customer_id', _uid)
        .eq('status', 'completed')
        .not('cleaner_id', 'is', null)
        .order('scheduled_date', ascending: false)
        .limit(20);
    final ids = <String>[];
    for (final row in rows) {
      final id = row['cleaner_id'] as String;
      if (!ids.contains(id)) ids.add(id);
    }
    if (ids.isEmpty) return const [];
    final people = await session.client
        .from('cleaner_public_profiles')
        .select('id,full_name,avatar_url,rating,total_jobs')
        .inFilter('id', ids);
    return [
      for (final id in ids)
        for (final person in people)
          if (person['id'] == id)
            CleanerBrief(
              id: id,
              name: shortName('${person['full_name'] ?? ''}'),
              avatarUrl: asStr(person['avatar_url']),
              rating: asDoubleOrNull(person['rating']),
              completedCleans: rows.where((row) => row['cleaner_id'] == id).length,
            ),
    ];
  }

  // -------------------------------------------------------------------------
  // People
  // -------------------------------------------------------------------------

  Future<Map<String, dynamic>> cleanerProfile(String id) async => asMap(await api.get('/api/cleaners/$id'));

  Future<List<CleanerBrief>> favourites() async {
    final body = asMap(await api.get('/api/favourites'));
    return asMaps(body['favourites']).map((row) => CleanerBrief.fromJson({...row, 'favourite': true})).toList();
  }

  Future<void> setFavourite(String cleanerId, bool on) =>
      on ? api.post('/api/favourites', {'cleanerId': cleanerId}) : api.delete('/api/favourites?cleanerId=$cleanerId');

  // -------------------------------------------------------------------------
  // Notifications
  // -------------------------------------------------------------------------

  Future<(List<AppNotification>, int)> notifications() async {
    final body = asMap(await api.get('/api/notifications'));
    return (asMaps(body['notifications']).map(AppNotification.fromJson).toList(), asInt(body['unread']));
  }

  Future<void> markRead({List<String>? ids}) =>
      api.patch('/api/notifications', ids == null ? {'all': true} : {'ids': ids});

  // -------------------------------------------------------------------------
  // Issues & support
  // -------------------------------------------------------------------------

  Future<String?> reportIssue({
    required String bookingId,
    required String optionKey,
    required List<String> path,
    required String description,
    required List<String> photos,
    String? resolution,
  }) async {
    final body = asMap(await api.post('/api/disputes', {
      'booking_id': bookingId,
      'selected_option_key': optionKey,
      'category_path': path,
      'description': description,
      'evidence_urls': photos,
      if (resolution != null) 'preferred_resolution': resolution,
    }));
    return asStr(body['id']);
  }

  Future<List<SupportCase>> cases({String? bookingId}) async {
    final body = asMap(await api.get('/api/disputes${bookingId == null ? '' : '?bookingId=$bookingId'}'));
    return asMaps(body['cases']).map(SupportCase.new).toList();
  }

  Future<SupportCase> caseById(String id) async =>
      SupportCase(asMap(asMap(await api.get('/api/disputes/$id'))['case']));

  Future<SupportCase> replyToCase(String id, String reply) async =>
      SupportCase(asMap(asMap(await api.patch('/api/disputes/$id', {'reply': reply}))['case']));

  Future<SupportCase> answerOffer(String id, bool accept) async =>
      SupportCase(asMap(asMap(await api.patch('/api/disputes/$id', {'offer': accept ? 'accept' : 'decline'}))['case']));

  Future<List<Map<String, dynamic>>> supportConversations() async =>
      asMaps(asMap(await api.get('/api/support/conversations'))['conversations']);

  Future<Map<String, dynamic>> supportThread(String id) async => asMap(await api.get('/api/support/conversations/$id'));

  Future<void> sendSupport(String? conversationId, String content) => conversationId == null
      ? api.post('/api/support/conversations', {'content': content})
      : api.post('/api/support/conversations/$conversationId', {'content': content});

  // -------------------------------------------------------------------------
  // Media
  // -------------------------------------------------------------------------

  /// Uploads to the public message-media bucket under the user's folder.
  Future<String> uploadMedia(PickedMedia media, String prefix) => uploadBytes(
        client: session.client,
        bucket: 'message-media',
        path: '$_uid/$prefix-${DateTime.now().millisecondsSinceEpoch}-${media.name}',
        bytes: media.bytes,
        mime: media.mime,
        publicUrl: true,
      );
}
