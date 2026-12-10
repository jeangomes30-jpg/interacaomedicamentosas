import 'package:flutter/foundation.dart';
import '../models/api_models.dart';
import '../services/api_client.dart';
import '../services/token_storage.dart';

enum AuthState {
  initializing,
  unauthenticated,
  authenticated,
}

/// Controlador de sessao, persistencia segura do token e status do consentimento LGPD.
class AuthController extends ChangeNotifier {
  AuthController({
    required this.apiClient,
    required this.tokenStorage,
    AuthState initialState = AuthState.initializing,
    UserModel? initialUser,
    LgpdStatusModel? initialLgpd,
    String? initialToken,
  })  : _state = initialState,
        _user = initialUser,
        _lgpdStatus = initialLgpd,
        _cachedToken = initialToken {
    apiClient.tokenProvider = _readToken;
    apiClient.onUnauthorized = handleSessionExpired;
  }

  final ApiClient apiClient;
  final TokenStorage tokenStorage;

  AuthState _state;
  UserModel? _user;
  LgpdStatusModel? _lgpdStatus;
  String? _cachedToken;
  String? _sessionNotice;

  AuthState get state => _state;
  bool get isAuthenticated => _state == AuthState.authenticated && _user != null;
  UserModel? get user => _user;
  LgpdStatusModel? get lgpdStatus => _lgpdStatus;
  bool get hasActiveLgpdConsent => _lgpdStatus?.consentimentoAtivo ?? false;
  String get currentTermsVersion => _lgpdStatus?.termoVersaoAtual ?? '1.0.0';
  String? get sessionNotice => _sessionNotice;

  Future<String?> _readToken() async {
    if (_cachedToken != null && _cachedToken!.isNotEmpty) {
      return _cachedToken;
    }
    _cachedToken = await tokenStorage.readToken();
    return _cachedToken;
  }

  /// Ao abrir o app: le o token seguro e valida com GET /auth/eu.
  /// Se invalido/expirado, apaga o token e direciona para o login.
  Future<void> initialize() async {
    if (_state == AuthState.authenticated && _user != null) {
      return;
    }

    _state = AuthState.initializing;
    notifyListeners();

    final storedToken = await tokenStorage.readToken();
    if (storedToken == null || storedToken.isEmpty) {
      _cachedToken = null;
      _user = null;
      _lgpdStatus = null;
      _state = AuthState.unauthenticated;
      notifyListeners();
      return;
    }

    _cachedToken = storedToken;
    try {
      await refreshSession();
      _state = AuthState.authenticated;
    } on ApiException catch (err) {
      if (err.isUnauthorized) {
        await _clearSession(
          notice: 'Sua sessão expirou. Faça login novamente.',
        );
      } else {
        // Sem conexao ou servidor indisponivel: apaga sessao em memoria e volta ao login com aviso amigavel
        await _clearSession(notice: err.message);
      }
    } catch (_) {
      await _clearSession(
        notice: 'Não foi possível validar sua sessão. Faça login novamente.',
      );
    }
    notifyListeners();
  }

  Future<void> login({
    required String email,
    required String senha,
  }) async {
    _sessionNotice = null;
    final data = await apiClient.postJson(
      '/auth/login',
      authenticated: false,
      body: {
        'email': email.trim(),
        'senha': senha,
      },
    );

    final token = (data['token'] as String?) ?? '';
    if (token.isEmpty) {
      throw const ApiException(
        statusCode: 500,
        message: 'Resposta de autenticação inválida.',
      );
    }

    _cachedToken = token;
    await tokenStorage.saveToken(token);
    _user = UserModel.fromJson(
      (data['usuario'] as Map<String, dynamic>?) ?? const {},
    );

    // Apos login, sempre valida consentimento LGPD em GET /auth/eu
    await refreshSession();
    _state = AuthState.authenticated;
    notifyListeners();
  }

  Future<void> signup({
    required String nome,
    required String email,
    required String senha,
    required bool aceitarLgpd,
    String termoVersao = '1.0.0',
  }) async {
    _sessionNotice = null;
    final data = await apiClient.postJson(
      '/auth/cadastro',
      authenticated: false,
      body: {
        'nome': nome.trim(),
        'email': email.trim(),
        'senha': senha,
        'consentimento_lgpd': {
          'aceito': aceitarLgpd,
          'termo_versao': termoVersao,
        },
      },
    );

    final token = (data['token'] as String?) ?? '';
    if (token.isEmpty) {
      throw const ApiException(
        statusCode: 500,
        message: 'Resposta de cadastro inválida.',
      );
    }

    _cachedToken = token;
    await tokenStorage.saveToken(token);
    _user = UserModel.fromJson(
      (data['usuario'] as Map<String, dynamic>?) ?? const {},
    );

    await refreshSession();
    _state = AuthState.authenticated;
    notifyListeners();
  }

  Future<void> refreshSession() async {
    final data = await apiClient.getJson('/auth/eu');
    _user = UserModel.fromJson(
      (data['usuario'] as Map<String, dynamic>?) ?? const {},
    );
    _lgpdStatus = LgpdStatusModel.fromJson(
      (data['lgpd'] as Map<String, dynamic>?) ?? const {},
    );
    notifyListeners();
  }

  Future<void> submitLgpdConsent({
    required bool aceito,
    String? termoVersao,
  }) async {
    final versao = termoVersao ?? currentTermsVersion;
    await apiClient.postJson(
      '/lgpd/consentimentos',
      body: {
        'termo_versao': versao,
        'aceito': aceito,
        'finalidade': 'tratamento_dados_saude_informativo',
      },
    );
    await refreshSession();
  }

  Future<void> updatePlanFromStatus(PlanPolicyModel effectivePlan) async {
    if (_user == null) return;
    _user = UserModel(
      id: _user!.id,
      nome: _user!.nome,
      email: _user!.email,
      plano: effectivePlan,
      criadoEm: _user!.criadoEm,
    );
    notifyListeners();
  }

  Future<void> logout() async {
    await _clearSession(notice: null);
    notifyListeners();
  }

  Future<void> handleSessionExpired() async {
    await _clearSession(
      notice: 'Sua sessão expirou. Faça login novamente para continuar.',
    );
    notifyListeners();
  }

  void clearNotice() {
    if (_sessionNotice == null) return;
    _sessionNotice = null;
    notifyListeners();
  }

  Future<void> _clearSession({String? notice}) async {
    _cachedToken = null;
    _user = null;
    _lgpdStatus = null;
    _sessionNotice = notice;
    _state = AuthState.unauthenticated;
    await tokenStorage.deleteToken();
  }
}
