/// Services, extras and preferences, matching lib/customer/services.ts on
/// the web so prices and validation line up with the API.
class ServiceOption {
  const ServiceOption({
    required this.value,
    required this.label,
    required this.category,
    required this.hours,
    required this.blurb,
    this.schedule = ServiceSchedule.either,
    this.standard = 'enhanced',
  });

  final String value;
  final String label;
  final String category;
  final double hours;
  final String blurb;
  final ServiceSchedule schedule;
  final String standard;

  bool get isCommercial => category == 'commercial';
}

/// required: must repeat; once: never repeats; either: customer chooses.
enum ServiceSchedule { required, once, either }

class ServiceGroup {
  const ServiceGroup({
    required this.key,
    required this.title,
    required this.art,
    required this.intro,
    required this.services,
  });

  final String key;
  final String title;
  final String art;
  final String intro;
  final List<ServiceOption> services;
}

const serviceGroups = <ServiceGroup>[
  ServiceGroup(
    key: 'house',
    title: 'House',
    art: 'svc_house',
    intro: 'Everyday cleans, one-offs and deep cleans for your home.',
    services: [
      ServiceOption(
        value: 'regular',
        label: 'Regular cleaning',
        category: 'residential',
        hours: 2,
        blurb: 'The same trusted clean, weekly, fortnightly or monthly.',
        schedule: ServiceSchedule.required,
        standard: 'essential',
      ),
      ServiceOption(
        value: 'one_off',
        label: 'One-off cleaning',
        category: 'residential',
        hours: 2.5,
        blurb: 'A single clean whenever you need a reset.',
        schedule: ServiceSchedule.once,
      ),
      ServiceOption(
        value: 'deep_clean',
        label: 'Deep cleaning',
        category: 'residential',
        hours: 4,
        blurb: 'Top-to-bottom detail for kitchens, bathrooms and every corner.',
        schedule: ServiceSchedule.once,
      ),
    ],
  ),
  ServiceGroup(
    key: 'moving',
    title: 'Moving in/out',
    art: 'svc_moving',
    intro: 'Hand back the keys or settle in to a spotless new place.',
    services: [
      ServiceOption(
        value: 'end_of_tenancy',
        label: 'End of tenancy cleaning',
        category: 'moving_home',
        hours: 6,
        blurb: 'A thorough clean ready for your inventory check.',
        schedule: ServiceSchedule.once,
        standard: 'comprehensive',
      ),
      ServiceOption(
        value: 'move_in',
        label: 'Move-in / move-out cleaning',
        category: 'moving_home',
        hours: 5,
        blurb: 'A fresh start before the boxes arrive, or after they leave.',
        schedule: ServiceSchedule.once,
        standard: 'comprehensive',
      ),
    ],
  ),
  ServiceGroup(
    key: 'office',
    title: 'Office and workplace',
    art: 'svc_office',
    intro: 'Reliable cleaning for teams, shops, schools and shared spaces.',
    services: [
      ServiceOption(
        value: 'office',
        label: 'Office cleaning',
        category: 'commercial',
        hours: 3,
        blurb: 'Desks, kitchens and washrooms kept fresh on your schedule.',
        schedule: ServiceSchedule.required,
        standard: 'essential',
      ),
      ServiceOption(
        value: 'retail_hospitality',
        label: 'Retail and hospitality',
        category: 'commercial',
        hours: 3,
        blurb: 'Front-of-house and back-of-house, before or after opening.',
        schedule: ServiceSchedule.required,
        standard: 'essential',
      ),
      ServiceOption(
        value: 'educational_facility',
        label: 'Educational facility',
        category: 'commercial',
        hours: 4,
        blurb: 'Classrooms and corridors cleaned around the timetable.',
        schedule: ServiceSchedule.required,
      ),
      ServiceOption(
        value: 'communal_area',
        label: 'Communal areas',
        category: 'commercial',
        hours: 3,
        blurb: 'Entrances, stairwells and shared spaces in shared buildings.',
        schedule: ServiceSchedule.required,
      ),
    ],
  ),
  ServiceGroup(
    key: 'airbnb',
    title: 'Airbnb',
    art: 'svc_airbnb',
    intro: 'Guest-ready turnovers for short lets and serviced stays.',
    services: [
      ServiceOption(
        value: 'airbnb_turnover',
        label: 'Airbnb turnover',
        category: 'short_term_rental',
        hours: 3,
        blurb: 'A full reset between guests, linen and all.',
        // Turnovers repeat; the website offers no one-off option.
        schedule: ServiceSchedule.required,
      ),
      ServiceOption(
        value: 'serviced_accommodation',
        label: 'Serviced accommodation',
        category: 'short_term_rental',
        hours: 3.5,
        blurb: 'Hotel-standard cleaning for serviced apartments.',
        schedule: ServiceSchedule.required,
      ),
    ],
  ),
  ServiceGroup(
    key: 'recovery',
    title: 'Recovery cleaning',
    art: 'svc_recovery',
    intro: 'Gentle, practical help when life is a little harder.',
    services: [
      ServiceOption(
        value: 'pregnancy_support',
        label: 'Pregnancy and postpartum',
        category: 'recovery',
        hours: 3,
        blurb: 'Calm, careful cleaning before and after your baby arrives.',
      ),
      ServiceOption(
        value: 'hospital_discharge',
        label: 'Hospital discharge',
        category: 'recovery',
        hours: 5,
        blurb: 'A comprehensive clean ready for coming home.',
        schedule: ServiceSchedule.once,
        standard: 'comprehensive',
      ),
      ServiceOption(
        value: 'bereavement_support',
        label: 'Bereavement support',
        category: 'recovery',
        hours: 4,
        blurb: 'Respectful, practical support when you need it most.',
      ),
    ],
  ),
];

