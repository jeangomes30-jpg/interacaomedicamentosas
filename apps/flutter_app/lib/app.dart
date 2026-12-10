import 'package:material_ui/material_ui.dart';
import 'core/auth/auth_controller.dart';
import 'core/navigation/responsive_shell.dart';
import 'core/services/api_client.dart';
import 'core/services/health_service.dart';
import 'core/services/token_storage.dart';
import 'core/theme/app_theme.dart';
import 'features/auth/auth_screen.dart';
import 'features/auth/lgpd_consent_screen.dart';

class InteracaoMedApp extends StatefulWidget {
  const InteracaoMedApp({
    super.key,
    this.healthService,
    this.apiClient,
    this.tokenStorage,
    this.authController,
    this.themeMode = ThemeMode.system,
  });

  final HealthService? healthService;
  final ApiClient? apiClient;
  final TokenStorage? tokenStorage;
  final AuthController? authController;
  final ThemeMode themeMode;

  @override
  State<InteracaoMedApp> createState() => _InteracaoMedAppState();
}

class _InteracaoMedAppState extends State<InteracaoMedApp> {
  late final ApiClient _apiClient;
  late final HealthService _healthService;
  late final AuthController _authController;
  late final bool _ownsAuthController;

  @override
  void initState() {
    super.initState();
    _healthService = widget.healthService ?? HealthService();
    if (widget.authController != null) {
      _authController = widget.authController!;
      _apiClient = _authController.apiClient;
      _ownsAuthController = false;
    } else {
      _apiClient = widget.apiClient ?? ApiClient();
      _authController = AuthController(
        apiClient: _apiClient,
        tokenStorage: widget.tokenStorage ?? SecureTokenStorage(),
      );
      _ownsAuthController = true;
    }
    _authController.initialize();
  }

  @override
  void dispose() {
    if (_ownsAuthController) {
      _authController.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'InteracaoMed',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      themeMode: widget.themeMode,
      home: AnimatedBuilder(
        animation: _authController,
        builder: (context, _) {
          return switch (_authController.state) {
            AuthState.initializing => const Scaffold(
                body: Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      CircularProgressIndicator(),
                      SizedBox(height: 16),
                      Text('Verificando sessão segura...'),
                    ],
                  ),
                ),
              ),
            AuthState.unauthenticated => AuthScreen(
                authController: _authController,
              ),
            AuthState.authenticated => _authController.hasActiveLgpdConsent
                ? ResponsiveShell(
                    healthService: _healthService,
                    apiClient: _apiClient,
                    authController: _authController,
                  )
                : LgpdConsentScreen(
                    authController: _authController,
                  ),
          };
        },
      ),
    );
  }
}
