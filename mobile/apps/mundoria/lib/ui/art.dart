import 'package:flutter/material.dart';

import 'tokens.dart';

/// Artwork exported from the Figma file lives in assets/art/<name>.png (or
/// .jpg). Pieces not exported yet draw a soft illustrated stand-in in the
/// design palette, so screens keep their layout. Drop a PNG with the same
/// name into assets/art/ and list it in [_files] to replace a stand-in.
const _files = <String, String>{
  'brand_lockup': 'assets/art/brand_lockup.png',
  'brand_mark': 'assets/art/brand_mark.png',
  // 3D renders from the Figma home screen (House / Workspace / Recovery).
  'home_house': 'assets/art/home_house.png',
  'home_workspace': 'assets/art/home_workspace.png',
  'home_recovery': 'assets/art/home_recovery.png',
  'svc_house': 'assets/art/svc_house.png',
  'svc_moving': 'assets/art/svc_moving.png',
  'svc_office': 'assets/art/svc_office.png',
  'svc_airbnb': 'assets/art/svc_airbnb.png',
  'extra_ironing': 'assets/art/extra_ironing.png',
  'extra_oven': 'assets/art/extra_oven.png',
  'extra_windows': 'assets/art/extra_windows.png',
  'pop_regular': 'assets/art/pop_regular.jpg',
  'pop_oneoff': 'assets/art/pop_oneoff.jpg',
  'pop_laundry': 'assets/art/pop_laundry.jpg',
  'pop_ironing': 'assets/art/pop_ironing.jpg',
  'blog_fresh': 'assets/art/blog_fresh.jpg',
  'blog_guests': 'assets/art/blog_guests.jpg',
  // Drawn to match the Figma artwork style (no Figma export exists).
  'extra_cabinets': 'assets/art/extra_cabinets.png',
  'extra_patio': 'assets/art/extra_patio.png',
  'extra_bathroom': 'assets/art/extra_bathroom.png',
  'extra_linen': 'assets/art/extra_linen.png',
  'extra_recovery': 'assets/art/extra_recovery.png',
  'svc_recovery': 'assets/art/svc_recovery.png',
  // From the Figma export's Artwork folder (2x PNGs).
  'extra_laundry': 'assets/art/extra_laundry.png',
  'extra_fridge': 'assets/art/extra_fridge.png',
  'supply_products': 'assets/art/supply_products.png',
  'supply_equipment': 'assets/art/supply_equipment.png',
  'duration': 'assets/art/duration.png',
  'frequency': 'assets/art/frequency.png',
  'pets_yes': 'assets/art/pets_yes.png',
  'pets_no': 'assets/art/pets_no.png',
  'cleaner_note': 'assets/art/cleaner_note.png',
  'find_cleaner': 'assets/art/find_cleaner.png',
  'booking_received': 'assets/art/booking_received.png',
  'regular_clean': 'assets/art/regular_clean.png',
  'area_kitchen': 'assets/art/area_kitchen.png',
  'area_bathrooms': 'assets/art/area_bathrooms.png',
  'area_bedrooms': 'assets/art/area_bedrooms.png',
  'area_living': 'assets/art/area_living.png',
  'area_floors': 'assets/art/area_floors.png',
  'area_surfaces': 'assets/art/area_surfaces.png',
  'access_home': 'assets/art/access_home.png',
  'access_someone_home': 'assets/art/access_someone_home.png',
  'access_key_safe': 'assets/art/access_key_safe.png',
  'access_other': 'assets/art/access_other.png',
  'cleaner_arrived': 'assets/art/cleaner_arrived.png',
  'cleaning_in_progress': 'assets/art/cleaning_in_progress.png',
  'live_route': 'assets/art/live_route.png',
  'payment_receipt': 'assets/art/payment_receipt.png',
  'rebook': 'assets/art/rebook.png',
  'booking_support': 'assets/art/booking_support.png',
  'cancellation': 'assets/art/cancellation.png',
  'change_request': 'assets/art/change_request.png',
  'refund_status': 'assets/art/refund_status.png',
  'support_case': 'assets/art/support_case.png',
  'empty_conversations': 'assets/art/empty_conversations.png',
  'status_alert': 'assets/art/status_alert.png',
  'status_refresh': 'assets/art/status_refresh.png',
  'status_bell': 'assets/art/status_bell.png',
  'status_mail': 'assets/art/status_mail.png',
  'status_check': 'assets/art/status_check.png',
  'status_pin': 'assets/art/status_pin.png',
  'status_heart': 'assets/art/status_heart.png',
  'status_card': 'assets/art/status_card.png',
  'status_search': 'assets/art/status_search.png',
};

