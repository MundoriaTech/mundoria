import 'package:flutter/material.dart';

import 'art.dart';
import 'tokens.dart';

export 'art.dart';
export 'tokens.dart';

// ---------------------------------------------------------------------------
// Page scaffolds
// ---------------------------------------------------------------------------

/// On tablets and other wide screens, keeps the app at phone width in the
/// middle of the screen instead of stretching cards and buttons edge to edge.
/// Screens below see a [maxWidth]-wide MediaQuery, so they lay out exactly as
/// on a large phone.
class PhoneWidth extends StatelessWidget {
  const PhoneWidth({super.key, required this.child});

  static const maxWidth = 600.0;

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final mq = MediaQuery.of(context);
    if (mq.size.width <= maxWidth) return child;
    final side = (mq.size.width - maxWidth) / 2;
    EdgeInsets trim(EdgeInsets e) => e.copyWith(
          left: (e.left - side).clamp(0, double.infinity),
          right: (e.right - side).clamp(0, double.infinity),
        );
    return ColoredBox(
      color: MC.porcelain,
      child: Center(
        child: SizedBox(
          width: maxWidth,
          child: MediaQuery(
            data: mq.copyWith(
              size: Size(maxWidth, mq.size.height),
              padding: trim(mq.padding),
              viewPadding: trim(mq.viewPadding),
              viewInsets: trim(mq.viewInsets),
            ),
            child: child,
          ),
        ),
      ),
    );
  }
}

/// A flow page: "Booking header" (back · purple title · close), a scrolling
/// body with 20px margins and an optional pinned action area.
class MPage extends StatelessWidget {
  const MPage({
    super.key,
    this.title,
    required this.children,
    this.bottom,
    this.onClose,
    this.showBack = true,
    this.actions,
    this.padding,
    this.background = Colors.white,
  });

  final String? title;
  final List<Widget> children;
  final Widget? bottom;
  final VoidCallback? onClose;
  final bool showBack;
  final List<Widget>? actions;
  final EdgeInsets? padding;
  final Color background;

  @override
  Widget build(BuildContext context) {
    final canPop = Navigator.of(context).canPop();
    return Scaffold(
      backgroundColor: background,
      appBar: AppBar(
        backgroundColor: background,
        automaticallyImplyLeading: false,
        leading: showBack && canPop
            ? IconButton(
                icon: const Icon(Icons.arrow_back_rounded, color: MC.ink),
                onPressed: () => Navigator.of(context).maybePop(),
              )
            : null,
        title: title == null ? null : Text(title!),
        actions: [
          ...?actions,
          if (onClose != null)
            IconButton(
              icon: const Icon(Icons.close_rounded, color: MC.ink),
              onPressed: onClose,
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: ListView(
                padding: padding ?? const EdgeInsets.fromLTRB(MS.margin, 4, MS.margin, 32),
                children: children,
              ),
            ),
            if (bottom != null)
              Container(
                color: background,
                padding: const EdgeInsets.fromLTRB(MS.margin, 12, MS.margin, 12),
                child: bottom,
              ),
          ],
        ),
      ),
    );
  }
}

/// Screen heading: big Sora title with an optional muted line under it.
class MHeading extends StatelessWidget {
  const MHeading(this.title, {super.key, this.subtitle, this.kicker, this.big = false});

  final String title;
  final String? subtitle;
  final String? kicker;
  final bool big;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 8, bottom: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (kicker != null) ...[
            Text(kicker!.toUpperCase(), style: MT.kicker),
            const SizedBox(height: 6),
          ],
          Text(title, style: big ? MT.display : MT.screenTitle),
          if (subtitle != null) ...[
            const SizedBox(height: 6),
            Text(subtitle!, style: MT.bodyMuted),
          ],
        ],
      ),
    );
  }
}

class MSectionTitle extends StatelessWidget {
  const MSectionTitle(this.text, {super.key, this.trailing, this.top = 24});

