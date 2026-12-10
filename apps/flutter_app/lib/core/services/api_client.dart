import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';

class ApiException implements Exception {
  const ApiException({
    required this.statusCode,
    required this.message,
    this.code,
    this.details,
  });

  final int statusCode;
  final String message;
  final String? code;
  final Map<String, dynamic>? details;

  bool get isUnauthorized => statusCode == 401;
  bool get isForbidden => statusCode == 403;
  bool get isPlanLimit =>
      code == 'LIMITE_PLANO_PERFIS_SAUDE' ||
      code == 'LIMITE_PLANO_LISTAS_MEDICAMENTOS' ||
      code == 'LIMITE_PLANO_MEDICAMENTOS_POR_LISTA' ||
      code == 'RECURSO_EXIGE_PLANO_PAGO';
  bool get isLgpdRequired => code == 'CONSENTIMENTO_LGPD_OBRIGATORIO';
  bool get isServiceUnavailable => statusCode == 503;
  bool get isNetworkError => statusCode == 0;

  @override
  String toString() => message;
}

class BinaryDownloadResult {
  const BinaryDownloadResult({
    required this.bytes,
    required this.contentType,
    required this.filename,
  });

  final Uint8List bytes;
  final String contentType;
  final String filename;
}

typedef TokenProvider = Future<String?> Function();
typedef UnauthorizedCallback = Future<void> Function();

/// Cliente HTTP central da API InteracaoMed.
/// - Envia `Authorization: Bearer <token>` quando autenticado.
/// - Trata 401 (sessao expirada -> retorna para login), 403 (limites de plano / LGPD),
///   503 (servico/banco nao configurado) e erros de rede com mensagens amigaveis em PT-BR.
class ApiClient {
  ApiClient({
    String? baseUrl,
    this.httpClient,
    this.tokenProvider,
    this.onUnauthorized,
    this.timeout = const Duration(seconds: 10),
  }) : baseUrl = (baseUrl ?? AppConfig.apiBaseUrl).replaceAll(RegExp(r'/$'), '');

  final String baseUrl;
  final http.Client? httpClient;
  TokenProvider? tokenProvider;
  UnauthorizedCallback? onUnauthorized;
  final Duration timeout;

  Future<Map<String, dynamic>> getJson(
    String path, {
    Map<String, String>? queryParameters,
    bool authenticated = true,
  }) async {
    return _sendJson(
      method: 'GET',
      path: path,
      queryParameters: queryParameters,
      authenticated: authenticated,
    );
  }

  Future<Map<String, dynamic>> postJson(
    String path, {
    Map<String, dynamic>? body,
    bool authenticated = true,
  }) async {
    return _sendJson(
      method: 'POST',
      path: path,
      body: body,
      authenticated: authenticated,
    );
  }

  Future<Map<String, dynamic>> putJson(
    String path, {
    Map<String, dynamic>? body,
    bool authenticated = true,
  }) async {
    return _sendJson(
      method: 'PUT',
      path: path,
      body: body,
      authenticated: authenticated,
    );
  }

  Future<void> delete(
    String path, {
    bool authenticated = true,
  }) async {
    await _sendJson(
      method: 'DELETE',
      path: path,
      authenticated: authenticated,
      allowEmptyBody: true,
    );
  }