/// Stand-ins: an icon on a soft circle, coloured per the palette rules
/// (lilac for selection art, champagne for artwork on lavender, etc.).
const _standIns = <String, (IconData, Color)>{
  'extra_laundry': (Icons.local_laundry_service_outlined, MC.lilac),
  'extra_fridge': (Icons.kitchen_outlined, MC.lilac),
  'extra_cabinets': (Icons.door_sliding_outlined, MC.lilac),
  'extra_patio': (Icons.deck_outlined, MC.lilac),
  'extra_bathroom': (Icons.bathtub_outlined, MC.lilac),
  'extra_linen': (Icons.bed_outlined, MC.lilac),
  'extra_recovery': (Icons.favorite_outline_rounded, MC.lilac),
  'supply_products': (Icons.sanitizer_outlined, MC.champagne),
  'supply_equipment': (Icons.cleaning_services_outlined, MC.champagne),
  'duration': (Icons.schedule_rounded, MC.champagne),
  'frequency': (Icons.event_repeat_rounded, MC.champagne),
  'pets_yes': (Icons.pets_rounded, MC.peach),
  'pets_no': (Icons.do_not_disturb_alt_rounded, MC.sand),
  'cleaner_note': (Icons.edit_note_rounded, MC.champagne),
  'find_cleaner': (Icons.person_search_outlined, MC.lilac),
  'booking_received': (Icons.mark_email_read_outlined, MC.lilac),
  'regular_clean': (Icons.weekend_outlined, MC.lilac),
  'area_kitchen': (Icons.countertops_outlined, MC.champagne),
  'area_bathrooms': (Icons.bathtub_outlined, MC.champagne),
  'area_bedrooms': (Icons.bed_outlined, MC.champagne),
  'area_living': (Icons.weekend_outlined, MC.champagne),
  'area_floors': (Icons.grid_on_rounded, MC.champagne),
  'area_surfaces': (Icons.table_restaurant_outlined, MC.champagne),
  'access_home': (Icons.home_outlined, MC.lilac),
  'access_someone_home': (Icons.waving_hand_outlined, MC.lilac),
  'access_key_safe': (Icons.key_outlined, MC.lilac),
  'access_other': (Icons.more_horiz_rounded, MC.lilac),
  'cleaner_arrived': (Icons.door_front_door_outlined, MC.champagne),
  'cleaning_in_progress': (Icons.cleaning_services_outlined, MC.champagne),
  'live_route': (Icons.route_outlined, MC.champagne),
  'payment_receipt': (Icons.receipt_long_outlined, MC.champagne),
  'rebook': (Icons.replay_rounded, MC.lilac),
  'booking_support': (Icons.support_agent_rounded, MC.lilac),
  'cancellation': (Icons.event_busy_outlined, MC.peach),
  'change_request': (Icons.swap_horiz_rounded, MC.lilac),
  'refund_status': (Icons.currency_pound_rounded, MC.champagne),
  'support_case': (Icons.fact_check_outlined, MC.lilac),
  'empty_conversations': (Icons.forum_outlined, MC.lilac),
  'status_alert': (Icons.error_outline_rounded, MC.peach),
  'status_refresh': (Icons.refresh_rounded, MC.lilac),
  'status_bell': (Icons.notifications_none_rounded, MC.lilac),
  'status_mail': (Icons.mail_outline_rounded, MC.lilac),
  'status_check': (Icons.check_rounded, MC.lilac),
  'status_pin': (Icons.place_outlined, MC.lilac),
  'status_heart': (Icons.favorite_border_rounded, MC.mauve),
  'status_card': (Icons.credit_card_rounded, MC.champagne),
  'status_search': (Icons.search_rounded, MC.lilac),
  'svc_recovery': (Icons.spa_outlined, MC.mauve),
  'sos': (Icons.health_and_safety_outlined, MC.peach),
  'tip': (Icons.volunteer_activism_outlined, MC.champagne),
};

class Art extends StatelessWidget {
  const Art(this.name, {super.key, this.height = 96, this.fit = BoxFit.contain});

  final String name;
  final double height;
  final BoxFit fit;

  @override
  Widget build(BuildContext context) {
    final file = _files[name];
    if (file != null) {
      return Image.asset(file, height: height, fit: fit, errorBuilder: (_, __, ___) => _StandIn(name: name, size: height));
    }
    return _StandIn(name: name, size: height);
  }
}

/// Full-bleed photo (popular services, blog cards).
class ArtPhoto extends StatelessWidget {
  const ArtPhoto(this.name, {super.key, this.height = 120, this.radius = MS.card});

  final String name;
  final double height;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final file = _files[name];
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: SizedBox(
        height: height,
        width: double.infinity,
        child: file == null
            ? Container(color: MC.lilac, child: _StandIn(name: name, size: height * 0.7))
            : Image.asset(file, fit: BoxFit.cover),
      ),
    );
  }
}

class _StandIn extends StatelessWidget {
  const _StandIn({required this.name, required this.size});

  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final (icon, color) = _standIns[name] ?? (Icons.auto_awesome_outlined, MC.lilac);
    return SizedBox(
      height: size,
      width: size,
      child: Stack(
        alignment: Alignment.center,
        children: [
          Container(
            width: size * 0.92,
            height: size * 0.92,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          Positioned(
            right: size * 0.08,
            top: size * 0.12,
            child: Container(
              width: size * 0.18,
              height: size * 0.18,
              decoration: const BoxDecoration(color: MC.gold, shape: BoxShape.circle),
            ),
          ),
          Icon(icon, size: size * 0.42, color: MC.purple),
        ],
      ),
    );
  }
}

/// Stock photo from assets/photos/<name>.jpg (the same photos the website
/// uses for its services and extras), cropped to fill its box.
class Photo extends StatelessWidget {
  const Photo(this.name, {super.key, this.height, this.width, this.radius = MS.button});

  final String name;
  final double? height;
  final double? width;
  final double radius;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: SizedBox(
        height: height,
        width: width ?? double.infinity,
        child: Image.asset(
          'assets/photos/$name.jpg',
          fit: BoxFit.cover,
          errorBuilder: (_, __, ___) => Container(color: MC.lilac),
        ),
      ),
    );
  }
}