  final String text;
  final Widget? trailing;
  final double top;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(top: top, bottom: 12),
      child: Row(
        children: [
          Expanded(child: Text(text, style: MT.sectionTitle)),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

enum MButtonKind { primary, dark, secondary, text, danger }

class MButton extends StatelessWidget {
  const MButton(
    this.label, {
    super.key,
    required this.onPressed,
    this.kind = MButtonKind.primary,
    this.busy = false,
    this.icon,
    this.expand = true,
  });

  const MButton.dark(this.label, {super.key, required this.onPressed, this.busy = false, this.icon, this.expand = true}) : kind = MButtonKind.dark;

  const MButton.secondary(this.label, {super.key, required this.onPressed, this.busy = false, this.icon, this.expand = true}) : kind = MButtonKind.secondary;

  const MButton.text(this.label, {super.key, required this.onPressed, this.busy = false, this.icon, this.expand = false}) : kind = MButtonKind.text;

  final String label;
  final VoidCallback? onPressed;
  final MButtonKind kind;
  final bool busy;
  final IconData? icon;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final enabled = onPressed != null && !busy;
    final (bg, fg, border) = switch (kind) {
      // Figma "Button / Primary": near-black; "Secondary": white, thin dark border.
      MButtonKind.primary => (MC.ink, Colors.white, Colors.transparent),
      MButtonKind.dark => (MC.ink, Colors.white, Colors.transparent),
      MButtonKind.secondary => (Colors.white, MC.ink, MC.ink),
      MButtonKind.danger => (Colors.white, MC.error, MC.error),
      MButtonKind.text => (Colors.transparent, MC.purple, Colors.transparent),
    };
    final disabledBg = kind == MButtonKind.text || kind == MButtonKind.secondary ? bg : _disabledGrey;
    final child = busy
        ? SizedBox(
            width: 22,
            height: 22,
            child: CircularProgressIndicator(strokeWidth: 2.4, color: fg),
          )
        : Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[
                Icon(icon, size: 20, color: enabled ? fg : MC.muted),
                const SizedBox(width: 8),
              ],
              Flexible(
                child: Text(
                  label,
                  textAlign: TextAlign.center,
                  style: MT.action.copyWith(
                    color:
                        enabled ? (kind == MButtonKind.primary || kind == MButtonKind.dark ? fg : fg) : (kind == MButtonKind.text ? MC.muted : _disabledText),
                    decoration: kind == MButtonKind.text ? TextDecoration.underline : null,
                    decorationColor: MC.purple,
                  ),
                ),
              ),
            ],
          );
    final button = Material(
      color: enabled ? bg : disabledBg,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(kind == MButtonKind.text ? 22 : MS.button),
        side: BorderSide(color: enabled ? border : (border == Colors.transparent ? border : MC.divider)),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: enabled ? onPressed : null,
        child: Container(
          height: kind == MButtonKind.text ? 44 : MS.action,
          padding: const EdgeInsets.symmetric(horizontal: 20),
          alignment: Alignment.center,
          child: child,
        ),
      ),
    );
    return expand ? SizedBox(width: double.infinity, child: button) : button;
  }
}

// Figma "Button / Disabled".
const _disabledGrey = Color(0xFFDADADD);
const _disabledText = Color(0xFF6E6B73);

/// Round icon button, e.g. the notification bell in headers.
class MIconCircle extends StatelessWidget {
  const MIconCircle({super.key, required this.icon, this.onTap, this.badge = 0, this.background = MC.selection});

  final IconData icon;
  final VoidCallback? onTap;
  final int badge;
  final Color background;

  @override
  Widget build(BuildContext context) {
    return InkResponse(
      onTap: onTap,
      radius: 26,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(color: background, shape: BoxShape.circle),
            child: Icon(icon, color: MC.purple, size: 22),
          ),
          if (badge > 0)
            Positioned(
              right: -2,
              top: -2,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                decoration: BoxDecoration(color: MC.error, borderRadius: BorderRadius.circular(10)),
                child: Text(
                  badge > 9 ? '9+' : '$badge',
                  style: MT.caption.copyWith(color: Colors.white, height: 1.2),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Cards & rows
// ---------------------------------------------------------------------------

class MCard extends StatelessWidget {
  const MCard({
    super.key,
    required this.child,
    this.onTap,
    this.padding = const EdgeInsets.all(16),
    this.color = Colors.white,
    this.border = true,
    this.radius = MS.card,
    this.margin = const EdgeInsets.only(bottom: MS.gap),
  });

  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsets padding;
  final Color color;
  final bool border;
  final double radius;
  final EdgeInsets margin;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: margin,
      child: Material(
        color: color,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radius),
          side: border ? const BorderSide(color: MC.divider) : BorderSide.none,
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}

/// Icon + title + optional subtitle, as in "Booking / Detail row".
class MDetailRow extends StatelessWidget {
  const MDetailRow({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
    this.trailing,
    this.onTap,
    this.padding = const EdgeInsets.symmetric(vertical: 10),
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: padding,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            Icon(icon, color: MC.purple, size: 22),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: MT.itemTitle),
                  if (subtitle != null) Text(subtitle!, style: MT.bodyMuted),
                ],
              ),
            ),
            if (trailing != null) trailing!,
            if (trailing == null && onTap != null) const Icon(Icons.chevron_right_rounded, color: MC.plum),
          ],
        ),
      ),
    );
  }
}

