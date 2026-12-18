import 'dart:async';

import 'package:flutter/material.dart';

import 'widgets.dart';

/// An address the customer picked from the suggestions, ready to save.
class PickedAddress {
  const PickedAddress({
    required this.line1,
    required this.city,
    required this.postcode,
    this.line2,
    this.lat,
    this.lon,
  });

  final String line1;
  final String? line2;
  final String city;
  final String postcode;
  final double? lat;
  final double? lon;

  Map<String, dynamic> toJson() => {
        'address_line_1': line1,
        'address_line_2': line2,
        'city': city,
        'postcode': postcode,
        'latitude': lat,
        'longitude': lon,
      };
}

/// Suggestions plus what Geoapify read from the typed text
/// (`{housenumber, street}`), from /api/addresses/lookup.
typedef AddressLookup = Future<(List<Map<String, dynamic>>, Map<String, dynamic>)> Function(String query);

/// "14" + "Bristol Road" → "14 Bristol Road"; "Flat 2" + "Bristol Road" →
/// "Flat 2, Bristol Road" (composeStreetLine on the website).
String composeStreetLine(String house, String street) {
  final h = house.trim();
  final s = street.trim();
  if (h.isEmpty) return s;
  if (s.isEmpty) return h;
  return RegExp(r'^\d+[a-z]?$', caseSensitive: false).hasMatch(h) ? '$h $s' : '$h, $s';
}

String _titleCase(String value) =>
    value.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).map((w) => w[0].toUpperCase() + w.substring(1).toLowerCase()).join(' ');

/// The website's booking address box ("Your full address"): one search
/// field, and the customer must pick a suggestion with a city and postcode.
/// When the suggestion has no house number, the number typed is used, or
/// the customer is asked for it ("House or flat number / name" + "Street").
class AddressSearch extends StatefulWidget {
  const AddressSearch({super.key, required this.lookup, required this.onChanged, this.picked});

  final AddressLookup lookup;

  /// The address once it is complete, or null while it isn't.
  final ValueChanged<PickedAddress?> onChanged;

  /// An address already chosen (kept when the customer comes back).
  final PickedAddress? picked;

  @override
  State<AddressSearch> createState() => _AddressSearchState();
}

class _AddressSearchState extends State<AddressSearch> {
  late final _query = TextEditingController(text: widget.picked?.line1 ?? '');
  final _house = TextEditingController();
  final _street = TextEditingController();
  Timer? _debounce;
  int _ticket = 0;
  bool _loading = false;
  String? _searchError;
  List<Map<String, dynamic>> _suggestions = const [];
  Map<String, dynamic> _typed = const {};

  /// The suggestion picked (needs a house number when [_needsHouse]).
  Map<String, dynamic>? _place;
  bool _needsHouse = false;
  String? _error;
  late PickedAddress? _done = widget.picked;

  @override
  void dispose() {
    _debounce?.cancel();
    _query.dispose();
    _house.dispose();
    _street.dispose();
    super.dispose();
  }

  void _onType(String text) {
    // Typing again means a new search: the address isn't picked any more.
    if (_done != null || _place != null) {
      _done = null;
      _place = null;
      _needsHouse = false;
      widget.onChanged(null);
    }
    _error = null;
    _debounce?.cancel();
    final query = text.trim();
    if (query.length < 3) {
      _ticket++;
      setState(() {
        _suggestions = const [];
        _loading = false;
        _searchError = null;
      });
      return;
    }
    setState(() => _loading = true);
    _debounce = Timer(const Duration(milliseconds: 300), () async {
      final ticket = ++_ticket;
      try {
        final (found, typed) = await widget.lookup(query);
        if (!mounted || ticket != _ticket) return;
        setState(() {
          _suggestions = found;
          _typed = typed;
          _loading = false;
          _searchError = found.isEmpty ? 'No addresses found. Try your postcode and street.' : null;
        });
      } catch (_) {
        if (!mounted || ticket != _ticket) return;
        setState(() {
          _suggestions = const [];
          _loading = false;
          _searchError = 'Address search is unavailable. Please try again.';
        });
      }
    });
  }

  String _s(Map<String, dynamic> row, String key) => '${row[key] ?? ''}'.trim();

  double? _d(Object? value) => value is num ? value.toDouble() : double.tryParse('${value ?? ''}');

