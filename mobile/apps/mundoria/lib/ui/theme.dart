import 'package:flutter/material.dart';

import 'tokens.dart';

/// Material theme for the customer app, built from the Figma tokens.
ThemeData customerTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: MC.purple,
    primary: MC.purple,
    onPrimary: Colors.white,
    secondary: MC.gold,
    surface: Colors.white,
    onSurface: MC.ink,
    error: MC.error,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    fontFamily: MT.fontFamily,
    scaffoldBackgroundColor: Colors.white,
    splashFactory: InkRipple.splashFactory,
    textTheme: const TextTheme(
      displaySmall: MT.display,
      headlineMedium: MT.screenTitle,
      titleLarge: MT.sectionTitle,
      titleMedium: MT.cardTitle,
      bodyMedium: MT.body,
      bodySmall: MT.caption,
      labelLarge: MT.action,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.white,
      foregroundColor: MC.plum,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: true,
      titleTextStyle: TextStyle(
        fontFamily: MT.fontFamily,
        fontSize: 15,
        fontWeight: FontWeight.w500,
        color: MC.purple,
      ),
    ),
    dividerTheme: const DividerThemeData(color: MC.divider, thickness: 1, space: 1),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: MC.purple),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: MC.plum,
      contentTextStyle: MT.body.copyWith(color: Colors.white),
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      hintStyle: MT.bodyMuted,
      labelStyle: MT.label.copyWith(color: MC.muted),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: MC.divider),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: MC.divider),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: MC.purple, width: 1.5),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: MC.error),
      ),
      disabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: MC.divider),
      ),
    ),
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith(
        (states) => states.contains(WidgetState.selected) ? MC.purple : Colors.white,
      ),
      side: const BorderSide(color: MC.lilac, width: 1.5),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.all(Colors.white),
      trackColor: WidgetStateProperty.resolveWith(
        (states) => states.contains(WidgetState.selected) ? MC.purple : MC.lilac,
      ),
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.white,
      showDragHandle: true,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(MS.sheet)),
      ),
    ),
  );
}
