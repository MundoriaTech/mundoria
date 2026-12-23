import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/catalog.dart';
import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../shell.dart';
import '../ui/address_search.dart';
import '../ui/calendar.dart';
import '../ui/widgets.dart';
import 'account.dart';
import 'auth.dart';
import 'booking_detail.dart';
import 'contact.dart';

/// Everything the customer has chosen so far.
class BookingDraft {
  BookingDraft(this.service);

  ServiceOption service;
  String propertyType = 'house';
  String? addressId;
  String line1 = '';
  String? line2;
  String postcode = '';
  String city = '';
  double? lat;
  double? lon;

  /// "Home" / "Work" tag for a new address (signed in, as on the website).
  String label = '';
  int bedrooms = 1;
  int bathrooms = 1;
  int officeAreas = 1;
  String officeSize = 'medium';
  final Set<String> extras = {};
  final Set<String> supplies = {};
  bool? hasPets;

  /// Recovery services only (same as the website's "Recovery preferences").
  final Set<String> priorityAreas = {};
  String? propertyCondition;
  String petTypes = '';
  double? hours;
  String? pattern;
  DateTime? date;
  final List<String> times = [];
  String? preferredCleanerId;
  String note = '';
  String promo = '';

  /// Set from the server: this customer has the first-visit free hour.
  bool freeHourLead = false;

  bool get repeats => pattern != null && pattern != 'one_off';

  /// The free hour can apply to this service (regular home cleaning).
  bool get freeHourService => service.category == 'residential' && service.schedule != ServiceSchedule.once;

  double get recommendedHours {
    if (service.isCommercial) {
      final perArea = switch (officeSize) { 'small' => 0.5, 'large' => 1.25, _ => 0.75 };
      return _round(service.hours.clamp(2, 12) + (officeAreas - 1) * perArea);
    }
    // Same formula as estimateDuration in lib/customer/services.ts.
    final standardTime = switch (service.standard) {
      'comprehensive' => 1.5,
      'enhanced' => 0.75,
      _ => 0.0,
    };
    final extraTime = extras.fold<double>(0, (sum, id) => sum + (extraTaskHours[id] ?? 0.25));
    final roomTime = (bedrooms > 1 ? bedrooms - 1 : 0) * 0.55 + (bathrooms > 1 ? bathrooms - 1 : 0) * 0.36;
    final hours = service.hours + standardTime + extraTime + roomTime;
    return nearestDurationOption(hours < 2 ? 2.0 : hours);
  }

  static double _round(num value) => (value * 2).round() / 2;

  Map<String, dynamic> toJson() {
    final petList = petTypes.split(',').map((p) => p.trim()).where((p) => p.isNotEmpty).toList();
    return {
      'addressId': addressId,
      'cleaningStandard': service.standard,
      'isRecurring': repeats,
      // Only when a cleaner was actually picked, the same as the website.
      'preferSameCleaner': preferredCleanerId != null,
      'preferredCleanerId': preferredCleanerId,
      'promoCode': promo.trim(),
      'propertyCondition': service.category == 'recovery' ? propertyCondition : null,
      'recurrencePattern': repeats ? pattern : null,
      'customRecurrenceDates': <String>[],
      'scheduledDate': date == null ? '' : isoDate(date!),
      'scheduledTime': times.isEmpty ? '' : times.first,
      'alternateTimes': times.skip(1).take(6).toList(),
      'estimatedDurationHours': hours ?? recommendedHours,
      'numBedrooms': service.isCommercial ? null : bedrooms,
      'numBathrooms': service.isCommercial ? null : bathrooms,
      'selectedAddOns': [...extras, ...supplies],
      'serviceCategory': service.category,
      'serviceType': service.value,
      'specialAttentionAreas': service.category == 'recovery' ? priorityAreas.toList() : <String>[],
      'specialInstructions': note.trim(),
      'keysPolicy': null,
      'hasPets': hasPets,
      'petTypes': hasPets == true ? petList : <String>[],
      if (service.isCommercial)
        'officeSpaces': [
          {'quantity': officeAreas, 'size': officeSize, 'spaceType': 'office_work_area'},
        ],
    };
  }
}

/// The Figma booking pages: property (address, rooms, extras, duration,
/// supplies), then the website's recovery preferences, the appointment
/// (date, arrival times, frequency, pets), a familiar cleaner on rebooks,
/// the note, and review.
enum _Step { property, preferences, appointment, cleaner, note, review }

class BookingFlow extends StatefulWidget {
  const BookingFlow({super.key, required this.repo, required this.service, this.prefill});

  final CustomerRepo repo;
  final ServiceOption service;
  final void Function(BookingDraft draft)? prefill;

  @override
  State<BookingFlow> createState() => _BookingFlowState();
}

class _BookingFlowState extends State<BookingFlow> {
  late final BookingDraft draft = BookingDraft(widget.service);
  List<Map<String, dynamic>> _addresses = const [];
  List<CleanerBrief> _cleaners = const [];
  int _index = 0;

  @override
  void initState() {
    super.initState();
    if (widget.service.schedule == ServiceSchedule.required) draft.pattern = 'fortnightly';
    if (widget.service.schedule == ServiceSchedule.once) draft.pattern = 'one_off';
    if (widget.service.isCommercial) draft.propertyType = 'office';
    widget.prefill?.call(draft);
    _loadSaved();
  }

  Future<void> _loadSaved() async {
    widget.repo.freeHourOfferEligible().catchError((_) => false).then((eligible) {
      if (mounted && eligible) setState(() => draft.freeHourLead = true);
    });
    if (widget.repo.session.profile == null) return;
    try {
      final results = await Future.wait([widget.repo.addresses(), widget.repo.previousCleaners()]);
      if (!mounted) return;
      setState(() {
        _addresses = results[0] as List<Map<String, dynamic>>;
        _cleaners = results[1] as List<CleanerBrief>;
        if (draft.addressId == null && draft.line1.isEmpty && _addresses.isNotEmpty) {
          final preferred = _addresses.firstWhere((a) => a['is_default'] == true, orElse: () => _addresses.first);
          _useAddress(preferred);
        }
      });
    } catch (_) {
      // The customer can still search for an address.
    }
  }

  void _useAddress(Map<String, dynamic> row) {
    draft.addressId = '${row['id']}';
    draft.line1 = '${row['address_line_1'] ?? ''}';
    draft.line2 = asStr(row['address_line_2']);
    draft.postcode = '${row['postcode'] ?? ''}';
    draft.city = '${row['city'] ?? ''}';
    draft.propertyType = '${row['property_type'] ?? draft.propertyType}';
    final beds = asInt(row['num_bedrooms']).clamp(0, 12);
    final baths = asInt(row['num_bathrooms']).clamp(0, 12);
    if (!draft.service.isCommercial) {
      draft.bedrooms = beds;
      draft.bathrooms = baths == 0 ? 1 : baths;
    }
  }