/// "Menu / Row": a tappable list row with leading icon and chevron.
class MMenuRow extends StatelessWidget {
  const MMenuRow({super.key, required this.icon, required this.label, this.onTap, this.value, this.danger = false});

  final IconData icon;
  final String label;
  final String? value;
  final VoidCallback? onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: SizedBox(
        height: 64,
        child: Row(
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: const BoxDecoration(color: MC.selection, shape: BoxShape.circle),
              child: Icon(icon, size: 20, color: danger ? MC.error : MC.purple),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Text(
                label,
                style: MT.body.copyWith(
                  color: danger ? MC.error : MC.plum,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
            if (value != null) Text(value!, style: MT.caption),
            const SizedBox(width: 6),
            Icon(Icons.chevron_right_rounded, color: danger ? MC.error : MC.plum),
          ],
        ),
      ),
    );
  }
}

/// Porcelain reassurance box ("Information / Compact reassurance").
class MInfoBox extends StatelessWidget {
  const MInfoBox({super.key, required this.text, this.title, this.icon = Icons.info_outline_rounded, this.tone = MInfoTone.info});

  final String text;
  final String? title;
  final IconData icon;
  final MInfoTone tone;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (tone) {
      MInfoTone.info => (MC.porcelain, MC.purple),
      MInfoTone.warning => (const Color(0xFFFFF4E5), MC.warning),
      MInfoTone.error => (const Color(0xFFFCEBED), MC.error),
      MInfoTone.success => (const Color(0xFFE8F4EE), MC.success),
    };
    return Container(
      margin: const EdgeInsets.only(bottom: MS.gap),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(MS.card)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: fg, size: 20),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (title != null) Text(title!, style: MT.body.copyWith(color: MC.plum, fontWeight: FontWeight.w600)),
                Text(text, style: MT.body.copyWith(color: MC.deepLavender)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

enum MInfoTone { info, warning, error, success }

enum MChipTone { purple, gold, success, warning, error, neutral }

/// Status pill ("Booking / Status").
class MStatusChip extends StatelessWidget {
  const MStatusChip(this.label, {super.key, this.tone = MChipTone.purple, this.icon});

  final String label;
  final MChipTone tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (tone) {
      MChipTone.purple => (MC.lilac, MC.plum),
      MChipTone.gold => (MC.champagne, const Color(0xFF7A5A2E)),
      MChipTone.success => (const Color(0xFFDDF0E6), MC.success),
      MChipTone.warning => (MC.peach, MC.warning),
      MChipTone.error => (const Color(0xFFF9DDE1), MC.error),
      MChipTone.neutral => (MC.tile, MC.muted),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 14, color: fg),
            const SizedBox(width: 4),
          ],
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: MT.caption.copyWith(color: fg, fontWeight: FontWeight.w500),
            ),
          ),
        ],
      ),
    );
  }
}

/// "Booking / Date tile — dusty mauve": DEC over 13.
class MDateTile extends StatelessWidget {
  const MDateTile({super.key, required this.date, this.color = MC.tile});

  final DateTime date;
  final Color color;

  static const _months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 56,
      padding: const EdgeInsets.symmetric(vertical: 8),
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: MC.divider),
      ),
      child: Column(
        children: [
          Text(_months[date.month - 1], style: MT.caption.copyWith(fontWeight: FontWeight.w600)),
          Text('${date.day}', style: MT.sectionTitle),
        ],
      ),
    );
  }
}

