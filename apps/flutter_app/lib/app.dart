import 'package:material_ui/material_ui.dart';
import 'core/navigation/responsive_shell.dart';
import 'core/services/health_service.dart';
import 'core/theme/app_theme.dart';

class InteracaoMedApp extends StatelessWidget {
  const InteracaoMedApp({
    super.key,
    this.healthService,
  });

  final HealthService? healthService;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'InteracaoMed',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      themeMode: ThemeMode.system,
      home: ResponsiveShell(
        healthService: healthService ?? HealthService(),
      ),
    );
  }
}