ServiceGroup groupFor(String key) =>
    serviceGroups.firstWhere((group) => group.key == key, orElse: () => serviceGroups.first);

/// Services the website no longer offers, rebooked as their closest match.
const _retiredServices = {'holiday_let': 'airbnb_turnover', 'move_out': 'move_in'};

ServiceOption? serviceFor(String value) {
  final wanted = _retiredServices[value] ?? value;
  for (final group in serviceGroups) {
    for (final service in group.services) {
      if (service.value == wanted) return service;
    }
  }
  return null;
}

class ExtraOption {
  const ExtraOption(this.id, this.label, this.art, this.categories);

  final String id;
  final String label;
  final String art;
  final List<String> categories;

  bool fits(String category) => categories.contains(category);
}

/// Extras add 30 minutes each, charged at the hourly rate.
const extras = <ExtraOption>[
  ExtraOption('ironing', 'Ironing', 'extra_ironing', ['residential']),
  ExtraOption('laundry', 'Laundry', 'extra_laundry', ['residential']),
  ExtraOption('inside_fridge', 'Fridge cleaning', 'extra_fridge',
      ['residential', 'moving_home', 'short_term_rental', 'recovery']),
  ExtraOption('inside_oven', 'Oven cleaning', 'extra_oven',
      ['residential', 'moving_home', 'short_term_rental', 'recovery']),
  ExtraOption('interior_windows', 'Window cleaning', 'extra_windows',
      ['residential', 'moving_home', 'commercial', 'short_term_rental', 'recovery']),
  ExtraOption('inside_cabinets', 'Cabinet cleaning', 'extra_cabinets', ['short_term_rental']),
  ExtraOption('balcony_patio', 'Patio cleaning', 'extra_patio', ['short_term_rental']),
  ExtraOption('extra_bathroom_detail', 'Bathroom detail', 'extra_bathroom',
      ['short_term_rental', 'recovery']),
  ExtraOption('linen_change', 'Linen change', 'extra_linen', ['short_term_rental']),
  ExtraOption('recovery_priority', 'Recovery priority care', 'extra_recovery', ['recovery']),
];

/// Time each extra task adds, from SERVICE_ADD_ONS on the website. Extras not
/// listed add 15 minutes; the "What should we bring?" kits add none.
const extraTaskHours = <String, double>{
  'ironing': 0.5,
  'laundry': 0.5,
  'inside_fridge': 0.5,
  'inside_oven': 0.5,
  'interior_windows': 0.5,
};

/// The lengths the website offers; its recommendation snaps to the nearest.
const durationOptions = <double>[
  2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 9, 10, 11, 12,
];

double nearestDurationOption(double hours) {
  var best = durationOptions.first;
  for (final option in durationOptions) {
    if ((option - hours).abs() < (best - hours).abs()) best = option;
  }
  return best;
}

/// "What should we bring?" — charged per hour of the booking.
const supplies = <ExtraOption>[
  ExtraOption('cleaning_products', 'Cleaning products', 'supply_products', []),
  ExtraOption('cleaning_equipment', 'Cleaning equipment', 'supply_equipment', []),
];

class PriorityArea {
  const PriorityArea(this.label, this.art);

  final String label;
  final String art;
}