/// Initials (or photo) avatar on dusty mauve.
class MAvatar extends StatelessWidget {
  const MAvatar({super.key, required this.name, this.url, this.size = 44});

  final String name;
  final String? url;
  final double size;

  String get _initials {
    final parts = name.replaceAll('.', '').trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return 'M';
    if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
    return (parts.first.substring(0, 1) + parts.last.substring(0, 1)).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final photo = url != null && url!.startsWith('http');
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: MC.lilac,
        shape: BoxShape.circle,
        image: photo ? DecorationImage(image: NetworkImage(url!), fit: BoxFit.cover) : null,
      ),
      alignment: Alignment.center,
      child: photo
          ? null
          : Text(
              _initials,
              style: MT.label.copyWith(fontSize: (size * 0.34).clamp(12, 40), color: MC.plum, fontWeight: FontWeight.w600),
            ),
    );
  }
}

/// Small star + rating text.
class MRating extends StatelessWidget {
  const MRating({super.key, required this.rating, this.suffix});

  final double? rating;
  final String? suffix;

  @override
  Widget build(BuildContext context) {
    return Text.rich(
      TextSpan(
        children: [
          const WidgetSpan(
            alignment: PlaceholderAlignment.middle,
            child: Padding(
              padding: EdgeInsets.only(right: 3),
              child: Icon(Icons.star_rounded, size: 16, color: MC.gold),
            ),
          ),
          TextSpan(text: rating == null || rating == 0 ? 'New' : rating!.toStringAsFixed(1), style: MT.label),
          if (suffix != null) TextSpan(text: ' · $suffix', style: MT.caption),
        ],
      ),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    );
  }
}

// ---------------------------------------------------------------------------
// Selection controls
// ---------------------------------------------------------------------------

/// Figma selection outline: orange when chosen, none otherwise.
BorderSide selectionSide(bool selected) => BorderSide(color: selected ? MC.orange : Colors.transparent, width: selected ? 1.5 : 1);

/// Figma extra / supply tile: a stock photo (or artwork) with a label.
/// Unselected tiles are softly tinted; the chosen one turns white with an
/// orange outline.
class MArtTile extends StatelessWidget {
  const MArtTile({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
    this.art,
    this.photo,
    this.subtitle,
  });

  final String? art;
  final String? photo;
  final String label;
  final String? subtitle;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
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
            padding: const EdgeInsets.all(10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: photo != null ? Photo(photo!, radius: MS.button) : Center(child: Art(art ?? '', height: 104)),
                ),
                const SizedBox(height: 8),
                Text(label, style: MT.body.copyWith(color: MC.ink, fontWeight: FontWeight.w500), maxLines: 2),
                if (subtitle != null) Text(subtitle!, style: MT.caption, maxLines: 2),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Tick extends StatelessWidget {
  const _Tick({required this.selected});

  final bool selected;

  @override
  Widget build(BuildContext context) {
    // Figma "Booking check" / "Booking circle" icons.
    return Image.asset(selected ? 'assets/icons/tick_on.png' : 'assets/icons/tick_off.png', width: 24, height: 24);
  }
}

/// Figma "08 — Pets at home": the artwork fills the whole card, with the
/// label and tick sitting on it.
class MPhotoTile extends StatelessWidget {
  const MPhotoTile({super.key, required this.art, required this.label, required this.selected, required this.onTap});