  List<_Step> get _steps => [
        _Step.property,
        if (draft.service.category == 'recovery') _Step.preferences,
        _Step.appointment,
        if (_cleaners.isNotEmpty) _Step.cleaner,
        _Step.note,
        _Step.review,
      ];

  _Step get _step => _steps[_index.clamp(0, _steps.length - 1)];

  void _next() => setState(() => _index = (_index + 1).clamp(0, _steps.length - 1));

  void _back() {
    if (_index == 0) {
      Navigator.of(context).maybePop();
    } else {
      setState(() => _index -= 1);
    }
  }

  Future<void> _close() async {
    final leave = await confirmAction(
      context,
      title: 'Leave this booking?',
      body: 'Your choices so far won’t be saved.',
      confirm: 'Leave booking',
      cancel: 'Keep booking',
    );
    if (leave && mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final step = _step;
    return PopScope(
      canPop: _index == 0,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _back();
      },
      child: Scaffold(
        appBar: AppBar(
          automaticallyImplyLeading: false,
          leading: IconButton(icon: const Icon(Icons.arrow_back_rounded, color: MC.ink), onPressed: _back),
          title: Text(_section(step)),
          actions: [IconButton(icon: const Icon(Icons.close_rounded, color: MC.ink), onPressed: _close)],
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(4),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: MS.margin),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(
                  value: (_index + 1) / _steps.length,
                  minHeight: 4,
                  backgroundColor: MC.divider,
                ),
              ),
            ),
          ),
        ),
        body: SafeArea(
          top: false,
          child: AnimatedSwitcher(
            duration: const Duration(milliseconds: 200),
            child: KeyedSubtree(key: ValueKey(step), child: _body(step)),
          ),
        ),
      ),
    );
  }

  static String _section(_Step step) => switch (step) {
        _Step.property => 'Your property',
        _Step.preferences => 'Your clean',
        _Step.appointment => 'Your appointment',
        _Step.cleaner || _Step.note || _Step.review => 'Review and book',
      };

  Widget _body(_Step step) {
    switch (step) {
      case _Step.property:
        return _PropertyStep(
          draft: draft,
          repo: widget.repo,
          saved: _addresses,
          onUseSaved: (row) => setState(() => _useAddress(row)),
          onNext: _next,
        );
      case _Step.preferences:
        return _PreferencesStep(draft: draft, onNext: _next);
      case _Step.appointment:
        return _AppointmentStep(draft: draft, onNext: _next);
      case _Step.cleaner:
        return _CleanerStep(draft: draft, cleaners: _cleaners, onNext: _next);
      case _Step.note:
        return _NoteStep(draft: draft, onNext: _next);
      case _Step.review:
        return _ReviewStep(
            draft: draft,
            repo: widget.repo,
            onEdit: (target) {
              final i = _steps.indexOf(target);
              if (i >= 0) setState(() => _index = i);
            });
    }
  }
}

/// Body + pinned Continue, the shape every step shares. [hint] explains a
/// disabled Continue.
class _StepScaffold extends StatelessWidget {
  const _StepScaffold({required this.children, required this.onNext, this.canContinue = true, this.hint});

  final List<Widget> children;
  final VoidCallback? onNext;
  final bool canContinue;
  final String? hint;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 24),
            children: children,
          ),
        ),
        Container(
          padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (!canContinue && hint != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(hint!, style: MT.bodyMuted, textAlign: TextAlign.center),
                ),
              MButton.dark('Continue', onPressed: canContinue ? onNext : null),
            ],
          ),
        ),
      ],
    );
  }
}

/// A section of a booking page: heading, subtitle and a divider above.
class _Section extends StatelessWidget {
  const _Section({required this.title, this.subtitle, required this.children, this.first = false});

  final String title;
  final String? subtitle;
  final List<Widget> children;
  final bool first;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!first) const Padding(padding: EdgeInsets.symmetric(vertical: 24), child: Divider(height: 1)),
        Text(title, style: first ? MT.screenTitle : MT.title),
        if (subtitle != null) ...[
          const SizedBox(height: 4),
          Text(subtitle!, style: MT.bodyMuted),
        ],
        const SizedBox(height: 16),
        ...children,
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Page 1 — Your property: address (as on the website), rooms, extras, how
// long, and what the cleaner should bring.
// ---------------------------------------------------------------------------

class _PropertyStep extends StatefulWidget {
  const _PropertyStep({required this.draft, required this.repo, required this.saved, required this.onUseSaved, required this.onNext});

  final BookingDraft draft;
  final CustomerRepo repo;
  final List<Map<String, dynamic>> saved;
  final ValueChanged<Map<String, dynamic>> onUseSaved;
  final VoidCallback onNext;

  @override
  State<_PropertyStep> createState() => _PropertyStepState();
}

class _PropertyStepState extends State<_PropertyStep> {
  Map<String, int> _prices = const {};
  bool _showSaved = false;

  @override
  void initState() {
    super.initState();
    widget.repo.extraPrices().then((prices) {
      if (mounted) setState(() => _prices = prices);
    }).catchError((_) {});
  }

  BookingDraft get draft => widget.draft;

  bool get _hasAddress => draft.addressId != null || (draft.line1.isNotEmpty && draft.postcode.isNotEmpty && draft.city.isNotEmpty);

  /// Paid extras show their price; the others add time to the clean.
  String _extraLabel(String id) {
    final price = _prices[id] ?? 0;
    if (price > 0) return '+${money(price)}';
    return extraTaskHours.containsKey(id) ? '+30 min' : '+15 min';
  }

  void _picked(PickedAddress? address) {
    setState(() {
      if (address == null) {
        if (draft.addressId == null) {
          draft.line1 = '';
          draft.city = '';
          draft.postcode = '';
        }
        return;
      }
      draft.addressId = null;
      draft.line1 = address.line1;
      draft.line2 = address.line2;
      draft.city = address.city;
      draft.postcode = address.postcode;
      draft.lat = address.lat;
      draft.lon = address.lon;
    });
  }

