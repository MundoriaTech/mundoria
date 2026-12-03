import 'package:flutter/material.dart';

import 'tokens.dart';

/// Artwork exported from the Figma file lives in assets/art/<name>.png (or
/// .jpg). Pieces not exported yet draw a soft illustrated stand-in in the
/// design palette, so screens keep their layout. Drop a PNG with the same
/// name into assets/art/ and list it in [_files] to replace a stand-in.
const _files = <String, String>{
  'brand_lockup': 'assets/art/brand_lockup.png',
  'brand_mark': 'assets/art/brand_mark.png',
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