  final String art;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: selected ? Colors.white : MC.cardTint,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MS.card), side: selectionSide(selected)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(child: Art(art, fit: BoxFit.cover)),
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 8, 10, 10),
              child: Row(
                children: [
                  Expanded(child: Text(label, style: MT.label, maxLines: 2)),
                  _Tick(selected: selected),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Grid of illustrated tiles, two per row.
class MArtGrid extends StatelessWidget {
  const MArtGrid({super.key, required this.children, this.aspect = 0.95});

  final List<Widget> children;
  final double aspect;

  @override
  Widget build(BuildContext context) {
    // Tiles keep their designed shape at normal text size and grow taller by
    // the extra height of about three lines of text on larger text settings.
    final grown = MediaQuery.textScalerOf(context).scale(MT.label.fontSize!) - MT.label.fontSize!;
    final extra = grown > 0 ? grown * MT.label.height! * 3 : 0.0;
    return LayoutBuilder(
      builder: (context, constraints) {
        final tileWidth = (constraints.maxWidth - MS.gap) / 2;
        return GridView(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            mainAxisSpacing: MS.gap,
            crossAxisSpacing: MS.gap,
            mainAxisExtent: tileWidth / aspect + extra,
          ),
          children: children,
        );
      },
    );
  }
}

/// "Selection / Radio": a bordered row with a title, optional subtitle and
/// a radio tick.
class MOptionCard extends StatelessWidget {
  const MOptionCard({
    super.key,
    required this.title,
    required this.selected,
    required this.onTap,
    this.subtitle,
    this.leading,
    this.trailingText,
    this.multi = false,
  });

  final String title;
  final String? subtitle;
  final Widget? leading;
  final String? trailingText;
  final bool selected;
  final bool multi;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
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
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              child: Row(
                children: [
                  if (leading != null) ...[leading!, const SizedBox(width: 14)],
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(title, style: MT.itemTitle),
                        if (subtitle != null) Text(subtitle!, style: MT.bodyMuted),
                      ],
                    ),
                  ),
                  if (trailingText != null) ...[
                    Text(trailingText!, style: MT.label),
                    const SizedBox(width: 10),
                  ],
                  if (multi) _Box(selected: selected),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Box extends StatelessWidget {
  const _Box({required this.selected});

  final bool selected;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 22,
      height: 22,
      decoration: BoxDecoration(
        color: selected ? MC.purple : Colors.white,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: selected ? MC.purple : MC.lilac, width: 1.5),
      ),
      child: selected ? const Icon(Icons.check_rounded, size: 16, color: Colors.white) : null,
    );
  }
}

/// Small selectable pill (time slots, "What went well?" tags, reasons).
class MPill extends StatelessWidget {
  const MPill({super.key, required this.label, required this.selected, required this.onTap, this.icon});

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: selected ? Colors.white : MC.cardTint,
      shape: StadiumBorder(side: BorderSide(color: selected ? MC.orange : MC.divider, width: selected ? 1.5 : 1)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[
                Icon(icon, size: 16, color: MC.purple),
                const SizedBox(width: 6),
              ],
              Text(label, style: MT.label.copyWith(color: MC.ink, fontWeight: selected ? FontWeight.w600 : FontWeight.w500)),
            ],
          ),
        ),
      ),
    );
  }
}

/// "Control / Room counter": label, art and − value + buttons.
class MCounter extends StatelessWidget {
  const MCounter({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.icon,
    this.min = 0,
    this.max = 12,
  });

  final String label;
  final int value;
  final ValueChanged<int> onChanged;
  final IconData? icon;
  final int min;
  final int max;

  @override
  Widget build(BuildContext context) {
    return MCard(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          if (icon != null) ...[
            Container(
              width: 44,
              height: 44,
              decoration: const BoxDecoration(color: MC.selection, shape: BoxShape.circle),
              child: Icon(icon, color: MC.purple),
            ),
            const SizedBox(width: 14),
          ],
          Expanded(child: Text(label, style: MT.body.copyWith(color: MC.plum, fontWeight: FontWeight.w500))),
          _CounterButton(
            icon: Icons.remove_rounded,
            onTap: value > min ? () => onChanged(value - 1) : null,
          ),
          SizedBox(
            width: 40,
            child: Text('$value', textAlign: TextAlign.center, style: MT.sectionTitle),
          ),
          _CounterButton(
            icon: Icons.add_rounded,
            filled: true,
            onTap: value < max ? () => onChanged(value + 1) : null,
          ),
        ],
      ),
    );
  }
}

class _CounterButton extends StatelessWidget {
  const _CounterButton({required this.icon, this.onTap, this.filled = false});

  final IconData icon;
  final VoidCallback? onTap;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final enabled = onTap != null;
    return InkResponse(
      onTap: onTap,
      radius: 24,
      child: Container(
        width: 36,
        height: 36,
        decoration: BoxDecoration(
          color: filled && enabled ? MC.purple : Colors.white,
          shape: BoxShape.circle,
          border: Border.all(color: filled && enabled ? MC.purple : MC.divider),
        ),
        child: Icon(icon, size: 20, color: filled && enabled ? Colors.white : (enabled ? MC.plum : MC.divider)),
      ),
    );
  }
}