  String? get _hint {
    if (!_hasAddress) return 'Pick your address from the suggestions to continue.';
    if (draft.hours == null) return 'Choose how long you need to continue.';
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final options = extras.where((e) => e.fits(draft.service.category)).toList();
    final recommended = draft.recommendedHours;
    final chosen = draft.hours;
    final signedIn = widget.repo.session.profile != null;
    final saved = widget.saved;
    final newAddress = draft.addressId == null && _hasAddress;
    return _StepScaffold(
      onNext: widget.onNext,
      canContinue: _hint == null,
      hint: _hint,
      children: [
        _Section(
          first: true,
          title: 'Where will your cleaning take place?',
          children: [
            AddressSearch(
              lookup: widget.repo.lookupAddress,
              picked: draft.addressId == null && draft.line1.isNotEmpty
                  ? PickedAddress(line1: draft.line1, line2: draft.line2, city: draft.city, postcode: draft.postcode, lat: draft.lat, lon: draft.lon)
                  : null,
              onChanged: _picked,
            ),
            if (signedIn && newAddress) ...[
              const SizedBox(height: 8),
              const Text('Address tag (optional)', style: MT.label),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                children: [
                  for (final tag in const ['Home', 'Work'])
                    MPill(label: tag, selected: draft.label == tag, onTap: () => setState(() => draft.label = draft.label == tag ? '' : tag)),
                ],
              ),
            ],
            if (saved.isNotEmpty) ...[
              const SizedBox(height: 16),
              if (saved.length > 1)
                InkWell(
                  onTap: () => setState(() => _showSaved = !_showSaved),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            _showSaved ? 'My saved addresses' : 'View my saved addresses',
                            style: MT.body.copyWith(color: MC.purple, fontWeight: FontWeight.w600),
                          ),
                        ),
                        Text('${saved.length} places', style: MT.bodyMuted),
                        Icon(_showSaved ? Icons.expand_less_rounded : Icons.expand_more_rounded, color: MC.purple),
                      ],
                    ),
                  ),
                )
              else
                const Padding(padding: EdgeInsets.only(bottom: 8), child: Text('My saved address', style: MT.label)),
              if (saved.length == 1 || _showSaved)
                for (final row in saved)
                  MOptionCard(
                    leading: const Icon(Icons.place_outlined, color: MC.purple),
                    title: [asStr(row['label']) ?? 'Saved address', if (row['is_default'] == true) 'Default'].join(' · '),
                    subtitle: [row['address_line_1'], row['city'], row['postcode']].where((p) => p != null && '$p'.trim().isNotEmpty).join(', '),
                    selected: draft.addressId == '${row['id']}',
                    onTap: () => widget.onUseSaved(row),
                  ),
            ],
          ],
        ),
        if (draft.service.isCommercial)
          _Section(
            title: 'Tell us about the space.',
            subtitle: 'We’ll recommend the right cleaning time.',
            children: [
              MCounter(
                  label: 'Work areas',
                  icon: Icons.desk_outlined,
                  value: draft.officeAreas,
                  min: 1,
                  max: 50,
                  onChanged: (v) => setState(() => draft.officeAreas = v)),
              const SizedBox(height: 8),
              const Text('Size of each area', style: MT.label),
              const SizedBox(height: 8),
              for (final (value, label) in const [
                ('small', 'Small (up to 5 desks)'),
                ('medium', 'Medium (6–15 desks)'),
                ('large', 'Large (16+ desks)'),
                ('not_sure', 'Not sure')
              ])
                MOptionCard(title: label, selected: draft.officeSize == value, onTap: () => setState(() => draft.officeSize = value)),
            ],
          )
        else
          _Section(
            title: 'Tell us about the rooms.',
            subtitle: 'We’ll recommend the right cleaning time.',
            children: [
              MCounter(label: 'Bedrooms', icon: Icons.bed_outlined, value: draft.bedrooms, min: 0, onChanged: (v) => setState(() => draft.bedrooms = v)),
              MCounter(label: 'Bathrooms', icon: Icons.bathtub_outlined, value: draft.bathrooms, min: 1, onChanged: (v) => setState(() => draft.bathrooms = v)),
            ],
          ),
        if (options.isNotEmpty)
          _Section(
            title: 'Anything extra?',
            subtitle: 'Add any extra tasks you’d like included.',
            children: [
              MArtGrid(
                aspect: 0.9,
                children: [
                  for (final option in options)
                    MArtTile(
                      photo: option.art,
                      label: option.label,
                      subtitle: _extraLabel(option.id),
                      selected: draft.extras.contains(option.id),
                      onTap: () => setState(() {
                        draft.extras.contains(option.id) ? draft.extras.remove(option.id) : draft.extras.add(option.id);
                      }),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              const MInfoBox(text: 'Extras without a price add time to your clean, charged at your hourly cleaning rate.'),
            ],
          ),
        _Section(
          title: 'How long?',
          subtitle: 'Choose the time you need for your clean.',
          children: [
            // Like the website, only the customer's tap picks a length: the
            // recommendation is marked but never preselected.
            MDurationGrid(
              options: durationOptions,
              selected: chosen,
              recommended: recommended,
              onChanged: (value) => setState(() => draft.hours = value),
            ),
            const SizedBox(height: 16),
            MInfoBox(text: _recommendation(recommended)),
            if (chosen != null && draft.freeHourLead && draft.freeHourService)
              MInfoBox(
                tone: MInfoTone.success,
                icon: Icons.card_giftcard_rounded,
                title: chosen >= 2 && chosen <= 11 ? '1 hour free on your first visit' : 'Book 2–11 hours for a free hour',
                text:
                    'Book a regular clean of 2 hours or more and your cleaner stays an extra hour on your first visit, free. You pay for the hours you choose.',
              ),
            if (chosen != null && chosen < recommended)
              const MInfoBox(
                tone: MInfoTone.warning,
                icon: Icons.schedule_rounded,
                text: 'This is less than we recommend. Your cleaner will focus on your priorities within the booked time.',
              ),
          ],
        ),
        _Section(
          title: 'What should we bring?',
          subtitle: 'Choose what you’d like your cleaner to bring.',
          children: [
            for (final option in supplies)
              _SupplyCard(
                option: option,
                selected: draft.supplies.contains(option.id),
                onTap: () => setState(() {
                  draft.supplies.contains(option.id) ? draft.supplies.remove(option.id) : draft.supplies.add(option.id);
                }),
              ),
            const MInfoBox(text: 'Already have everything at home? You can leave both options unselected.'),
          ],
        ),
      ],
    );
  }

  String _recommendation(double hours) {
    final about = 'about ${hoursLabel(hours)}';
    if (draft.service.isCommercial) {
      return 'Recommended for ${draft.officeAreas} work area${draft.officeAreas == 1 ? '' : 's'} ($about).';
    }
    final beds = '${draft.bedrooms} bedroom${draft.bedrooms == 1 ? '' : 's'}';
    final baths = '${draft.bathrooms} bathroom${draft.bathrooms == 1 ? '' : 's'}';
    final count = draft.extras.length;
    final extrasText = count == 0 ? '' : ' and $count extra${count == 1 ? '' : 's'}';
    return 'Recommended for $beds, $baths$extrasText ($about). Allow more time if your home needs extra attention.';
  }
}

/// Figma "What should we bring?" card: photo, title, note and an info button.
class _SupplyCard extends StatelessWidget {
  const _SupplyCard({required this.option, required this.selected, required this.onTap});

  final ExtraOption option;
  final bool selected;
  final VoidCallback onTap;

