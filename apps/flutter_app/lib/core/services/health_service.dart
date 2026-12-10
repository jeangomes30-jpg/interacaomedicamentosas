import 'dart:convert';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';

class HealthStatus {
  const HealthStatus({
    required this.apiUrl,
    required this.httpStatus,
    required this.status,
    required this.servico,
    required this.timestamp,
    required this.bancoConfigurado,
    required this.bancoStatus,
    this.latenciaMs,
    this.bancoDetalhe,
    required this.baseFonte,
    required this.baseVersao,
    this.erroRede,
  });

  final String apiUrl;
  final int? httpStatus;
  final String status;
  final String servico;
  final String timestamp;
  final bool bancoConfigurado;
  final String bancoStatus;
  final int? latenciaMs;
  final String? bancoDetalhe;
  final String baseFonte;
  final String baseVersao;
  final String? erroRede;

  bool get isOk => status == 'ok' && bancoStatus == 'conectado';
  bool get isApiReachable => erroRede == null;
}

class HealthService {
  HealthService({
    String? baseUrl,
    this.client,
  }) : baseUrl = baseUrl ?? AppConfig.apiBaseUrl;

  final String baseUrl;
  final http.Client? client;

  Future<HealthStatus> fetchHealth() async {
    final uri = Uri.parse('$baseUrl/saude');
    final activeClient = client ?? http.Client();
    final shouldCloseClient = client == null;
    try {
      final response =
          await activeClient.get(uri).timeout(const Duration(seconds: 5));
      final Map<String, dynamic> data =
          jsonDecode(response.body) as Map<String, dynamic>;
      final banco = (data['banco_de_dados'] as Map<String, dynamic>?) ?? {};
      final base = (data['base_conhecimento'] as Map<String, dynamic>?) ?? {};

      return HealthStatus(
        apiUrl: uri.toString(),
        httpStatus: response.statusCode,
        status: (data['status'] as String?) ?? 'desconhecido',
        servico: (data['servico'] as String?) ?? 'interacaomed-api',
        timestamp: (data['timestamp'] as String?) ?? '',
        bancoConfigurado: (banco['configurado'] as bool?) ?? false,
        bancoStatus: (banco['status'] as String?) ?? 'desconhecido',
        latenciaMs: banco['latencia_ms'] as int?,
        bancoDetalhe: banco['detalhe'] as String?,
        baseFonte: (base['fonte'] as String?) ?? 'Base Propria InteracaoMed',
        baseVersao: (base['versao'] as String?) ?? 'nao informada',
      );
    } catch (err) {
      return HealthStatus(
        apiUrl: uri.toString(),
        httpStatus: null,
        status: 'indisponivel',
        servico: 'interacaomed-api',
        timestamp: DateTime.now().toIso8601String(),
        bancoConfigurado: false,
        bancoStatus: 'indisponivel',
        baseFonte: 'Base Propria InteracaoMed',
        baseVersao: 'indisponivel',
        erroRede: 'Nao foi possivel conectar em $uri (${err.runtimeType}).',
      );
    } finally {
      if (shouldCloseClient) {
        activeClient.close();
      }
    }
  }
}