/// Multi-line note with a label and "Optional" tag ("Form / Note").
class MNoteField extends StatelessWidget {
  const MNoteField({
    super.key,
    required this.controller,
    this.label,
    this.hint,
    this.optional = true,
    this.minLines = 4,
    this.maxLength,
  });

  final TextEditingController controller;
  final String? label;
  final String? hint;
  final bool optional;
  final int minLines;
  final int? maxLength;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: MS.gap),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (label != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                children: [
                  Expanded(child: Text(label!, style: MT.label)),
                  if (optional) const Text('Optional', style: MT.caption),
                ],
              ),
            ),
          TextField(
            controller: controller,
            minLines: minLines,
            maxLines: minLines + 4,
            maxLength: maxLength,
            textCapitalization: TextCapitalization.sentences,
            style: MT.body,
            decoration: InputDecoration(hintText: hint),
          ),
        ],
      ),
    );
  }
}

/// Labelled single-line text field.
class MTextField extends StatelessWidget {
  const MTextField({
    super.key,
    required this.controller,
    required this.label,
    this.hint,
    this.keyboard,
    this.obscure = false,
    this.onChanged,
    this.prefixIcon,
    this.textInputAction,
    this.autofill,
    this.capitalization = TextCapitalization.none,
  });

  final TextEditingController controller;
  final String label;
  final String? hint;
  final TextInputType? keyboard;
  final bool obscure;
  final ValueChanged<String>? onChanged;
  final IconData? prefixIcon;
  final TextInputAction? textInputAction;
  final Iterable<String>? autofill;
  final TextCapitalization capitalization;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: MS.gap),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(label, style: MT.label)),
          TextField(
            controller: controller,
            keyboardType: keyboard,
            obscureText: obscure,
            onChanged: onChanged,
            textInputAction: textInputAction,
            autofillHints: autofill,
            textCapitalization: capitalization,
            style: MT.body,
            decoration: InputDecoration(
              hintText: hint,
              prefixIcon: prefixIcon == null ? null : Icon(prefixIcon, color: MC.muted),
            ),
          ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Status & progress
// ---------------------------------------------------------------------------

/// Illustrated status hero: artwork, kicker, big title, body.
class MStatusHero extends StatelessWidget {
  const MStatusHero({
    super.key,
    required this.art,
    required this.title,
    this.body,
    this.kicker,
    this.background = MC.porcelain,
    this.centred = false,
  });

  final String art;
  final String title;
  final String? body;
  final String? kicker;
  final Color background;

  /// Figma 13 / 14B / 12C: a large illustration on white, text centred.
  final bool centred;

  @override
  Widget build(BuildContext context) {
    // Figma: simple confirmations use a small outline icon on white with
    // centred text; booking states use a scene illustration on a soft panel.
    if (centred) {
      return Padding(
        padding: const EdgeInsets.only(top: 8, bottom: 24),
        child: Column(
          children: [
            Art(art, height: 170),
            const SizedBox(height: 20),
            Text(title, style: MT.display, textAlign: TextAlign.center),
            if (body != null) ...[
              const SizedBox(height: 10),
              Text(body!, style: MT.bodyMuted, textAlign: TextAlign.center),
            ],
          ],
        ),
      );
    }
    if (art.startsWith('status_')) {
      return Padding(
        padding: const EdgeInsets.only(top: 32, bottom: 24),
        child: Column(
          children: [
            Art(art, height: 56),
            const SizedBox(height: 20),
            if (kicker != null) ...[
              Text(kicker!.toUpperCase(), style: MT.kicker, textAlign: TextAlign.center),
              const SizedBox(height: 6),
            ],
            Text(title, style: MT.screenTitle, textAlign: TextAlign.center),
            if (body != null) ...[
              const SizedBox(height: 8),
              Text(body!, style: MT.bodyMuted, textAlign: TextAlign.center),
            ],
          ],
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(top: 8, bottom: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            height: 180,
            width: double.infinity,
            decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(MS.featureCard)),
            child: Center(child: Art(art, height: 140)),
          ),
          const SizedBox(height: 20),
          if (kicker != null) ...[
            Text(kicker!.toUpperCase(), style: MT.kicker),
            const SizedBox(height: 6),
          ],
          Text(title, style: MT.screenTitle),
          if (body != null) ...[
            const SizedBox(height: 8),
            Text(body!, style: MT.bodyMuted),
          ],
        ],
      ),
    );
  }
}