  static const _notes = {
    'cleaning_products': (
      'Your cleaner brings the Mundoria product kit.',
      'This covers cleaning products only. It doesn’t include equipment such as a vacuum, mop or bucket.\n\n'
          'If you choose cleaning products without equipment, please make sure suitable cleaning equipment is available at the property. '
          'The kit is charged per hour of your clean.',
    ),
    'cleaning_equipment': (
      'Your cleaner brings the Mundoria equipment kit.',
      'This covers cleaning equipment only, such as a vacuum, mop, bucket and other standard tools. It doesn’t include cleaning products.\n\n'
          'If you want your cleaner to bring both, select Cleaning products and Cleaning equipment. The kit is charged per hour of your clean.',
    ),
  };

  @override
  Widget build(BuildContext context) {
    final (note, detail) = _notes[option.id] ?? ('', '');
    return Padding(
      padding: const EdgeInsets.only(bottom: MS.gap),
      child: Semantics(
        selected: selected,
        button: true,
        child: Material(
          color: selected ? Colors.white : MC.cardTint,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.card), side: selectionSide(selected)),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  Photo(option.art, width: 88, height: 72),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(option.label, style: MT.cardTitle),
                        if (note.isNotEmpty) Text(note, style: MT.bodyMuted),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: 'About ${option.label.toLowerCase()}',
                    icon: const Icon(Icons.info_outline_rounded, color: MC.purple),
                    onPressed: () => showModalBottomSheet<void>(
                      context: context,
                      builder: (context) => Padding(
                        padding: const EdgeInsets.fromLTRB(MS.margin, 0, MS.margin, MS.margin),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(option.label, style: MT.sectionTitle),
                            const SizedBox(height: 8),
                            Text(detail, style: MT.body),
                            const SizedBox(height: 16),
                            MButton('Got it', onPressed: () => Navigator.of(context).pop()),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Recovery preferences (website step for pregnancy, hospital discharge and
// bereavement support). At least one priority area, as on the website.
// ---------------------------------------------------------------------------

class _PreferencesStep extends StatefulWidget {
  const _PreferencesStep({required this.draft, required this.onNext});

  final BookingDraft draft;
  final VoidCallback onNext;

  @override
  State<_PreferencesStep> createState() => _PreferencesStepState();
}

class _PreferencesStepState extends State<_PreferencesStep> {
  static const _areas = ['Kitchen', 'Bathrooms', 'Bedrooms', 'Living areas', 'Hallways / access', 'Laundry area'];
  static const _access = [
    ('maintained', 'Easy to get in and move around'),
    ('extra_attention', 'Please take extra care moving around'),
    ('neglected', 'The home needs a bigger first clean'),
  ];

  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    return _StepScaffold(
      onNext: widget.onNext,
      canContinue: draft.priorityAreas.isNotEmpty,
      hint: 'Choose at least one priority area to continue.',
      children: [
        const MHeading(
          'Recovery preferences',
          subtitle: 'Tell us what matters most for this visit. This is cleaning support, not healthcare.',
        ),
        const MSectionTitle('Priority areas', top: 0, trailing: Text('Choose at least one', style: MT.caption)),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final area in _areas)
              MPill(
                label: area,
                selected: draft.priorityAreas.contains(area),
                onTap: () => setState(() => draft.priorityAreas.contains(area) ? draft.priorityAreas.remove(area) : draft.priorityAreas.add(area)),
              ),
          ],
        ),
        const MSectionTitle('Getting into the home', trailing: Text('Optional', style: MT.caption)),
        const Text('Tell us if the cleaner needs to take extra care moving around, or if this first visit needs more time.', style: MT.bodyMuted),
        const SizedBox(height: 12),
        for (final (value, label) in _access)
          MOptionCard(
            title: label,
            selected: draft.propertyCondition == value,
            onTap: () => setState(() => draft.propertyCondition = draft.propertyCondition == value ? null : value),
          ),
        const MInfoBox(text: 'You can add products, fragrance and other notes for your cleaner in a later step.'),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Page 2 — Your appointment: when suits you, how often, pets.
// ---------------------------------------------------------------------------

class _AppointmentStep extends StatefulWidget {
  const _AppointmentStep({required this.draft, required this.onNext});

  final BookingDraft draft;
  final VoidCallback onNext;

  @override
  State<_AppointmentStep> createState() => _AppointmentStepState();
}

class _AppointmentStepState extends State<_AppointmentStep> {
  late final _types = TextEditingController(text: widget.draft.petTypes);

  @override
  void dispose() {
    _types.dispose();
    super.dispose();
  }

  BookingDraft get draft => widget.draft;

  bool get _asksFrequency => draft.service.schedule != ServiceSchedule.once;

  bool get _asksPets => !draft.service.isCommercial;

  String? get _hint {
    if (draft.date == null || draft.times.isEmpty) return 'Choose a date and at least one arrival time to continue.';
    if (_asksFrequency && draft.pattern == null) return 'Choose how often to continue.';
    if (_asksPets && draft.hasPets == null) return 'Tell us about pets to continue.';
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final hours = draft.hours ?? draft.recommendedHours;
    final allowOnce = draft.service.schedule == ServiceSchedule.either;
    return _StepScaffold(
      onNext: () {
        draft.petTypes = _types.text;
        widget.onNext();
      },
      canContinue: _hint == null,
      hint: _hint,
      children: [
        _Section(
          first: true,
          title: 'When suits you?',
          subtitle: 'Choose your preferred date and arrival times.',
          children: [
            ArrivalPicker(
              date: draft.date,
              times: draft.times,
              hours: hours,
              onDate: (date) => setState(() {
                draft.date = date;
                draft.times.removeWhere((t) => !slotAllowed(date, t, hours: hours));
              }),
              onToggleTime: (time) => setState(() {
                if (draft.times.contains(time)) {
                  draft.times.remove(time);
                } else if (draft.times.length < 7) {
                  draft.times.add(time);
                }
              }),
            ),
          ],
        ),
        if (_asksFrequency)
          _Section(
            title: 'How often?',
            subtitle: 'Choose a routine that works for you.',
            children: [
              // One-off first, as on the website (only where it allows one).
              if (allowOnce)
                MOptionCard(
                  title: 'One-off',
                  subtitle: 'Just this once',
                  selected: draft.pattern == 'one_off',
                  onTap: () => setState(() => draft.pattern = 'one_off'),
                ),
              for (final option in frequencies)
                MOptionCard(
                  title: option.label,
                  subtitle: option.subtitle,
                  selected: draft.pattern == option.value,
                  onTap: () => setState(() => draft.pattern = option.value),
                ),
              const MInfoBox(text: 'You can skip, pause or change your routine at any time from Manage booking.'),
            ],
          ),
        if (_asksPets)
          _Section(
            title: 'Do you have any pets?',
            subtitle: 'This helps us find the right cleaner for your home.',
            children: [
              Row(
                children: [
                  Expanded(child: _PetChoice(pets: true, selected: draft.hasPets == true, onTap: () => setState(() => draft.hasPets = true))),
                  const SizedBox(width: MS.gap),
                  Expanded(child: _PetChoice(pets: false, selected: draft.hasPets == false, onTap: () => setState(() => draft.hasPets = false))),
                ],
              ),
              if (draft.hasPets == true) ...[
                const SizedBox(height: 16),
                MTextField(controller: _types, label: 'Which pets?', hint: 'E.g. dog, cat'),
              ],
            ],
          ),
      ],
    );
  }
}

/// Figma pets card: an orange paw ("Yes, pets") or a crossed-out paw.
class _PetChoice extends StatelessWidget {
  const _PetChoice({required this.pets, required this.selected, required this.onTap});

  final bool pets;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    const paw = Icon(Icons.pets_rounded, size: 44, color: Color(0xFFE59C45));
    return Semantics(
      selected: selected,
      button: true,
      child: Material(
        color: selected ? Colors.white : MC.cardTint,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.card), side: selectionSide(selected)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 18, horizontal: 8),
            child: Column(
              children: [
                SizedBox(
                  height: 48,
                  width: 48,
                  child: pets
                      ? paw
                      : Stack(
                          alignment: Alignment.center,
                          children: [
                            paw,
                            Transform.rotate(
                              angle: 0.8,
                              child: Container(width: 4, height: 54, decoration: BoxDecoration(color: MC.ink, borderRadius: BorderRadius.circular(2))),
                            ),
                          ],
                        ),
                ),
                const SizedBox(height: 10),
                Text(pets ? 'Yes, pets' : 'No pets', style: MT.body.copyWith(color: MC.ink, fontWeight: FontWeight.w500)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// A familiar face? (rebooks with a previous cleaner)
// ---------------------------------------------------------------------------

class _CleanerStep extends StatefulWidget {
  const _CleanerStep({required this.draft, required this.cleaners, required this.onNext});

  final BookingDraft draft;
  final List<CleanerBrief> cleaners;
  final VoidCallback onNext;

  @override
  State<_CleanerStep> createState() => _CleanerStepState();
}

class _CleanerStepState extends State<_CleanerStep> {
  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    return _StepScaffold(
      onNext: widget.onNext,
      children: [
        const MHeading('A familiar face?', subtitle: 'Book someone you already know or let us find someone new.'),
        for (final cleaner in widget.cleaners.take(3))
          MOptionCard(
            leading: MAvatar(name: cleaner.name, url: cleaner.avatarUrl),
            title: 'Request ${cleaner.first} again',
            subtitle:
                '${cleaner.rating == null || cleaner.rating == 0 ? 'New' : cleaner.rating!.toStringAsFixed(1)} ★ · ${cleaner.completedCleans} completed clean${cleaner.completedCleans == 1 ? '' : 's'}',
            selected: draft.preferredCleanerId == cleaner.id,
            onTap: () => setState(() => draft.preferredCleanerId = cleaner.id),
          ),
        MOptionCard(
          leading: Container(
            width: 44,
            height: 44,
            decoration: const BoxDecoration(color: MC.selection, shape: BoxShape.circle),
            child: const Icon(Icons.person_search_outlined, color: MC.purple),
          ),
          title: 'Match someone new',
          subtitle: 'We’ll find a suitable cleaner for you.',
          selected: draft.preferredCleanerId == null,
          onTap: () => setState(() => draft.preferredCleanerId = null),
        ),
        const SizedBox(height: 4),
        const MInfoBox(text: 'We’ll try your preferred cleaner first. If they’re unavailable, we’ll find someone else.'),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Page 3 — Anything we should know?
// ---------------------------------------------------------------------------

class _NoteStep extends StatefulWidget {
  const _NoteStep({required this.draft, required this.onNext});

  final BookingDraft draft;
  final VoidCallback onNext;

  @override
  State<_NoteStep> createState() => _NoteStepState();
}

class _NoteStepState extends State<_NoteStep> {
  late final _note = TextEditingController(text: widget.draft.note);

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return _StepScaffold(
      onNext: () {
        widget.draft.note = _note.text;
        widget.onNext();
      },
      children: [
        const MHeading('Anything we should know?', subtitle: 'A little extra information can help us prepare for your clean.'),
        MNoteField(
          controller: _note,
          label: 'Note for your cleaner (optional)',
          hint: 'Tell us about any special requirements or preferences…',
          maxLength: 2000,
        ),
        const MInfoBox(
          icon: Icons.auto_awesome_outlined,
          title: 'Make it personal',
          text: 'For example, a preference for fragrance-free products or anything that needs special care.',
        ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 12 — Ready to book?
// ---------------------------------------------------------------------------

class _ReviewStep extends StatefulWidget {
  const _ReviewStep({required this.draft, required this.repo, required this.onEdit});

  final BookingDraft draft;
  final CustomerRepo repo;
  final ValueChanged<_Step> onEdit;

  @override
  State<_ReviewStep> createState() => _ReviewStepState();
}

class _ReviewStepState extends State<_ReviewStep> {
  List<SavedCard> _cards = const [];
  String? _method; // card id, 'new' or 'wallet'
  bool _details = false;
  int? _total;
  int _discount = 0;
  int _setupFee = 0;
  int? _following;
  int _setupFeePerHour = 375;
  int _offerHours = 0;
  double? _firstVisitHours;
  // 2-hour regular cleans: the promotion is on the second visit.
  bool _offerOnSecond = false;
  int? _secondAmount;
  int _secondDiscount = 0;
  int _secondFreeHours = 0;
  String? _quoteError;
  bool _busy = false;
  String? _error;
  bool _prepared = false;

  MundoriaSession get _session => widget.repo.session;

  @override
  void initState() {
    super.initState();
    // Booking can be built signed out; the price and payment need an account.
    _session.addListener(_signedIn);
    if (_session.profile != null) {
      _prepared = true;
      _prepare();
    }
  }

  @override
  void dispose() {
    _session.removeListener(_signedIn);
    super.dispose();
  }

  /// Rebuild on sign-in and profile changes; load cards and price once.
  void _signedIn() {
    if (!mounted) return;
    setState(() {});
    if (_prepared || _session.profile == null) return;
    _prepared = true;
    _prepare();
  }

  Widget _signInGate(BuildContext context, double hours) {
    final draft = widget.draft;
    return ListView(
      padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 24),
      children: [
        const MHeading('Almost there.', subtitle: 'Sign in or create an account to see your price and book.'),
        MCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(draft.service.label, style: MT.cardTitle),
              Text('${frequencyLabel(draft.pattern)} · ${hoursLabel(hours)}', style: MT.caption),
              if (draft.date != null) Text('${longDate(isoDate(draft.date!))} · ${draft.times.join(' or ')}', style: MT.caption),
            ],
          ),
        ),
        const SizedBox(height: 8),
        const MInfoBox(text: 'Your booking is kept while you sign in.'),
        MButton(
          'Sign in to book',
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(builder: (_) => SignInScreen(session: _session)),
          ),
        ),
        const SizedBox(height: 8),
        MButton.secondary(
          'Create an account',
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(builder: (_) => CreateAccountScreen(session: _session)),
          ),
        ),
      ],
    );
  }

  Future<void> _prepare() async {
    try {
      await _ensureAddress();
      await Future.wait([_loadCards(), _quote()]);
    } on MundoriaApiException catch (error) {
      if (mounted) setState(() => _quoteError = error.message);
    } catch (error) {
      if (mounted) setState(() => _quoteError = '$error');
    }
  }

  /// Saves a new address the way the website does (formatted line 1, line 2
  /// and the map position from the picked suggestion).
  Future<void> _ensureAddress() async {
    final draft = widget.draft;
    if (draft.addressId != null) return;
    draft.addressId = await widget.repo.saveAddress({
      'address_line_1': draft.line1,
      'address_line_2': draft.line2,
      'city': draft.city,
      'postcode': draft.postcode,
      'latitude': draft.lat,
      'longitude': draft.lon,
      if (draft.label.isNotEmpty) 'label': draft.label,
      if (draft.service.isCommercial) 'property_type': 'office',
      if (!draft.service.isCommercial) 'num_bedrooms': draft.bedrooms,
      if (!draft.service.isCommercial) 'num_bathrooms': draft.bathrooms,
    });
  }

  Future<void> _loadCards() async {
    try {
      final cards = await widget.repo.savedCards();
      if (!mounted) return;
      setState(() {
        _cards = cards;
        _method ??= cards.isEmpty ? 'new' : cards.first.id;
      });
    } catch (_) {
      if (mounted) setState(() => _method ??= 'new');
    }
  }

  Future<void> _quote() async {
    final quote = await widget.repo.quote(widget.draft.toJson());
    if (!mounted) return;
    setState(() {
      _total = asInt(quote['amount']);
      _discount = asInt(quote['discount']);
      _setupFee = asInt(quote['setupFeePence']);
      _following = quote['followingAmount'] == null ? null : asInt(quote['followingAmount']);
      _setupFeePerHour = asInt(quote['setupFeePerHourPence']) > 0 ? asInt(quote['setupFeePerHourPence']) : 375;
      _offerHours = asInt(quote['offerFreeHours']);
      final visit = quote['firstVisitHours'];
      _firstVisitHours = visit is num ? visit.toDouble() : null;
      _offerOnSecond = quote['offerOnSecondVisit'] == true;
      _secondAmount = quote['secondVisitAmount'] == null ? null : asInt(quote['secondVisitAmount']);
      _secondDiscount = asInt(quote['secondVisitDiscount']);
      _secondFreeHours = asInt(quote['secondVisitFreeHours']);
      _quoteError = null;
    });
  }

  Future<void> _promo() async {
    final controller = TextEditingController(text: widget.draft.promo);
    final code = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (context) => Padding(
        padding: EdgeInsets.fromLTRB(MS.margin, 0, MS.margin, MediaQuery.of(context).viewInsets.bottom + MS.margin),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Add a promo code', style: MT.sectionTitle),
            const SizedBox(height: 16),
            MTextField(controller: controller, label: 'Promo code', capitalization: TextCapitalization.characters),
            MButton('Apply', onPressed: () => Navigator.of(context).pop(controller.text.trim())),
          ],
        ),
      ),
    );
    if (code == null) return;
    final previous = widget.draft.promo;
    widget.draft.promo = code;
    try {
      await _quote();
      if (mounted && code.isNotEmpty) {
        showMessage(context, _discount > 0 ? 'Code applied: ${money(_discount)} off.' : _offerOnSecond && _secondDiscount > 0 ? 'Code applied to your second clean.' : 'Code saved.');
      }
    } on MundoriaApiException catch (error) {
      widget.draft.promo = previous;
      if (mounted) showMessage(context, error.message);
    }
  }

  Future<void> _book() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await _ensureAddress();
      final useSaved = _method != null && _method != 'new' && _method != 'wallet';
      final result = await widget.repo.book(widget.draft.toJson(), paymentMethodId: useSaved ? _method : null);
      if (!mounted) return;
      final booking = asMap(result['booking']);
      final id = asStr(booking['id']) ?? asStr(result['bookingId']) ?? asStr(result['id']);
      Navigator.of(context).pushReplacement(
        MaterialPageRoute<void>(builder: (_) => BookingReceivedScreen(repo: widget.repo, bookingId: id, draft: widget.draft)),
      );
      CustomerShell.of(context)?.refreshAll();
    } on MundoriaApiException catch (error) {
      setState(() => _error = error.message);
    } catch (error) {
      if (stripeSheetClosed(error)) {
        setState(() => _error = 'The card step was closed. Your booking hasn’t been made.');
      } else if (mounted) {
        // The request may or may not have reached us ("12C — Booking error").
        Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => BookingErrorScreen(repo: widget.repo)));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    final hours = draft.hours ?? draft.recommendedHours;
    if (_session.profile == null) return _signInGate(context, hours);
    if ((_session.profile!.phone ?? '').trim().isEmpty) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 24),
        children: [
          const MHeading('One more thing.', subtitle: 'Add your mobile number so your cleaner and Mundoria can reach you about this booking.'),
          MButton(
            'Add my details',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => CompleteProfileScreen(repo: widget.repo)),
            ),
          ),
        ],
      );
    }
    final addressTitle = draft.label.isNotEmpty ? draft.label : (draft.service.isCommercial ? 'Workplace' : 'Home');
    final addOnLabels = [
      for (final id in [...draft.extras, ...draft.supplies]) [...extras, ...supplies].firstWhere((e) => e.id == id).label,
    ];
    final wallet = googlePayAvailable ? 'Google Pay' : (applePayAvailable ? 'Apple Pay' : null);
    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 24),
            children: [
              const MHeading('Ready to book?', subtitle: 'Everything you need for your next clean.'),
              Row(
                children: [
                  Photo(servicePhoto(draft.service), width: 112, height: 76),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(draft.service.label, style: MT.cardTitle),
                        Text('${frequencyLabel(draft.pattern)} · ${hoursLabel(hours)}', style: MT.bodyMuted),
                      ],
                    ),
                  ),
                ],
              ),
              if (_offerOnSecond) ...[
                const SizedBox(height: 12),
                MInfoBox(
                  tone: MInfoTone.success,
                  icon: Icons.card_giftcard_rounded,
                  title: 'Your offer is on your second clean',
                  text: '${[
                    'On 2-hour regular cleans the offer',
                    if (_secondFreeHours > 0 || _secondDiscount > 0)
                      '(${[
                        if (_secondFreeHours > 0) '$_secondFreeHours hour${_secondFreeHours == 1 ? '' : 's'} free',
                        if (_secondDiscount > 0) '${money(_secondDiscount)} off',
                      ].join(' + ')})',
                    'applies to your second clean',
                    if (_secondAmount != null) 'which will be ${money(_secondAmount!)}',
                  ].join(' ')}. Your first clean is charged in full.',
                ),
              ],
              if (_offerHours > 0) ...[
                const SizedBox(height: 12),
                MInfoBox(
                  tone: MInfoTone.success,
                  icon: Icons.card_giftcard_rounded,
                  title: '$_offerHours hour free (first visit)',
                  text: 'Your first visit is ${hoursLabel(_firstVisitHours ?? hours + _offerHours)} on site and includes $_offerHours extra hour free. '
                      'You pay for the hours you chose; the cleaner stays for the extra hour.',
                ),
              ],
              const Divider(height: 28),
              MDetailRow(
                  icon: Icons.place_outlined,
                  title: addressTitle,
                  subtitle: [draft.line1, if (!draft.line1.contains(draft.city)) draft.city].join(', '),
                  onTap: () => widget.onEdit(_Step.property)),
              MDetailRow(
                icon: Icons.calendar_month_outlined,
                title: draft.date == null ? 'Choose a date' : longDate(isoDate(draft.date!)),
                subtitle: (List.of(draft.times)..sort()).join(' or '),
                onTap: () => widget.onEdit(_Step.appointment),
              ),
              InkWell(
                onTap: () => setState(() => _details = !_details),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          _details ? 'Hide booking details' : 'View full booking details',
                          style: MT.body.copyWith(color: MC.purple, fontWeight: FontWeight.w600),
                        ),
                      ),
                      Icon(_details ? Icons.expand_less_rounded : Icons.chevron_right_rounded, color: MC.ink),
                    ],
                  ),
                ),
              ),
              if (_details)
                MCard(
                  color: MC.cardTint,
                  border: false,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      MKeyValue(
                        draft.service.isCommercial ? 'Space' : 'Rooms',
                        draft.service.isCommercial
                            ? '${draft.officeAreas} work area${draft.officeAreas == 1 ? '' : 's'}'
                            : '${draft.bedrooms} bed · ${draft.bathrooms} bath',
                      ),
                      MKeyValue('Extras', addOnLabels.isEmpty ? 'None' : addOnLabels.join(', ')),
                      if (!draft.service.isCommercial)
                        MKeyValue(
                          'Pets',
                          draft.hasPets == true ? (draft.petTypes.trim().isEmpty ? 'Yes' : draft.petTypes.trim()) : 'No',
                        ),
                      MKeyValue('Note', draft.note.trim().isEmpty ? 'None' : draft.note.trim()),
                      Align(
                        alignment: Alignment.centerLeft,
                        child: MButton.text('Change details', onPressed: () => widget.onEdit(_Step.property)),
                      ),
                    ],
                  ),
                ),
              const MSectionTitle('Payment method', top: 16),
              for (final card in _cards)
                MOptionCard(
                  leading: const Icon(Icons.credit_card_rounded, color: MC.purple),
                  title: card.label,
                  subtitle: card.isDefault ? 'Saved card' : 'Expires ${card.expiry}',
                  selected: _method == card.id,
                  onTap: () => setState(() => _method = card.id),
                ),
              MOptionCard(
                leading: const Icon(Icons.add_card_outlined, color: MC.purple),
                title: 'Use a different card',
                selected: _method == 'new',
                onTap: () => setState(() => _method = 'new'),
              ),
              if (wallet != null)
                MOptionCard(
                  leading: Icon(googlePayAvailable ? Icons.account_balance_wallet_outlined : Icons.apple_rounded, color: MC.ink),
                  title: wallet,
                  subtitle: 'Choose $wallet on the next screen.',
                  selected: _method == 'wallet',
                  onTap: () => setState(() => _method = 'wallet'),
                ),
              InkWell(
                onTap: _promo,
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Row(
                    children: [
                      const Icon(Icons.confirmation_number_outlined, color: MC.purple),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          draft.promo.isEmpty ? 'Add a promo code' : 'Promo code: ${draft.promo}',
                          style: MT.body.copyWith(color: MC.plum, fontWeight: FontWeight.w500),
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded, color: MC.plum),
                    ],
                  ),
                ),
              ),
              const MCard(
                child: Column(
                  children: [
                    MDetailRow(
                        icon: Icons.verified_user_outlined,
                        title: 'Secure payment',
                        subtitle: 'We save your card now and charge after your clean.',
                        padding: EdgeInsets.symmetric(vertical: 6)),
                    MDetailRow(
                        icon: Icons.event_available_outlined, title: 'Free cancellation up to 24 hours before', padding: EdgeInsets.symmetric(vertical: 6)),
                  ],
                ),
              ),
              if (_quoteError != null) MInfoBox(text: _quoteError!, tone: MInfoTone.error),
              if (_error != null) MInfoBox(text: _error!, tone: MInfoTone.error),
            ],
          ),
        ),
        Container(
          padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 8),
          decoration: const BoxDecoration(border: Border(top: BorderSide(color: MC.divider))),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text.rich(
                      TextSpan(
                        text: _following != null ? 'First session total' : 'Booking total',
                        style: MT.cardTitle,
                        children: [
                          if (_setupFee > 0)
                            TextSpan(
                              text: ' (incl. a ${money(_setupFeePerHour)}/h setup fee)',
                              style: MT.caption,
                            ),
                        ],
                      ),
                    ),
                  ),
                  if (_discount > 0) ...[
                    Text(money((_total ?? 0) + _discount), style: MT.bodyMuted.copyWith(decoration: TextDecoration.lineThrough)),
                    const SizedBox(width: 8),
                  ],
                  Text(_total == null ? '£—.—' : money(_total), style: MT.screenTitle),
                ],
              ),
              if (_following != null && _following! > 0) ...[
                const SizedBox(height: 6),
                Row(
                  children: [
                    const Expanded(child: Text('Following sessions total', style: MT.body)),
                    Text(money(_following), style: MT.body),
                  ],
                ),
              ],
              const SizedBox(height: 12),
              MButton.dark('Book my cleaning', busy: _busy, onPressed: _total == null || _method == null ? null : _book),
              const SizedBox(height: 6),
              const Text('By booking, you agree to our Terms of Service.', style: MT.caption),
            ],
          ),
        ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 12C — Booking error
