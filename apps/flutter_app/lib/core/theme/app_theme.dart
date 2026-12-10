import 'package:material_ui/material_ui.dart';

class SeverityColors {
  const SeverityColors({
    required this.background,
    required this.border,
    required this.foreground,
    required this.badgeBackground,
    required this.badgeForeground,
  });

  final Color background;
  final Color border;
  final Color foreground;
  final Color badgeBackground;
  final Color badgeForeground;
}

class AppSeverityPalette extends ThemeExtension<AppSeverityPalette> {
  const AppSeverityPalette({
    required this.grave,
    required this.moderada,
    required this.leve,
    required this.nenhuma,
  });

  final SeverityColors grave;
  final SeverityColors moderada;
  final SeverityColors leve;
  final SeverityColors nenhuma;

  SeverityColors forSeverity(String gravidade) {
    return switch (gravidade.toLowerCase()) {
      'grave' => grave,
      'moderada' => moderada,
      'leve' => leve,
      _ => nenhuma,
    };
  }

  static const light = AppSeverityPalette(
    grave: SeverityColors(
      background: Color(0xFFFEF2F2),
      border: Color(0xFFDC2626),
      foreground: Color(0xFF7F1D1D),
      badgeBackground: Color(0xFFDC2626),
      badgeForeground: Colors.white,
    ),
    moderada: SeverityColors(
      background: Color(0xFFFFFBEB),
      border: Color(0xFFD97706),
      foreground: Color(0xFF78350F),
      badgeBackground: Color(0xFFD97706),
      badgeForeground: Colors.white,
    ),
    leve: SeverityColors(
      background: Color(0xFFEFF6FF),
      border: Color(0xFF2563EB),
      foreground: Color(0xFF1E3A8A),
      badgeBackground: Color(0xFF2563EB),
      badgeForeground: Colors.white,
    ),
    nenhuma: SeverityColors(
      background: Color(0xFFF0FDF4),
      border: Color(0xFF16A34A),
      foreground: Color(0xFF14532D),
      badgeBackground: Color(0xFF15803D),
      badgeForeground: Colors.white,
    ),
  );

  static const dark = AppSeverityPalette(
    grave: SeverityColors(
      background: Color(0xFF3B1215),
      border: Color(0xFFF87171),
      foreground: Color(0xFFFECACA),
      badgeBackground: Color(0xFFEF4444),
      badgeForeground: Colors.white,
    ),
    moderada: SeverityColors(
      background: Color(0xFF3A280A),
      border: Color(0xFFFBBF24),
      foreground: Color(0xFFFDE68A),
      badgeBackground: Color(0xFFF59E0B),
      badgeForeground: Colors.black,
    ),
    leve: SeverityColors(
      background: Color(0xFF112344),
      border: Color(0xFF60A5FA),
      foreground: Color(0xFFBFDBFE),
      badgeBackground: Color(0xFF3B82F6),
      badgeForeground: Colors.white,
    ),
    nenhuma: SeverityColors(
      background: Color(0xFF0E2B1A),
      border: Color(0xFF4ADE80),
      foreground: Color(0xFFBBF7D0),
      badgeBackground: Color(0xFF22C55E),
      badgeForeground: Colors.black,
    ),
  );

  @override
  AppSeverityPalette copyWith({
    SeverityColors? grave,
    SeverityColors? moderada,
    SeverityColors? leve,
    SeverityColors? nenhuma,
  }) {
    return AppSeverityPalette(
      grave: grave ?? this.grave,
      moderada: moderada ?? this.moderada,
      leve: leve ?? this.leve,
      nenhuma: nenhuma ?? this.nenhuma,
    );
  }

  @override
  AppSeverityPalette lerp(
    covariant ThemeExtension<AppSeverityPalette>? other,
    double t,
  ) {
    if (other is! AppSeverityPalette) return this;
    return t < 0.5 ? this : other;
  }
}

class AppTheme {
  const AppTheme._();

  static const Color _seedColor = Color(0xFF0F766E);

  static AppSeverityPalette severityOf(BuildContext context) {
    return Theme.of(context).extension<AppSeverityPalette>() ??
        (Theme.of(context).brightness == Brightness.dark
            ? AppSeverityPalette.dark
            : AppSeverityPalette.light);
  }

  static ThemeData get light {
    final colorScheme = ColorScheme.fromSeed(
      seedColor: _seedColor,
      brightness: Brightness.light,
    );

    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: const Color(0xFFF4F8F8),
      extensions: const [AppSeverityPalette.light],
      appBarTheme: AppBarTheme(
        backgroundColor: colorScheme.surface,
        foregroundColor: colorScheme.onSurface,
        elevation: 0,
        scrolledUnderElevation: 1,
        centerTitle: false,
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        color: colorScheme.surface,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: colorScheme.outlineVariant),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: colorScheme.surfaceContainerLowest,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
        ),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 14,
          vertical: 14,
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: colorScheme.surface,
        indicatorColor: colorScheme.secondaryContainer,
      ),
      navigationRailTheme: NavigationRailThemeData(
        backgroundColor: colorScheme.surface,
        indicatorColor: colorScheme.secondaryContainer,
      ),
    );
  }

  static ThemeData get dark {
    final colorScheme = ColorScheme.fromSeed(
      seedColor: _seedColor,
      brightness: Brightness.dark,
    );

    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      extensions: const [AppSeverityPalette.dark],
      cardTheme: CardThemeData(
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: colorScheme.outlineVariant),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
        ),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 14,
          vertical: 14,
        ),
      ),
    );
  }
}