const priorityAreas = <PriorityArea>[
  PriorityArea('Kitchen', 'area_kitchen'),
  PriorityArea('Bathrooms', 'area_bathrooms'),
  PriorityArea('Bedrooms', 'area_bedrooms'),
  PriorityArea('Living areas', 'area_living'),
  PriorityArea('Floors', 'area_floors'),
  PriorityArea('Surfaces', 'area_surfaces'),
];

class FrequencyOption {
  const FrequencyOption(this.value, this.label, this.subtitle);

  final String value;
  final String label;
  final String subtitle;
}

const frequencies = <FrequencyOption>[
  FrequencyOption('weekly', 'Weekly', 'Every week, the same day and time'),
  FrequencyOption('fortnightly', 'Fortnightly', 'Every other week'),
  FrequencyOption('monthly', 'Monthly', 'Once a month'),
];

String frequencyLabel(String? value) => switch (value) {
      'weekly' => 'Weekly',
      'fortnightly' => 'Fortnightly',
      'monthly' => 'Monthly',
      'custom' => 'Chosen dates',
      _ => 'One-off',
    };

/// Arrival windows; "Afternoon (2)" style counts come from the selection.
class ArrivalWindow {
  const ArrivalWindow(this.label, this.times);

  final String label;
  final List<String> times;
}

/// Same daytime window as the website: starts from 07:00, finishing by
/// 23:00 (the shortest clean is 2 hours, so the last start is 21:00).
const arrivalWindows = <ArrivalWindow>[
  ArrivalWindow('Morning', ['07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30']),
  ArrivalWindow('Afternoon', ['12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30']),
  ArrivalWindow('Evening', ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00']),
];

/// Issue report options, keyed like lib/disputes/options.ts.
class IssueOption {
  const IssueOption(this.key, this.label, this.path, {this.group = 'Cleaning quality'});

  final String key;
  final String label;
  final List<String> path;
  final String group;
}

const issueOptions = <IssueOption>[
  IssueOption('kitchen_not_cleaned', 'Kitchen was missed', ['cleaning_quality', 'missed_area', 'kitchen_not_cleaned']),
  IssueOption('bathroom_not_cleaned', 'Bathroom was missed', ['cleaning_quality', 'missed_area', 'bathroom_not_cleaned']),
  IssueOption('floors_not_cleaned', 'Floors were missed', ['cleaning_quality', 'missed_area', 'floors_not_cleaned']),
  IssueOption('dusting_not_done', 'Dusting wasn’t done', ['cleaning_quality', 'missed_area', 'dusting_not_done']),
  IssueOption('checklist_item_missed', 'A task was missed', ['cleaning_quality', 'poor_quality', 'checklist_item_missed']),
  IssueOption('poor_standard', 'Not up to standard', ['cleaning_quality', 'poor_quality', 'poor_standard']),
  IssueOption('cleaner_late', 'Cleaner arrived late', ['timing_attendance', 'cleaner_late'], group: 'Timing'),
  IssueOption('left_early', 'Cleaner left early', ['timing_attendance', 'left_early'], group: 'Timing'),
  IssueOption('cleaner_no_show', 'Cleaner didn’t arrive', ['timing_attendance', 'cleaner_no_show'], group: 'Timing'),
  IssueOption('item_damaged', 'Something was damaged', ['property_damage', 'item_damaged'], group: 'Property'),
  IssueOption('item_missing', 'Something is missing', ['property_damage', 'item_missing'], group: 'Property'),
  IssueOption('access_problem', 'Access problem', ['property_damage', 'access_problem'], group: 'Property'),
  IssueOption('charged_wrong_amount', 'Charged the wrong amount', ['payment_refund', 'charged_wrong_amount'], group: 'Payment'),
  IssueOption('other', 'Something else', ['other'], group: 'Other'),
];

const resolutionOptions = <(String, String)>[
  ('reclean', 'Arrange a re-clean'),
  ('payment_review', 'Review my payment'),
  ('discuss', 'Discuss the issue with support'),
  ('not_sure', 'I’m not sure yet'),
];

const ratingHighlights = <String>[
  'Thorough clean',
  'On time',
  'Friendly',
  'Attention to detail',
  'Good communication',
];

const cancelReasons = <String>[
  'My plans have changed',
  'I no longer need cleaning',
  'I’d prefer a different date',
  'An issue with my cleaner',
  'Other',
];

const changeCleanerReasons = <String>[
  'Cleaning quality',
  'Availability',
  'Timekeeping',
  'Communication',
  'Personal preference',
  'Other',
];