// ---------------------------------------------------------------------------

/// Shown when sending the booking failed in a way that leaves it unclear
/// whether it went through (dropped connection). Checking first avoids a
/// double booking.
class BookingErrorScreen extends StatelessWidget {
  const BookingErrorScreen({super.key, required this.repo});

  final CustomerRepo repo;

  @override
  Widget build(BuildContext context) {
    return MPage(
      title: 'Review and book',
      bottom: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          MButton('Check my bookings', onPressed: () {
            final shell = CustomerShell.of(context);
            Navigator.of(context).popUntil((route) => route.isFirst);
            shell?.goTo(2, refresh: true);
          }),
          const SizedBox(height: 8),
          MButton.secondary('Back to booking', onPressed: () => Navigator.of(context).pop()),
        ],
      ),
      children: [
        const MStatusHero(
          art: 'booking_support',
          centred: true,
          title: 'We couldn’t complete your request.',
          body: 'Please check your bookings before submitting again, in case it went through.',
        ),
        MCard(
          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ContactUsScreen(repo: repo))),
          child: const MDetailRow(
            icon: Icons.help_outline_rounded,
            title: 'Need a hand?',
            subtitle: 'Contact Mundoria support',
            padding: EdgeInsets.zero,
            trailing: Icon(Icons.chevron_right_rounded, color: MC.ink),
          ),
        ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 13 — We've got your booking!
// ---------------------------------------------------------------------------

class BookingReceivedScreen extends StatelessWidget {
  const BookingReceivedScreen({super.key, required this.repo, required this.bookingId, required this.draft});

