import 'package:flutter/foundation.dart';

class AppConfig {
  const AppConfig._();

  static const String _definedApiUrl = String.fromEnvironment('API_BASE_URL');

  static String get apiBaseUrl {
    if (_definedApiUrl.isNotEmpty) {
      return _definedApiUrl;
    }
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      // No emulador Android, 10.0.2.2 aponta para o localhost da maquina host.
      return 'http://10.0.2.2:3333';
    }
    return 'http://localhost:3333';
  }
}