class MStep {
  const MStep(this.title, {this.subtitle, this.done = false, this.current = false});

  final String title;
  final String? subtitle;
  final bool done;
  final bool current;
}

/// Vertical progress steps ("Booking / Progress step").
class MSteps extends StatelessWidget {
  const MSteps({super.key, required this.steps});

  final List<MStep> steps;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        for (var i = 0; i < steps.length; i++)
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(
                  width: 28,
                  child: Column(
                    children: [
                      Container(
                        width: 22,
                        height: 22,
                        decoration: BoxDecoration(
                          color: steps[i].done ? MC.purple : (steps[i].current ? MC.lilac : Colors.white),
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: steps[i].done || steps[i].current ? MC.purple : MC.divider,
                            width: 1.5,
                          ),
                        ),
                        child: steps[i].done ? const Icon(Icons.check_rounded, size: 14, color: Colors.white) : null,
                      ),
                      if (i < steps.length - 1)
                        Expanded(
                          child: Container(
                            width: 2,
                            color: steps[i].done ? MC.purple : MC.divider,
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(bottom: 18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          steps[i].title,
                          style: MT.body.copyWith(
                            color: steps[i].done || steps[i].current ? MC.plum : MC.muted,
                            fontWeight: steps[i].current ? FontWeight.w600 : FontWeight.w500,
                          ),
                        ),
                        if (steps[i].subtitle != null) Text(steps[i].subtitle!, style: MT.caption),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// Label/value pair used in summaries and receipts.
class MKeyValue extends StatelessWidget {
  const MKeyValue(this.label, this.value, {super.key, this.strong = false});

  final String label;
  final String value;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final style = strong ? MT.cardTitle : MT.body.copyWith(color: MC.plum);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: Text(label, style: strong ? style : MT.bodyMuted)),
          const SizedBox(width: 12),
          Flexible(child: Text(value, textAlign: TextAlign.right, style: style)),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Loading / errors / feedback
// ---------------------------------------------------------------------------

class MLoading extends StatelessWidget {
  const MLoading({super.key});

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.symmetric(vertical: 48),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}

class MErrorView extends StatelessWidget {
  const MErrorView({super.key, required this.message, this.onRetry});

  final String message;
  final VoidCallback? onRetry;

  /// Network failures read like "SocketException: Failed host lookup…";
  /// those get "64 — Offline" instead of a technical message.
  static bool looksOffline(String message) => RegExp(
        r'SocketException|Failed host lookup|ClientException|Connection (refused|reset|closed|failed)|Network is unreachable|No address associated|timed out',
        caseSensitive: false,
      ).hasMatch(message);

  @override
  Widget build(BuildContext context) {
    final offline = looksOffline(message);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 32),
      child: Column(
        children: [
          const Art('status_alert', height: 96),
          const SizedBox(height: 12),
          Text(offline ? 'You’re offline.' : 'Something went wrong', style: MT.cardTitle),
          const SizedBox(height: 4),
          Text(
            offline ? 'Check your connection and try again. Your latest information may not be available.' : message,
            textAlign: TextAlign.center,
            style: MT.bodyMuted,
          ),
          if (onRetry != null) ...[
            const SizedBox(height: 16),
            MButton.secondary('Try again', onPressed: onRetry, expand: false),
          ],
        ],
      ),
    );
  }
}

class MEmpty extends StatelessWidget {
  const MEmpty({super.key, required this.art, required this.title, required this.body, this.action});

  final String art;
  final String title;
  final String body;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 32),
      child: Column(
        children: [
          Art(art, height: 140),
          const SizedBox(height: 16),
          Text(title, textAlign: TextAlign.center, style: MT.sectionTitle),
          const SizedBox(height: 6),
          Text(body, textAlign: TextAlign.center, style: MT.bodyMuted),
          if (action != null) ...[const SizedBox(height: 20), action!],
        ],
      ),
    );
  }
}

