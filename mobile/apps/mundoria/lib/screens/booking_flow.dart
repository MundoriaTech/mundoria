import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mundoria_core/mundoria_core.dart';

import '../data/catalog.dart';
import '../data/format.dart';
import '../data/models.dart';
import '../data/repo.dart';
import '../shell.dart';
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
  String postcode = '';
  String city = '';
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
      'preferSameCleaner': true,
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

enum _Step { address, rooms, extras, supplies, pets, duration, preferences, frequency, when, cleaner, note, review }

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
    try {
      final results = await Future.wait([widget.repo.addresses(), widget.repo.previousCleaners()]);
      if (!mounted) return;
      setState(() {
        _addresses = results[0] as List<Map<String, dynamic>>;
        _cleaners = results[1] as List<CleanerBrief>;
        if (draft.addressId == null && _addresses.isNotEmpty) {
          final preferred = _addresses.firstWhere((a) => a['is_default'] == true, orElse: () => _addresses.first);
          _useAddress(preferred);
        }
      });
    } catch (_) {
      // The customer can still type an address.
    }
  }

  void _useAddress(Map<String, dynamic> row) {
    draft.addressId = '${row['id']}';
    draft.line1 = '${row['address_line_1'] ?? ''}';
    draft.postcode = '${row['postcode'] ?? ''}';
    draft.city = '${row['city'] ?? ''}';
    draft.propertyType = '${row['property_type'] ?? draft.propertyType}';
    draft.bedrooms = asInt(row['num_bedrooms']).clamp(0, 12);
    draft.bathrooms = asInt(row['num_bathrooms']).clamp(0, 12);
    if (draft.bedrooms == 0 && !draft.service.isCommercial) draft.bedrooms = 1;
    if (draft.bathrooms == 0 && !draft.service.isCommercial) draft.bathrooms = 1;
  }

  List<_Step> get _steps => [
        _Step.address,
        _Step.rooms,
        if (extras.any((e) => e.fits(draft.service.category))) _Step.extras,
        _Step.supplies,
        if (!draft.service.isCommercial) _Step.pets,
        _Step.duration,
        if (draft.service.category == 'recovery') _Step.preferences,
        if (draft.service.schedule != ServiceSchedule.once) _Step.frequency,
        _Step.when,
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

  /// Figma booking header: the section of the booking this step belongs to.
  static String _section(_Step step) => switch (step) {
        _Step.address || _Step.rooms => 'Your property',
        _Step.extras || _Step.supplies || _Step.duration || _Step.preferences => 'Your clean',
        _Step.pets || _Step.frequency || _Step.when => 'Your appointment',
        _Step.cleaner || _Step.note || _Step.review => 'Review and book',
      };

  Widget _body(_Step step) {
    switch (step) {
      case _Step.address:
        return _AddressStep(draft: draft, saved: _addresses, onUse: (row) => setState(() => _useAddress(row)), onNext: _next, repo: widget.repo);
      case _Step.rooms:
        return _RoomsStep(draft: draft, onNext: _next);
      case _Step.extras:
        return _ExtrasStep(draft: draft, repo: widget.repo, onNext: _next);
      case _Step.supplies:
        return _SuppliesStep(draft: draft, onNext: _next);
      case _Step.pets:
        return _PetsStep(draft: draft, onNext: _next);
      case _Step.duration:
        return _DurationStep(draft: draft, onNext: _next);
      case _Step.preferences:
        return _PreferencesStep(draft: draft, onNext: _next);
      case _Step.frequency:
        return _FrequencyStep(draft: draft, onNext: _next);
      case _Step.when:
        return _WhenStep(draft: draft, onNext: _next);
      case _Step.cleaner:
        return _CleanerStep(draft: draft, cleaners: _cleaners, onNext: _next);
      case _Step.note:
        return _NoteStep(draft: draft, onNext: _next);
      case _Step.review:
        return _ReviewStep(draft: draft, repo: widget.repo, onEdit: (target) {
          final i = _steps.indexOf(target);
          if (i >= 0) setState(() => _index = i);
        });
    }
  }
}

/// Body + pinned Continue, the shape every step shares.
class _StepScaffold extends StatelessWidget {
  const _StepScaffold({required this.children, required this.onNext, this.canContinue = true, this.label = 'Continue', this.footer});

  final List<Widget> children;
  final VoidCallback? onNext;
  final bool canContinue;
  final String label;
  final Widget? footer;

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
              if (footer != null) footer!,
              MButton(label, onPressed: canContinue ? onNext : null),
            ],
          ),
        ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 08 — Where should we come?