  final CustomerRepo repo;
  final String? bookingId;
  final BookingDraft draft;

  @override
  Widget build(BuildContext context) {
    final hours = draft.hours ?? draft.recommendedHours;
    void open() => bookingId == null
        ? Navigator.of(context).pop()
        : Navigator.of(context).pushReplacement(
            MaterialPageRoute<void>(builder: (_) => BookingDetailScreen(repo: repo, bookingId: bookingId!)),
          );
    return MPage(
      showBack: false,
      onClose: () => Navigator.of(context).pop(),
      bottom: MButton.secondary('Done', onPressed: () => Navigator.of(context).pop()),
      children: [
        const SizedBox(height: 12),
        Center(
          child: Container(
            width: 72,
            height: 72,
            decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: MC.purple, width: 4)),
            child: const Icon(Icons.check_rounded, size: 44, color: MC.purple),
          ),
        ),
        const SizedBox(height: 20),
        const Text('We’ve got your booking!', textAlign: TextAlign.center, style: MT.display),
        const SizedBox(height: 10),
        const Text(
          'We’re finding the right cleaner for you. We’ll let you know as soon as someone accepts.',
          textAlign: TextAlign.center,
          style: MT.bodyMuted,
        ),
        const SizedBox(height: 28),
        MCard(
          color: MC.cardTint,
          border: false,
          radius: MS.featureCard,
          padding: const EdgeInsets.fromLTRB(18, 18, 18, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(draft.service.label, style: MT.sectionTitle),
              Text('${frequencyLabel(draft.pattern)} · ${hoursLabel(hours)}', style: MT.bodyMuted),
              const Divider(height: 24),
              MDetailRow(
                icon: Icons.place_outlined,
                title: draft.label.isNotEmpty ? draft.label : (draft.service.isCommercial ? 'Workplace' : 'Home'),
                subtitle: draft.line1,
              ),
              if (draft.date != null)
                MDetailRow(
                  icon: Icons.calendar_month_outlined,
                  title: longDate(isoDate(draft.date!)),
                  subtitle: (List.of(draft.times)..sort()).join(' or '),
                ),
              Align(
                alignment: Alignment.centerRight,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: MC.ink, foregroundColor: Colors.white, shape: const StadiumBorder()),
                  onPressed: open,
                  child: const Text('More', style: MT.action),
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
// 24 — Book again
// ---------------------------------------------------------------------------

class RebookScreen extends StatefulWidget {
  const RebookScreen({super.key, required this.repo, required this.last});

  final CustomerRepo repo;
  final BookingSummary last;

  @override
  State<RebookScreen> createState() => _RebookScreenState();
}

class _RebookScreenState extends State<RebookScreen> {
  late final Future<BookingDetail> _detail = widget.repo.detail(widget.last.id);
  bool _sameCleaner = true;

  void _start(BookingDetail detail) {
    final service = serviceFor(detail.serviceType) ?? serviceGroups.first.services.first;
    Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(
        builder: (_) => BookingFlow(
          repo: widget.repo,
          service: service,
          prefill: (draft) {
            draft.hours = detail.hours > 0 ? detail.hours : null;
            if (detail.pattern != null && service.schedule != ServiceSchedule.once) draft.pattern = detail.pattern;
            for (final addOn in detail.addOns) {
              final id = '${addOn['id']}';
              if (supplies.any((s) => s.id == id)) {
                draft.supplies.add(id);
              } else if (extras.any((e) => e.id == id)) {
                draft.extras.add(id);
              }
            }
            if (_sameCleaner) draft.preferredCleanerId = detail.cleaner?.id;
          },
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<BookingDetail>(
      future: _detail,
      builder: (context, snapshot) {
        final detail = snapshot.data;
        final cleaner = detail?.cleaner;
        return MPage(
          title: 'Book again',
          bottom: MButton('Choose a date', onPressed: detail == null ? null : () => _start(detail)),
          children: [
            const MStatusHero(art: 'rebook', title: 'Same clean, more free time.', body: 'Book your next clean without starting from scratch.'),
            if (snapshot.hasError) MErrorView(message: '${snapshot.error}'),
            if (detail == null && !snapshot.hasError) const MLoading(),
            if (detail != null) ...[
              if (cleaner != null) ...[
                const Text('A familiar face.', style: MT.sectionTitle),
                const Text('Request your previous cleaner again.', style: MT.bodyMuted),
                const SizedBox(height: 12),
                MOptionCard(
                  leading: MAvatar(name: cleaner.name, url: cleaner.avatarUrl),
                  title: 'Request ${cleaner.first} again',
                  subtitle: '${cleaner.rating?.toStringAsFixed(1) ?? 'New'} ★ · Your previous cleaner',
                  selected: _sameCleaner,
                  onTap: () => setState(() => _sameCleaner = true),
                ),
                MOptionCard(
                  title: 'Match someone new',
                  subtitle: 'Find another suitable cleaner.',
                  selected: !_sameCleaner,
                  onTap: () => setState(() => _sameCleaner = false),
                ),
              ],
              const MSectionTitle('Your usual clean'),
              MCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(detail.serviceName, style: MT.cardTitle),
                    Text('${hoursLabel(detail.hours)} · ${frequencyLabel(detail.pattern)}', style: MT.caption),
                    if (detail.addOns.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(detail.addOns.map((a) => a['label']).join(', '), style: MT.caption),
                    ],
                  ],
                ),
              ),
              if (cleaner != null && _sameCleaner) MInfoBox(text: 'We’ll request ${cleaner.first} first, subject to ${cleaner.first}’s availability.'),
            ],
          ],
        );
      },
    );
  }
}
