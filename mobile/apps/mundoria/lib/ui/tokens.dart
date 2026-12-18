import 'package:flutter/material.dart';

/// Colours from the approved Mundoria customer design system (Figma
/// "00 — Master design system / Approved palette & type").
class MC {
  static const purple = Color(0xFF543E98);
  static const plum = Color(0xFF20193F);
  static const deepLavender = Color(0xFF3D335F);
  static const lavender = Color(0xFFE1D5E9);
  static const porcelain = Color(0xFFF6F2FC);
  static const gold = Color(0xFFC69C66);
  static const peach = Color(0xFFF5E1D9);
  static const mauve = Color(0xFFE5CEDB);
  static const champagne = Color(0xFFF1E4D4);
  static const lilac = Color(0xFFD6C5E6);
  static const sand = Color(0xFFE9DCCB);
  static const orchid = Color(0xFFDCCCE8);
  static const mint = Color(0xFFDFEBDD);
  /// Figma's selection highlight on booking choices (cards, chips, dates).
  static const orange = Color(0xFFE67248);
  /// Figma's soft fill for unselected choice cards and tiles.
  static const cardTint = Color(0xFFF8F4FE);
  static const ink = Color(0xFF19171D);
  static const muted = Color(0xFF6C6479);
  static const divider = Color(0xFFE5E0EC);
  static const selection = Color(0xFFF1EDF8);
  static const tile = Color(0xFFF4F2F6);
  static const success = Color(0xFF217A55);
  static const warning = Color(0xFFA15C00);
  static const error = Color(0xFFB42335);
  static const white = Colors.white;
}

const _sora = 'packages/mundoria_core/Sora';
const _poppins = 'packages/mundoria_core/Poppins';

/// Type scale: Sora for headings, Poppins for everything else.
class MT {
  static const display = TextStyle(
    fontFamily: _sora,
    fontSize: 32,
    height: 40 / 32,
    fontWeight: FontWeight.w700,
    color: MC.plum,
  );
  static const screenTitle = TextStyle(
    fontFamily: _sora,
    fontSize: 28,
    height: 36 / 28,
    fontWeight: FontWeight.w700,
    color: MC.plum,
  );
  /// Section headings on long pages (booking pages).
  static const title = TextStyle(
    fontFamily: _sora,
    fontSize: 24,
    height: 32 / 24,
    fontWeight: FontWeight.w700,
    color: MC.plum,
  );
  static const sectionTitle = TextStyle(
    fontFamily: _sora,
    fontSize: 20,
    height: 28 / 20,
    fontWeight: FontWeight.w600,
    color: MC.plum,
  );
  static const cardTitle = TextStyle(
    fontFamily: _sora,
    fontSize: 17,
    height: 24 / 17,
    fontWeight: FontWeight.w600,
    color: MC.plum,
  );
  /// Titles of choice cards and list rows.
  static const itemTitle = TextStyle(
    fontFamily: _poppins,
    fontSize: 16,
    height: 24 / 16,
    fontWeight: FontWeight.w500,
    color: MC.ink,
  );
  static const body = TextStyle(
    fontFamily: _poppins,
    fontSize: 14,
    height: 22 / 14,
    fontWeight: FontWeight.w400,
    color: MC.ink,
  );
  static const bodyMuted = TextStyle(
    fontFamily: _poppins,
    fontSize: 14,
    height: 22 / 14,
    fontWeight: FontWeight.w400,
    color: MC.muted,
  );
  static const label = TextStyle(
    fontFamily: _poppins,
    fontSize: 13,
    height: 20 / 13,
    fontWeight: FontWeight.w500,
    color: MC.plum,
  );
  static const caption = TextStyle(
    fontFamily: _poppins,
    fontSize: 12,
    height: 18 / 12,
    fontWeight: FontWeight.w400,
    color: MC.muted,
  );
  static const kicker = TextStyle(
    fontFamily: _poppins,
    fontSize: 12,
    height: 18 / 12,
    fontWeight: FontWeight.w600,
    letterSpacing: 0.8,
    color: MC.purple,
  );
  static const action = TextStyle(
    fontFamily: _poppins,
    fontSize: 15,
    height: 22 / 15,
    fontWeight: FontWeight.w500,
  );
  static const fontFamily = _poppins;
}

/// Layout standards: 20px margins, 12px gaps, 16px cards, 56px actions.
class MS {
  static const margin = 20.0;
  static const gap = 12.0;
  static const card = 16.0;
  static const featureCard = 20.0;
  static const sheet = 24.0;
  static const action = 56.0;
  static const button = 8.0;
}