// ---------------------------------------------------------------------------

class _AddressStep extends StatefulWidget {
  const _AddressStep({required this.draft, required this.saved, required this.onUse, required this.onNext, required this.repo});

  final BookingDraft draft;
  final List<Map<String, dynamic>> saved;
  final ValueChanged<Map<String, dynamic>> onUse;
  final VoidCallback onNext;
  final CustomerRepo repo;

  @override
  State<_AddressStep> createState() => _AddressStepState();
}

class _AddressStepState extends State<_AddressStep> {
  late final _line = TextEditingController(text: widget.draft.addressId == null ? widget.draft.line1 : '');
  late final _postcode = TextEditingController(text: widget.draft.addressId == null ? widget.draft.postcode : '');
  late final _city = TextEditingController(text: widget.draft.city);
  bool _typing = false;
  Timer? _debounce;
  int _lookup = 0;
  List<Map<String, dynamic>> _suggestions = const [];

  @override
  void initState() {
    super.initState();
    _typing = widget.draft.addressId == null;
  }

  /// Look up matching UK addresses a moment after the customer stops typing.
  void _search(String text) {
    setState(() {});
    _debounce?.cancel();
    final query = text.trim();
    if (query.length < 3) {
      _lookup++;
      setState(() => _suggestions = const []);
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 300), () async {
      final ticket = ++_lookup;
      try {
        final found = await widget.repo.lookupAddress(query);
        if (mounted && ticket == _lookup) setState(() => _suggestions = found);
      } catch (_) {
        // Typing the address by hand still works.
        if (mounted && ticket == _lookup) setState(() => _suggestions = const []);
      }
    });
  }

  void _pick(Map<String, dynamic> place) {
    _debounce?.cancel();
    _lookup++;
    _line.text = '${place['line1'] ?? ''}';
    _postcode.text = '${place['postcode'] ?? ''}';
    final city = '${place['city'] ?? ''}';
    if (city.isNotEmpty) _city.text = city;
    setState(() => _suggestions = const []);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _line.dispose();
    _postcode.dispose();
    _city.dispose();
    super.dispose();
  }

  bool get _valid => _typing
      ? _line.text.trim().length > 3 && _postcode.text.trim().length >= 5 && _city.text.trim().isNotEmpty
      : widget.draft.addressId != null;

  void _continue() {
    final draft = widget.draft;
    if (_typing) {
      draft.addressId = null;
      draft.line1 = _line.text.trim();
      draft.postcode = _postcode.text.trim().toUpperCase();
      draft.city = _city.text.trim();
    }
    widget.onNext();
  }

  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    // Property type is no longer asked during booking (same as the website).
    return _StepScaffold(
      onNext: _continue,
      canContinue: _valid,
      children: [
        const MHeading('Where should we come?'),
        if (widget.saved.isNotEmpty && !_typing) ...[
          const Text('Use a saved address', style: MT.label),
          const SizedBox(height: 8),
          for (final row in widget.saved)
            MOptionCard(
              title: '${row['address_line_1']}',
              subtitle: [row['label'], row['postcode']].where((p) => p != null && '$p'.isNotEmpty).join(' · '),
              leading: const Icon(Icons.place_outlined, color: MC.purple),
              selected: draft.addressId == '${row['id']}',
              onTap: () => widget.onUse(row),
            ),
          MButton.text('Enter a new address', icon: Icons.add_rounded, onPressed: () => setState(() => _typing = true)),
        ] else ...[
          MTextField(
            controller: _line,
            label: 'Service address',
            hint: 'Start typing your address or postcode',
            prefixIcon: Icons.search_rounded,
            onChanged: _search,
          ),
          for (final place in _suggestions)
            MOptionCard(
              title: '${place['line1']}',
              subtitle: ['${place['city'] ?? ''}', '${place['postcode'] ?? ''}'].where((p) => p.isNotEmpty).join(' · '),
              leading: const Icon(Icons.place_outlined, color: MC.purple),
              selected: false,
              onTap: () => _pick(place),
            ),
          Row(
            children: [
              Expanded(child: MTextField(controller: _postcode, label: 'Postcode', hint: 'e.g. BS3 1AA', onChanged: (_) => setState(() {}))),
              const SizedBox(width: 12),
              Expanded(child: MTextField(controller: _city, label: 'City', onChanged: (_) => setState(() {}))),
            ],
          ),
          if (widget.saved.isNotEmpty)
            MButton.text('Use a saved address', icon: Icons.bookmark_outline_rounded, onPressed: () => setState(() => _typing = false)),
        ],
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 09 — Tell us about the rooms.
// ---------------------------------------------------------------------------

class _RoomsStep extends StatefulWidget {
  const _RoomsStep({required this.draft, required this.onNext});

  final BookingDraft draft;
  final VoidCallback onNext;

  @override
  State<_RoomsStep> createState() => _RoomsStepState();
}

class _RoomsStepState extends State<_RoomsStep> {
  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    if (draft.service.isCommercial) {
      return _StepScaffold(
        onNext: widget.onNext,
        children: [
          const MHeading('Tell us about the space.', subtitle: 'We’ll recommend the right cleaning time.'),
          MCounter(label: 'Work areas', icon: Icons.desk_outlined, value: draft.officeAreas, min: 1, max: 50, onChanged: (v) => setState(() => draft.officeAreas = v)),
          const SizedBox(height: 8),
          const Text('Size of each area', style: MT.label),
          const SizedBox(height: 8),
          for (final (value, label) in const [('small', 'Small (up to 5 desks)'), ('medium', 'Medium (6–15 desks)'), ('large', 'Large (16+ desks)'), ('not_sure', 'Not sure')])
            MOptionCard(title: label, selected: draft.officeSize == value, onTap: () => setState(() => draft.officeSize = value)),
        ],
      );
    }
    return _StepScaffold(
      onNext: widget.onNext,
      children: [
        const MHeading('Tell us about the rooms.', subtitle: 'We’ll recommend the right cleaning time.'),
        MCounter(label: 'Bedrooms', icon: Icons.bed_outlined, value: draft.bedrooms, min: 0, onChanged: (v) => setState(() => draft.bedrooms = v)),
        MCounter(label: 'Bathrooms', icon: Icons.bathtub_outlined, value: draft.bathrooms, min: 1, onChanged: (v) => setState(() => draft.bathrooms = v)),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 03 — Anything extra?
// ---------------------------------------------------------------------------

class _ExtrasStep extends StatefulWidget {
  const _ExtrasStep({required this.draft, required this.repo, required this.onNext});

  final BookingDraft draft;
  final CustomerRepo repo;
  final VoidCallback onNext;

  @override
  State<_ExtrasStep> createState() => _ExtrasStepState();
}

class _ExtrasStepState extends State<_ExtrasStep> {
  Map<String, int> _prices = const {};

  @override
  void initState() {
    super.initState();
    widget.repo.extraPrices().then((prices) {
      if (mounted) setState(() => _prices = prices);
    }).catchError((_) {});
  }

  /// Paid extras show their price; the others add time to the clean.
  String _extraLabel(String id) {
    final price = _prices[id] ?? 0;
    if (price > 0) return '+${money(price)}';
    return extraTaskHours.containsKey(id) ? '+30 min' : '+15 min';
  }

  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    final options = extras.where((e) => e.fits(draft.service.category)).toList();
    final count = draft.extras.length;
    return _StepScaffold(
      onNext: () {
        draft.hours = null;
        widget.onNext();
      },
      label: count == 0 ? 'Skip' : 'Continue',
      footer: count == 0
          ? null
          : Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Text('$count extra${count == 1 ? '' : 's'} selected', style: MT.label),
            ),
      children: [
        const MHeading('Anything extra?', subtitle: 'Add any extra tasks you’d like included.'),
        MArtGrid(
          children: [
            for (final option in options)
              MArtTile(
                art: option.art,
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
        const MInfoBox(text: 'Each extra adds about 30 minutes, charged at your hourly cleaning rate.'),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 04 — What should we bring?
// ---------------------------------------------------------------------------

class _SuppliesStep extends StatefulWidget {
  const _SuppliesStep({required this.draft, required this.onNext});

  final BookingDraft draft;
  final VoidCallback onNext;

  @override
  State<_SuppliesStep> createState() => _SuppliesStepState();
}

class _SuppliesStepState extends State<_SuppliesStep> {
  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    return _StepScaffold(
      onNext: widget.onNext,
      children: [
        const MHeading('What should we bring?', subtitle: 'Choose what you’d like your cleaner to bring.'),
        MArtGrid(
          children: [
            for (final option in supplies)
              MArtTile(
                art: option.art,
                label: option.label,
                selected: draft.supplies.contains(option.id),
                onTap: () => setState(() {
                  draft.supplies.contains(option.id) ? draft.supplies.remove(option.id) : draft.supplies.add(option.id);
                }),
              ),
          ],
        ),
        const SizedBox(height: 12),
        const MInfoBox(text: 'Already have everything at home? You can leave both options unselected.'),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 08 — Any pets at home?
// ---------------------------------------------------------------------------

class _PetsStep extends StatefulWidget {
  const _PetsStep({required this.draft, required this.onNext});

  final BookingDraft draft;
  final VoidCallback onNext;

  @override
  State<_PetsStep> createState() => _PetsStepState();
}

class _PetsStepState extends State<_PetsStep> {
  late final _types = TextEditingController(text: widget.draft.petTypes);

  @override
  void dispose() {
    _types.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    return _StepScaffold(
      onNext: () {
        draft.petTypes = _types.text;
        widget.onNext();
      },
      canContinue: draft.hasPets != null,
      children: [
        const MHeading('Any pets at home?', subtitle: 'This helps us find the right cleaner for your home.'),
        MArtGrid(
          aspect: 0.87,
          children: [
            MPhotoTile(art: 'pets_yes', label: 'Yes, I do', selected: draft.hasPets == true, onTap: () => setState(() => draft.hasPets = true)),
            MPhotoTile(art: 'pets_no', label: 'No pets', selected: draft.hasPets == false, onTap: () => setState(() => draft.hasPets = false)),
          ],
        ),
        if (draft.hasPets == true) ...[
          const SizedBox(height: 16),
          MTextField(controller: _types, label: 'Which pets?', hint: 'E.g. dog, cat'),
        ],
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// 05 — How long?
// ---------------------------------------------------------------------------

class _DurationStep extends StatefulWidget {
  const _DurationStep({required this.draft, required this.onNext});

  final BookingDraft draft;
  final VoidCallback onNext;

  @override
  State<_DurationStep> createState() => _DurationStepState();
}

class _DurationStepState extends State<_DurationStep> {
  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    final recommended = draft.recommendedHours;
    // Like the website, only the customer's tap picks a length: the
    // recommendation is marked but never preselected.
    final chosen = draft.hours;
    final hours = chosen ?? recommended;
    return _StepScaffold(
      canContinue: chosen != null,
      onNext: widget.onNext,
      children: [
        const MHeading('How long?', subtitle: 'Choose the time you need for your clean.'),
        MCard(
          padding: const EdgeInsets.all(18),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('RECOMMENDED FOR YOUR HOME', style: MT.kicker),
                    const SizedBox(height: 4),
                    Text(hoursLabel(recommended), style: MT.screenTitle),
                    const SizedBox(height: 4),
                    const Text('Based on your property details.', style: MT.caption),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              const Art('duration', height: 72),
            ],
          ),
        ),
        const SizedBox(height: 8),
        MDurationGrid(
          options: durationOptions,
          selected: chosen,
          recommended: recommended,
          onChanged: (value) => setState(() => draft.hours = value),
        ),
        const SizedBox(height: 16),
        if (chosen != null && draft.freeHourLead && draft.freeHourService)
          MInfoBox(
            tone: MInfoTone.success,
            icon: Icons.card_giftcard_rounded,
            title: hours >= 2 && hours <= 11 ? '1 hour free on your first visit' : 'Book 2–11 hours for a free hour',
            text: 'Book a regular clean of 2 hours or more and your cleaner stays an extra hour on your first visit, free. You pay for the hours you choose.',
          ),
        if (chosen != null && hours < recommended)
          const MInfoBox(
            tone: MInfoTone.warning,
            icon: Icons.schedule_rounded,
            text: 'Allow enough time for your selected extras. Your cleaner will focus on your priorities within the booked time.',
          )
        else
          const MInfoBox(text: 'Allow enough time for your selected extras.'),
      ],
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
// 06 — How often?
// ---------------------------------------------------------------------------

class _FrequencyStep extends StatefulWidget {
  const _FrequencyStep({required this.draft, required this.onNext});

  final BookingDraft draft;
  final VoidCallback onNext;

  @override
  State<_FrequencyStep> createState() => _FrequencyStepState();
}

class _FrequencyStepState extends State<_FrequencyStep> {
  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    final allowOnce = draft.service.schedule == ServiceSchedule.either;
    return _StepScaffold(
      onNext: widget.onNext,
      canContinue: draft.pattern != null,
      children: [
        const MHeading('How often?', subtitle: 'Choose a routine that works for you.'),
        // One-off first, as on the website (only where it allows one).
        if (allowOnce)
          MOptionCard(
            leading: const _CalendarTile(MC.peach),
            title: 'One-off',
            subtitle: 'Just this once',
            selected: draft.pattern == 'one_off',
            onTap: () => setState(() => draft.pattern = 'one_off'),
          ),
        for (final (i, option) in frequencies.indexed)
          MOptionCard(
            leading: _CalendarTile(const [MC.mint, MC.selection, MC.peach][i % 3]),
            title: option.label,
            subtitle: option.subtitle,
            selected: draft.pattern == option.value,
            onTap: () => setState(() => draft.pattern = option.value),
          ),
        const SizedBox(height: 4),
        const MInfoBox(text: 'You can skip, pause or change your routine at any time from Manage booking.'),
      ],
    );
  }
}

/// Figma's frequency icon: the calendar on a soft coloured tile.
class _CalendarTile extends StatelessWidget {
  const _CalendarTile(this.color);

  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 48,
      height: 48,
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(MS.button)),
      child: const Art('frequency', height: 32),
    );
  }
}

// ---------------------------------------------------------------------------
// 07 — When suits you?
// ---------------------------------------------------------------------------

class _WhenStep extends StatefulWidget {
  const _WhenStep({required this.draft, required this.onNext});

  final BookingDraft draft;
  final VoidCallback onNext;

  @override
  State<_WhenStep> createState() => _WhenStepState();
}

class _WhenStepState extends State<_WhenStep> {
  @override
  Widget build(BuildContext context) {
    final draft = widget.draft;
    return _StepScaffold(
      onNext: widget.onNext,
      canContinue: draft.date != null && draft.times.isNotEmpty,
      children: [
        const MHeading('When suits you?', subtitle: 'Choose your preferred date and arrival times.'),
        ArrivalPicker(
          date: draft.date,
          times: draft.times,
          hours: draft.hours ?? draft.recommendedHours,
          onDate: (date) => setState(() {
            draft.date = date;
            draft.times.removeWhere((t) => !slotAllowed(date, t, hours: draft.hours ?? draft.recommendedHours));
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
    );
  }
}

// ---------------------------------------------------------------------------
// 10 — A familiar face?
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
            subtitle: '${cleaner.rating == null || cleaner.rating == 0 ? 'New' : cleaner.rating!.toStringAsFixed(1)} ★ · ${cleaner.completedCleans} completed clean${cleaner.completedCleans == 1 ? '' : 's'}',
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
// 11 — Anything we should know?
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
          label: 'Note for your cleaner',
          hint: 'Tell us about any special requirements or preferences...',
          maxLength: 2000,
        ),
        const MInfoBox(
          icon: Icons.auto_awesome_outlined,
          title: 'Make it personal',
          text: 'For example, a preference for fragrance-free products or anything that requires special care.',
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
  String? _method; // card id, 'new' or 'link'
  int? _total;
  int _discount = 0;
  int _setupFee = 0;
  int? _following;
  int _setupFeePerHour = 375;
  int _offerHours = 0;
  double? _firstVisitHours;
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

  Future<void> _ensureAddress() async {
    final draft = widget.draft;
    if (draft.addressId != null) return;
    draft.addressId = await widget.repo.saveAddress({
      'address_line_1': draft.line1,
      'city': draft.city,
      'postcode': draft.postcode,
      'property_type': draft.propertyType,
      'num_bedrooms': draft.bedrooms,
      'num_bathrooms': draft.bathrooms,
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
        showMessage(context, _discount > 0 ? 'Code applied: ${money(_discount)} off.' : 'Code saved.');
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
      final useSaved = _method != null && _method != 'new' && _method != 'link';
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
    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 24),
            children: [
              const MHeading('Ready to book?', subtitle: 'Everything you need for your next clean.'),
              MCard(
                child: Column(
                  children: [
                    Row(
                      children: [
                        const Art('regular_clean', height: 64),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(draft.service.label, style: MT.cardTitle),
                              Text('${frequencyLabel(draft.pattern)} · ${hoursLabel(hours)}', style: MT.caption),
                            ],
                          ),
                        ),
                      ],
                    ),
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
                    const Divider(height: 24),
                    MDetailRow(icon: Icons.place_outlined, title: draft.propertyType == 'flat' ? 'Flat' : 'Home', subtitle: '${draft.line1}, ${draft.city}', onTap: () => widget.onEdit(_Step.address)),
                    MDetailRow(
                      icon: Icons.calendar_today_outlined,
                      title: draft.date == null ? 'Choose a date' : longDate(isoDate(draft.date!)),
                      subtitle: draft.times.join(' or '),
                      onTap: () => widget.onEdit(_Step.when),
                    ),
                    if (draft.extras.isNotEmpty || draft.supplies.isNotEmpty)
                      MDetailRow(
                        icon: Icons.auto_awesome_outlined,
                        title: 'Extras',
                        subtitle: [
                          for (final id in [...draft.extras, ...draft.supplies])
                            [...extras, ...supplies].firstWhere((e) => e.id == id).label,
                        ].join(', '),
                        onTap: () => widget.onEdit(_Step.extras),
                      ),
                  ],
                ),
              ),
              const MSectionTitle('Payment method', top: 12),
              MCard(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                child: Column(
                  children: [
                    for (final card in _cards)
                      _PayRow(
                        icon: Icons.credit_card_rounded,
                        title: card.label,
                        subtitle: card.isDefault ? 'Saved card' : 'Expires ${card.expiry}',
                        selected: _method == card.id,
                        onTap: () => setState(() => _method = card.id),
                      ),
                    _PayRow(
                      icon: Icons.add_card_outlined,
                      title: 'Use a different card',
                      selected: _method == 'new',
                      onTap: () => setState(() => _method = 'new'),
                    ),
                    _PayRow(
                      badge: 'link',
                      title: 'Pay with Link',
                      selected: _method == 'link',
                      onTap: () => setState(() => _method = 'link'),
                    ),
                  ],
                ),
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
                color: MC.porcelain,
                border: false,
                child: Column(
                  children: [
                    MDetailRow(icon: Icons.verified_user_outlined, title: 'Secure payment', subtitle: 'We save your card now and charge after your clean.', padding: EdgeInsets.symmetric(vertical: 6)),
                    MDetailRow(icon: Icons.event_available_outlined, title: 'Free cancellation up to 24 hours before', padding: EdgeInsets.symmetric(vertical: 6)),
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
                    Text(money((_total ?? 0) + _discount), style: MT.caption.copyWith(decoration: TextDecoration.lineThrough)),
                    const SizedBox(width: 8),
                  ],
                  Text(_total == null ? '£—.—' : money(_total), style: MT.sectionTitle),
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

class _PayRow extends StatelessWidget {
  const _PayRow({required this.title, required this.selected, required this.onTap, this.icon, this.badge, this.subtitle});

  final String title;
  final String? subtitle;
  final IconData? icon;
  final String? badge;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Row(
          children: [
            if (badge != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(color: const Color(0xFF00D66F), borderRadius: BorderRadius.circular(6)),
                child: Text(badge!, style: MT.label.copyWith(color: MC.ink, fontWeight: FontWeight.w700)),
              )
            else
              Icon(icon, color: MC.purple),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: MT.body.copyWith(color: MC.plum, fontWeight: FontWeight.w500)),
                  if (subtitle != null) Text(subtitle!, style: MT.caption),
                ],
              ),
            ),
            Icon(
              selected ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
              color: selected ? MC.purple : MC.lilac,
            ),
          ],
        ),
      ),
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
    return MPage(
      showBack: false,
      onClose: () => Navigator.of(context).pop(),
      bottom: MButton(
        'View booking',
        onPressed: bookingId == null
            ? () => Navigator.of(context).pop()
            : () => Navigator.of(context).pushReplacement(
                  MaterialPageRoute<void>(builder: (_) => BookingDetailScreen(repo: repo, bookingId: bookingId!)),
                ),
      ),
      children: [
        const MStatusHero(
          art: 'booking_received',
          centred: true,
          title: 'We’ve got your booking!',
          body: 'We’re finding the right cleaner for you. We’ll let you know as soon as someone accepts.',
        ),
        const MFindingCard(),
        const MSectionTitle('Your upcoming clean', top: 8),
        MDetailRow(icon: Icons.home_outlined, title: draft.service.label, subtitle: hoursLabel(hours)),
        if (draft.date != null)
          MDetailRow(icon: Icons.calendar_month_outlined, title: longDate(isoDate(draft.date!)), subtitle: draft.times.join(' or ')),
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
              if (cleaner != null && _sameCleaner)
                MInfoBox(text: 'We’ll request ${cleaner.first} first, subject to ${cleaner.first}’s availability.'),
            ],
          ],
        );
      },
    );
  }
}