  Future<BinaryDownloadResult> postBinary(
    String path, {
    Map<String, dynamic>? body,
    bool authenticated = true,
    String fallbackFilename = 'relatorio-interacoes.pdf',
  }) async {
    final uri = _buildUri(path);
    final headers = await _buildHeaders(authenticated: authenticated);
    final client = httpClient ?? http.Client();
    final shouldClose = httpClient == null;

    try {
      final response = await client
          .post(
            uri,
            headers: headers,
            body: body != null ? jsonEncode(body) : null,
          )
          .timeout(timeout);

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final contentDisposition = response.headers['content-disposition'] ?? '';
        final match = RegExp(r'filename="?([^";]+)"?').firstMatch(contentDisposition);
        final filename = match?.group(1) ?? fallbackFilename;
        return BinaryDownloadResult(
          bytes: response.bodyBytes,
          contentType: response.headers['content-type'] ?? 'application/pdf',
          filename: filename,
        );
      }

      throw await _handleErrorResponse(
        response,
        authenticated: authenticated,
      );
    } on ApiException {
      rethrow;
    } on TimeoutException {
      throw const ApiException(
        statusCode: 0,
        code: 'TEMPO_ESGOTADO',
        message:
            'O servidor demorou para responder. Verifique sua conexão e tente novamente.',
      );
    } catch (_) {
      throw const ApiException(
        statusCode: 0,
        code: 'ERRO_REDE',
        message:
            'Não foi possível conectar ao servidor agora. Verifique sua conexão e tente novamente.',
      );
    } finally {
      if (shouldClose) client.close();
    }
  }

  Future<Map<String, dynamic>> _sendJson({
    required String method,
    required String path,
    Map<String, String>? queryParameters,
    Map<String, dynamic>? body,
    required bool authenticated,
    bool allowEmptyBody = false,
  }) async {
    final uri = _buildUri(path, queryParameters: queryParameters);
    final headers = await _buildHeaders(
      authenticated: authenticated,
      hasBody: body != null,
    );
    final client = httpClient ?? http.Client();
    final shouldClose = httpClient == null;

    try {
      final http.Response response;
      switch (method) {
        case 'GET':
          response = await client.get(uri, headers: headers).timeout(timeout);
        case 'POST':
          response = await client
              .post(
                uri,
                headers: headers,
                body: body != null ? jsonEncode(body) : null,
              )
              .timeout(timeout);
        case 'PUT':
          response = await client
              .put(
                uri,
                headers: headers,
                body: body != null ? jsonEncode(body) : null,
              )
              .timeout(timeout);
        case 'DELETE':
          response = await client.delete(uri, headers: headers).timeout(timeout);
        default:
          throw UnsupportedError('Metodo HTTP nao suportado: $method');
      }

      if (response.statusCode >= 200 && response.statusCode < 300) {
        if (response.statusCode == 204 || response.body.trim().isEmpty) {
          if (allowEmptyBody) return const {};
          return const {};
        }
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic>) {
          return decoded;
        }
        return {'data': decoded};
      }

      throw await _handleErrorResponse(
        response,
        authenticated: authenticated,
      );
    } on ApiException {
      rethrow;
    } on TimeoutException {
      throw const ApiException(
        statusCode: 0,
        code: 'TEMPO_ESGOTADO',
        message:
            'O servidor demorou para responder. Verifique sua conexão e tente novamente.',
      );
    } catch (_) {
      throw const ApiException(
        statusCode: 0,
        code: 'ERRO_REDE',
        message:
            'Não foi possível conectar ao servidor agora. Verifique sua conexão e tente novamente.',
      );
    } finally {
      if (shouldClose) client.close();
    }
  }

  Uri _buildUri(String path, {Map<String, String>? queryParameters}) {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final uri = Uri.parse('$baseUrl$normalizedPath');
    if (queryParameters == null || queryParameters.isEmpty) {
      return uri;
    }
    return uri.replace(queryParameters: queryParameters);
  }

  Future<Map<String, String>> _buildHeaders({
    required bool authenticated,
    bool hasBody = false,
  }) async {
    final headers = <String, String>{
      'Accept': 'application/json',
    };
    if (hasBody) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
    }
    if (authenticated && tokenProvider != null) {
      final token = await tokenProvider!();
      if (token != null && token.isNotEmpty) {
        headers['Authorization'] = 'Bearer $token';
      }
    }
    return headers;
  }

  Future<ApiException> _handleErrorResponse(
    http.Response response, {
    required bool authenticated,
  }) async {
    Map<String, dynamic>? parsed;
    try {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic>) {
        parsed = decoded;
      }
    } catch (_) {
      parsed = null;
    }

    final code = parsed?['codigo'] as String?;
    final serverMessage = parsed?['erro'] as String?;

    if (response.statusCode == 401) {
      if (authenticated && onUnauthorized != null) {
        await onUnauthorized!();
      }
      return ApiException(
        statusCode: 401,
        code: code ?? 'NAO_AUTENTICADO',
        message: _friendlyMessage(
          statusCode: 401,
          code: code,
          serverMessage: serverMessage,
        ),
        details: parsed,
      );
    }

    return ApiException(
      statusCode: response.statusCode,
      code: code,
      message: _friendlyMessage(
        statusCode: response.statusCode,
        code: code,
        serverMessage: serverMessage,
      ),
      details: parsed,
    );
  }

  String _friendlyMessage({
    required int statusCode,
    String? code,
    String? serverMessage,
  }) {
    switch (code) {
      case 'EMAIL_JA_CADASTRADO':
        return 'Já existe uma conta cadastrada com este e-mail.';
      case 'CREDENCIAIS_INVALIDAS':
        return 'E-mail ou senha inválidos. Confira seus dados e tente novamente.';
      case 'NAO_AUTENTICADO':
      case 'TOKEN_INVALIDO':
      case 'USUARIO_NAO_ENCONTRADO':
        return 'Sua sessão expirou. Faça login novamente para continuar.';
      case 'CONSENTIMENTO_LGPD_OBRIGATORIO':
        return serverMessage ??
            'É necessário aceitar o termo de consentimento LGPD antes de salvar dados de saúde.';
      case 'COBRANCA_NAO_CONFIGURADA':
        return serverMessage ??
            'A cobrança real ainda não está conectada no servidor. Alertas graves continuam sempre gratuitos.';
      case 'BANCO_NAO_CONFIGURADO':
      case 'JWT_NAO_CONFIGURADO':
      case 'CRIPTOGRAFIA_NAO_CONFIGURADA':
      case 'WEBHOOK_SEGREDO_NAO_CONFIGURADO':
        return 'O serviço ainda está sendo configurado no servidor (banco de dados ou chaves de ambiente). Tente novamente em breve.';
      case 'LIMITE_PLANO_PERFIS_SAUDE':
      case 'LIMITE_PLANO_LISTAS_MEDICAMENTOS':
      case 'LIMITE_PLANO_MEDICAMENTOS_POR_LISTA':
      case 'RECURSO_EXIGE_PLANO_PAGO':
        return serverMessage ??
            'Este recurso atingiu o limite do seu plano atual. Alertas graves continuam sempre gratuitos.';
      case 'MEDICAMENTO_FORA_DA_BASE_PROPRIA':
        return 'Apenas medicamentos encontrados na busca da base própria podem ser adicionados à lista.';
    }

    if (statusCode == 503) {
      return 'O serviço ou o banco de dados não está disponível no momento. Tente novamente em instantes.';
    }
    if (statusCode == 403 && serverMessage != null && serverMessage.isNotEmpty) {
      return serverMessage;
    }
    if (statusCode == 400 && serverMessage != null && serverMessage.isNotEmpty) {
      return serverMessage;
    }
    if (statusCode == 404 && serverMessage != null && serverMessage.isNotEmpty) {
      return serverMessage;
    }
    return 'Não foi possível concluir a solicitação agora. Tente novamente em instantes.';
  }
}