void showMessage(BuildContext context, String message) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message)));
}

/// Confirm dialog in the house style. Returns true when confirmed.
Future<bool> confirmAction(
  BuildContext context, {
  required String title,
  required String body,
  required String confirm,
  String cancel = 'Not now',
  bool danger = false,
}) async {
  final result = await showModalBottomSheet<bool>(
    context: context,
    builder: (context) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(MS.margin, 0, MS.margin, MS.margin),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: MT.sectionTitle),
            const SizedBox(height: 8),
            Text(body, style: MT.bodyMuted),
            const SizedBox(height: 20),
            MButton(
              confirm,
              kind: danger ? MButtonKind.danger : MButtonKind.primary,
              onPressed: () => Navigator.of(context).pop(true),
            ),
            const SizedBox(height: 8),
            Center(child: MButton.text(cancel, onPressed: () => Navigator.of(context).pop(false))),
          ],
        ),
      ),
    ),
  );
  return result == true;
}

/// Figma "Cleaning duration" chips, four to a row: "2h", "2h30" …
/// The options come from the caller so booking and manage can follow
/// the website's own lists.
class MDurationGrid extends StatelessWidget {
  const MDurationGrid({super.key, required this.options, required this.selected, required this.onChanged, this.recommended});

  final List<double> options;
  final double? selected;
  final double? recommended;
  final ValueChanged<double> onChanged;

  static String label(double hours) {
    final whole = hours.floor();
    final minutes = ((hours - whole) * 60).round();
    return minutes == 0 ? '${whole}h' : '${whole}h${minutes.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        const gap = 8.0;
        final width = (constraints.maxWidth - gap * 3) / 4;
        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: [
            for (final option in options)
              SizedBox(
                width: width,
                child: _DurationChip(
                  label: label(option),
                  selected: selected != null && (selected! - option).abs() < 0.01,
                  recommended: recommended != null && (recommended! - option).abs() < 0.01,
                  onTap: () => onChanged(option),
                ),
              ),
          ],
        );
      },
    );
  }
}

class _DurationChip extends StatelessWidget {
  const _DurationChip({required this.label, required this.selected, required this.recommended, required this.onTap});

  final String label;
  final bool selected;
  final bool recommended;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      selected: selected,
      button: true,
      label: recommended ? '$label, recommended' : label,
      excludeSemantics: true,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Material(
            color: selected ? Colors.white : MC.cardTint,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(MS.button),
              side: selected ? selectionSide(true) : BorderSide(color: recommended ? MC.lilac : Colors.transparent),
            ),
            child: InkWell(
              borderRadius: BorderRadius.circular(MS.button),
              onTap: onTap,
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 44),
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(label, style: MT.body.copyWith(color: MC.ink, fontWeight: FontWeight.w500)),
                    ),
                  ),
                ),
              ),
            ),
          ),
          if (recommended)
            Positioned(
              top: -7,
              right: 4,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                decoration: BoxDecoration(color: MC.selection, borderRadius: BorderRadius.circular(4)),
                child: Text('REC', style: MT.kicker.copyWith(height: 1.2, letterSpacing: 0.4)),
              ),
            ),
        ],
      ),
    );
  }
}

/// Figma "Finding your cleaner" card: search icon, note and a three-part
/// progress bar (received, matching, confirmed).
class MFindingCard extends StatelessWidget {
  const MFindingCard({super.key});

  @override
  Widget build(BuildContext context) {
    return MCard(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: const BoxDecoration(color: MC.tile, shape: BoxShape.circle),
                child: const Icon(Icons.search_rounded, color: MC.ink),
              ),
              const SizedBox(width: 12),
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Finding your cleaner', style: MT.sectionTitle),
                    Text('Matching in progress', style: MT.caption),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          const Text('We’ll email and text you as soon as a cleaner accepts.', style: MT.bodyMuted),
          const SizedBox(height: 14),
          Row(
            children: [
              for (final (i, color) in const [MC.purple, MC.lilac, MC.champagne].indexed) ...[
                if (i > 0) const SizedBox(width: 6),
                Expanded(
                  child: Container(height: 4, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2))),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }
}