  void _pick(Map<String, dynamic> place) {
    _debounce?.cancel();
    _ticket++;
    FocusScope.of(context).unfocus();
    final city = _s(place, 'city');
    final postcode = _s(place, 'postcode').toUpperCase();
    final formatted = _s(place, 'formatted').isNotEmpty ? _s(place, 'formatted') : _s(place, 'label');
    _query.text = formatted;
    setState(() {
      _suggestions = const [];
      _searchError = null;
      _place = place;
    });
    if (city.isEmpty || postcode.isEmpty) {
      setState(() => _error = 'Pick a suggestion that includes city and postcode.');
      return;
    }
    final lat = _d(place['lat']);
    final lon = _d(place['lon']);
    if (_s(place, 'housenumber').isNotEmpty) {
      _finish(PickedAddress(
        line1: formatted,
        line2: _s(place, 'line2').isEmpty ? null : _s(place, 'line2'),
        city: city,
        postcode: postcode,
        lat: lat,
        lon: lon,
      ));
      return;
    }
    // No house number on the suggestion: use the one typed, if any.
    final house = '${_typed['housenumber'] ?? ''}'.trim().toUpperCase();
    final typedStreet = '${_typed['street'] ?? ''}'.trim();
    final street = _s(place, 'street').isNotEmpty ? _s(place, 'street') : (typedStreet.isEmpty ? '' : _titleCase(typedStreet));
    if (house.isNotEmpty && street.isNotEmpty) {
      _finish(PickedAddress(
        line1: [composeStreetLine(house, street), city, postcode].join(', '),
        city: city,
        postcode: postcode,
        lat: lat,
        lon: lon,
      ));
      return;
    }
    _house.text = house;
    _street.text = street;
    setState(() {
      _needsHouse = true;
      _error = null;
    });
  }

  void _useHouse() {
    final place = _place;
    if (place == null) return;
    String? problem;
    if (_house.text.trim().isEmpty) {
      problem = 'Add your house or flat number (or house name).';
    } else if (_street.text.trim().length < 2) {
      problem = 'Add your street name.';
    }
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    final city = _s(place, 'city');
    final postcode = _s(place, 'postcode').toUpperCase();
    final line1 = [composeStreetLine(_house.text, _street.text), city, postcode].join(', ');
    _query.text = line1;
    _finish(PickedAddress(line1: line1, city: city, postcode: postcode, lat: _d(place['lat']), lon: _d(place['lon'])));
  }

  void _finish(PickedAddress address) {
    setState(() {
      _done = address;
      _needsHouse = false;
      _error = null;
    });
    widget.onChanged(address);
  }

  @override
  Widget build(BuildContext context) {
    final done = _done;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text.rich(
          TextSpan(
            style: MT.bodyMuted,
            children: [
              const TextSpan(text: 'Enter as '),
              TextSpan(text: 'number', style: MT.bodyMuted.copyWith(color: MC.ink, fontWeight: FontWeight.w600)),
              const TextSpan(text: ', street, city, postcode, then pick a suggestion.'),
            ],
          ),
        ),
        const SizedBox(height: 12),
        MTextField(
          controller: _query,
          label: 'Your full address',
          hint: 'E.g. 14 Bristol Road, Birmingham, B5 7AA',
          prefixIcon: Icons.search_rounded,
          onChanged: _onType,
        ),
        if (_loading) const LinearProgressIndicator(minHeight: 2),
        if (_searchError != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(_searchError!, style: MT.bodyMuted),
          ),
        if (_suggestions.isNotEmpty)
          MCard(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              children: [
                for (final (i, place) in _suggestions.indexed) ...[
                  if (i > 0) const Divider(height: 1, indent: 16, endIndent: 16),
                  InkWell(
                    onTap: () => _pick(place),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                      child: Row(
                        children: [
                          const Icon(Icons.place_outlined, color: MC.purple),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Text(
                              _s(place, 'formatted').isNotEmpty ? _s(place, 'formatted') : _s(place, 'label'),
                              style: MT.body,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        if (done != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Row(
              children: [
                const Icon(Icons.check_circle_rounded, size: 20, color: MC.success),
                const SizedBox(width: 8),
                Expanded(child: Text('${done.city} · ${done.postcode}', style: MT.body.copyWith(fontWeight: FontWeight.w500))),
              ],
            ),
          ),
        if (_needsHouse) ...[
          const SizedBox(height: 4),
          const Text('Add your house or flat number and street so your cleaner can find you.', style: MT.bodyMuted),
          const SizedBox(height: 12),
          MTextField(controller: _house, label: 'House or flat number / name', hint: 'E.g. 14 or Flat 2'),
          MTextField(controller: _street, label: 'Street'),
          MButton.secondary('Use this address', onPressed: _useHouse),
          const SizedBox(height: 8),
        ],
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(_error!, style: MT.body.copyWith(color: MC.error)),
          ),
        if (done == null && !_needsHouse && _query.text.trim().length >= 3 && _suggestions.isEmpty && !_loading && _error == null && _searchError == null)
          const Text('Start typing and pick an address from the suggestions.', style: MT.bodyMuted),
      ],
    );
  }
}
