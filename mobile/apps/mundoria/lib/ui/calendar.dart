import 'package:flutter/material.dart';

import '../data/catalog.dart';
import '../data/format.dart';
import 'widgets.dart';

/// Bookings need 48 hours' notice (BOOKING_MIN_LEAD_HOURS on the API).
const leadHours = 48;

/// Cleans must finish by 23:00 (DAY_WINDOW_END_MINUTES on the website).
const dayEndMinutes = 23 * 60;

/// A start time is offered when it is far enough ahead and a clean of
/// [hours] still finishes by 23:00.
bool slotAllowed(DateTime date, String time, {double hours = 0}) {
  final parts = time.split(':');
  final hour = int.parse(parts[0]);
  final minute = int.parse(parts[1]);
  if (hour * 60 + minute + (hours * 60).round() > dayEndMinutes) return false;
  final start = DateTime(date.year, date.month, date.day, hour, minute);
  return start.difference(DateTime.now()).inMinutes >= leadHours * 60;
}

bool dayAllowed(DateTime date, {double hours = 0}) =>
    arrivalWindows.any((w) => w.times.any((t) => slotAllowed(date, t, hours: hours)));

/// "Scheduling / Calendar day" month grid with prev/next month.
class MonthCalendar extends StatefulWidget {
  const MonthCalendar({super.key, required this.selected, required this.onSelect, this.isEnabled = dayAllowed});

  final DateTime? selected;
  final ValueChanged<DateTime> onSelect;
  final bool Function(DateTime) isEnabled;

  @override
  State<MonthCalendar> createState() => _MonthCalendarState();
}

class _MonthCalendarState extends State<MonthCalendar> {
  late DateTime _month;

  @override
  void initState() {
    super.initState();
    final base = widget.selected ?? DateTime.now().add(const Duration(days: 2));
    _month = DateTime(base.year, base.month);
  }

  @override
  Widget build(BuildContext context) {
    final first = DateTime(_month.year, _month.month);
    final daysInMonth = DateTime(_month.year, _month.month + 1, 0).day;
    final leading = first.weekday - 1;
    final now = DateTime.now();
    final canGoBack = _month.isAfter(DateTime(now.year, now.month));
    return MCard(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
      child: Column(
        children: [
          Row(
            children: [
              IconButton(
                onPressed: canGoBack ? () => setState(() => _month = DateTime(_month.year, _month.month - 1)) : null,
                icon: const Icon(Icons.chevron_left_rounded),
              ),
              Expanded(child: Text(monthYear(_month), textAlign: TextAlign.center, style: MT.cardTitle)),
              IconButton(
                onPressed: () => setState(() => _month = DateTime(_month.year, _month.month + 1)),
                icon: const Icon(Icons.chevron_right_rounded),
              ),
            ],
          ),
          Row(
            children: [
              for (final day in const ['M', 'T', 'W', 'T', 'F', 'S', 'S'])
                Expanded(child: Center(child: Text(day, style: MT.caption.copyWith(fontWeight: FontWeight.w600)))),
            ],
          ),
          const SizedBox(height: 6),
          GridView.count(
            crossAxisCount: 7,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 4,
            crossAxisSpacing: 4,
            children: [
              for (var i = 0; i < leading; i++) const SizedBox.shrink(),
              for (var d = 1; d <= daysInMonth; d++)
                Builder(builder: (context) {
                  final date = DateTime(_month.year, _month.month, d);
                  final enabled = widget.isEnabled(date);
                  final selected = widget.selected != null &&
                      widget.selected!.year == date.year &&
                      widget.selected!.month == date.month &&
                      widget.selected!.day == date.day;
                  return InkResponse(
                    onTap: enabled ? () => widget.onSelect(date) : null,
                    radius: 22,
                    child: Container(
                      decoration: BoxDecoration(
                        color: selected ? MC.purple : Colors.transparent,
                        shape: BoxShape.circle,
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        '$d',
                        style: MT.label.copyWith(
                          color: selected ? Colors.white : (enabled ? MC.plum : MC.divider),
                          fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                        ),
                      ),
                    ),
                  );
                }),
            ],
          ),
        ],
      ),
    );
  }
}

/// Calendar plus "Preferred arrival times": tap several times if flexible.
class ArrivalPicker extends StatefulWidget {
  const ArrivalPicker({
    super.key,
    required this.date,
    required this.times,
    required this.onDate,
    required this.onToggleTime,
    this.multi = true,
    this.hours = 0,
  });

  /// Length of the clean, so only starts that finish by 23:00 are offered.
  final double hours;
  final DateTime? date;
  final List<String> times;
  final ValueChanged<DateTime> onDate;
  final ValueChanged<String> onToggleTime;
  final bool multi;

  @override
  State<ArrivalPicker> createState() => _ArrivalPickerState();
}

class _ArrivalPickerState extends State<ArrivalPicker> {
  int _window = 0;

  @override
  Widget build(BuildContext context) {
    final date = widget.date;
    final window = arrivalWindows[_window];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        MonthCalendar(selected: date, onSelect: widget.onDate, isEnabled: (day) => dayAllowed(day, hours: widget.hours)),
        const SizedBox(height: 12),
        const Text('Preferred arrival times', style: MT.sectionTitle),
        Text(widget.multi ? 'Select more than one if you’re flexible.' : 'Choose your arrival time.', style: MT.bodyMuted),
        const SizedBox(height: 12),
        Row(
          children: [
            for (var i = 0; i < arrivalWindows.length; i++) ...[
              Expanded(
                child: _WindowTab(
                  label: () {
                    final count = widget.times.where(arrivalWindows[i].times.contains).length;
                    return count == 0 ? arrivalWindows[i].label : '${arrivalWindows[i].label} ($count)';
                  }(),
                  selected: _window == i,
                  onTap: () => setState(() => _window = i),
                ),
              ),
              if (i < arrivalWindows.length - 1) const SizedBox(width: 8),
            ],
          ],
        ),
        const SizedBox(height: 12),
        if (date == null)
          const Text('Choose a date to see times.', style: MT.caption)
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final time in window.times)
                if (slotAllowed(date, time, hours: widget.hours))
                  MPill(label: time, selected: widget.times.contains(time), onTap: () => widget.onToggleTime(time)),
            ],
          ),
        if (date != null && widget.times.isNotEmpty) ...[
          const SizedBox(height: 16),
          MCard(
            color: MC.porcelain,
            border: false,
            child: Row(
              children: [
                const Icon(Icons.event_available_outlined, color: MC.purple),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(longDate(isoDate(date)), style: MT.label),
                      Text((List.of(widget.times)..sort()).join(' · '), style: MT.caption),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _WindowTab extends StatelessWidget {
  const _WindowTab({required this.label, required this.selected, required this.onTap});

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: selected ? MC.selection : Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: selected ? MC.purple : MC.divider),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Center(child: Text(label, style: MT.label.copyWith(color: selected ? MC.purple : MC.plum))),
        ),
      ),
    );
  }
}
