import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:interacaomed_app/app.dart';
import 'package:interacaomed_app/core/services/api_client.dart';
import 'package:interacaomed_app/core/services/health_service.dart';
import 'package:interacaomed_app/core/services/token_storage.dart';
import 'package:material_ui/material_ui.dart';

class _FakeHealthService extends HealthService {
  _FakeHealthService() : super(baseUrl: 'http://localhost:3333');

  @override
  Future<HealthStatus> fetchHealth() async {
    return const HealthStatus(
      apiUrl: 'http://localhost:3333/saude',
      httpStatus: 200,
      status: 'ok',
      servico: 'interacaomed-api',
      timestamp: '2026-12-10T00:00:00.000Z',
      bancoConfigurado: true,
      bancoStatus: 'conectado',
      latenciaMs: 5,
      baseFonte: 'Base Propria InteracaoMed',
      baseVersao: '0.3.0-motor-ficticio',
    );
  }
}

class _FakeBackend {
  _FakeBackend({
    this.consentActive = true,
    this.planCode = 'gratuito',
    this.rejectToken = false,
    this.includeSpecialAttention = false,
  });

  bool consentActive;
  String planCode;
  bool rejectToken;
  bool includeSpecialAttention;

  Map<String, dynamic> get _planJson {
    return switch (planCode) {
      'premium' => {
          'codigo': 'premium',
          'nome': 'Premium',
          'max_perfis_saude': 2,
          'max_listas_por_perfil': 5,
          'max_medicamentos_por_lista': 20,
          'permite_exportar_pdf': true,
          'alertas_graves_liberados': true,
        },
      'familiar' => {
          'codigo': 'familiar',
          'nome': 'Familiar',
          'max_perfis_saude': 6,
          'max_listas_por_perfil': 10,
          'max_medicamentos_por_lista': 30,
          'permite_exportar_pdf': true,
          'alertas_graves_liberados': true,
        },
      _ => {
          'codigo': 'gratuito',
          'nome': 'Gratuito',
          'max_perfis_saude': 1,
          'max_listas_por_perfil': 1,
          'max_medicamentos_por_lista': 5,
          'permite_exportar_pdf': false,
          'alertas_graves_liberados': true,
        },
    };
  }

  MockClient buildClient() {
    return MockClient((http.Request req) async {
      final path = req.url.path;

      if (path == '/planos' && req.method == 'GET') {
        return _jsonResponse(200, {
          'planos': [
            {
              'codigo': 'gratuito',
              'nome': 'Gratuito',
              'max_perfis_saude': 1,
              'max_listas_por_perfil': 1,
              'max_medicamentos_por_lista': 5,
              'permite_exportar_pdf': false,
              'alertas_graves_liberados': true,
            },
            {
              'codigo': 'premium',
              'nome': 'Premium',
              'max_perfis_saude': 2,
              'max_listas_por_perfil': 5,
              'max_medicamentos_por_lista': 20,
              'permite_exportar_pdf': true,
              'alertas_graves_liberados': true,
            },
            {
              'codigo': 'familiar',
              'nome': 'Familiar',
              'max_perfis_saude': 6,
              'max_listas_por_perfil': 10,
              'max_medicamentos_por_lista': 30,
              'permite_exportar_pdf': true,
              'alertas_graves_liberados': true,
            },
            {
              'codigo': 'profissional',
              'nome': 'Profissional',
              'max_perfis_saude': 50,
              'max_listas_por_perfil': 20,
              'max_medicamentos_por_lista': 50,
              'permite_exportar_pdf': true,
              'alertas_graves_liberados': true,
            },
          ],
          'politica_seguranca': {
            'alertas_graves_em_todos_os_planos': true,
            'sincronizacao_cross_platform': true,
          },
        });
      }

      if (path == '/auth/login' && req.method == 'POST') {
        return _jsonResponse(200, {
          'usuario': {
            'id': 'u-ficticio-1',
            'nome': 'Usuario Ficticio',
            'email': 'ficticio@exemplo.test',
            'plano': _planJson,
            'criado_em': '2026-12-10T00:00:00.000Z',
          },
          'token': 'jwt-ficticio-valido',
        });
      }

      if (rejectToken) {
        return _jsonResponse(401, {
          'codigo': 'TOKEN_INVALIDO',
          'erro': 'Token de autenticacao invalido ou expirado.',
        });
      }

      if (path == '/auth/eu' && req.method == 'GET') {
        return _jsonResponse(200, {
          'usuario': {
            'id': 'u-ficticio-1',
            'nome': 'Usuario Ficticio',
            'email': 'ficticio@exemplo.test',
            'plano': _planJson,
            'criado_em': '2026-12-10T00:00:00.000Z',
          },
          'lgpd': {
            'termo_versao_atual': '1.0.0',
            'consentimento_ativo': consentActive,
            'ultimo_registro': consentActive
                ? {
                    'id': 'lgpd-1',
                    'termo_versao': '1.0.0',
                    'aceito': true,
                    'aceito_em': '2026-12-10T00:00:00.000Z',
                    'revogado_em': null,
                  }
                : null,
          },
        });
      }

      if (path == '/lgpd/consentimentos' && req.method == 'POST') {
        consentActive = true;
        return _jsonResponse(201, {
          'consentimento': {
            'id': 'lgpd-2',
            'termo_versao': '1.0.0',
            'aceito': true,
            'aceito_em': '2026-12-10T01:00:00.000Z',
            'revogado_em': null,
          },
          'termo_versao_atual': '1.0.0',
        });
      }

      if (path == '/perfis-saude' && req.method == 'GET') {
        return _jsonResponse(200, {
          'perfis': [
            {
              'id': 'perfil-1',
              'apelido': 'Perfil Ficticio Principal',
              'idade': 68,
              'alergias': ['Sulfamida Ficticia'],
              'condicoes': includeSpecialAttention
                  ? ['doenca_alzheimer', 'tea_transtorno_espectro_autista']
                  : ['Condicao renal ficticia'],
              'observacoes_saude': 'Observacao ficticia',
              'gestante_ou_lactante': 'nao',
              'responsavel_cuidador': includeSpecialAttention
                  ? 'Cuidador Ficticio Responsavel'
                  : null,
              'criptografia': 'aes-256-gcm-v1',
              'criado_em': '2026-12-10T00:00:00.000Z',
              'atualizado_em': '2026-12-10T00:00:00.000Z',
            },
          ],
          'cota': {
            'plano': planCode,
            'limite': _planJson['max_perfis_saude'],
            'utilizado': 1,
            'alertas_graves_sempre_gratuitos': true,
          },
        });
      }

      if (path == '/perfis-saude' && req.method == 'POST') {
        return _jsonResponse(403, {
          'codigo': 'LIMITE_PLANO_PERFIS_SAUDE',
          'erro': 'Limite de perfis de saude atingido para o plano Gratuito (1).',
          'plano': 'gratuito',
          'limite': 1,
          'atual': 1,
          'alertas_graves_sempre_gratuitos': true,
        });
      }

      if (path == '/medicamentos' && req.method == 'GET') {
        return _jsonResponse(200, {
          'consulta': req.url.queryParameters['busca'] ?? '',
          'total': 2,
          'resultados': [
            {
              'id': 1,
              'nome_canonico': 'MedAlfa 500mg',
              'principio_ativo': 'Alfamida Ficticia',
              'sinonimos': ['Alfacaps'],
            },
            {
              'id': 10,
              'nome_canonico': 'MedKapa 5mg',
              'principio_ativo': 'Kapavarina Ficticia',
              'sinonimos': ['Kapacoag'],
            },
          ],
          'base_conhecimento': {
            'fonte': 'Base Propria InteracaoMed',
            'versao': '0.3.0-motor-ficticio',
          },
        });
      }

      if (path == '/listas-medicamentos' && req.method == 'GET') {
        return _jsonResponse(200, {
          'listas': [
            {
              'id': 'lista-1',
              'profile_id': 'perfil-1',
              'nome': 'Lista Ficticia Rotina',
              'itens': [
                {
                  'id': 'item-1',
                  'medication_id': 1,
                  'nome_canonico': 'MedAlfa 500mg',
                  'principio_ativo': 'Alfamida Ficticia',
                  'sinonimos': ['Alfacaps'],
                  'posologia_observacao': null,
                  'atencao_especial_grupos':
                      includeSpecialAttention ? ['alzheimer'] : [],
                  'atencao_especial_gravidade_maxima':
                      includeSpecialAttention ? 'grave' : null,
                },
                {
                  'id': 'item-2',
                  'medication_id': 10,
                  'nome_canonico': 'MedKapa 5mg',
                  'principio_ativo': 'Kapavarina Ficticia',
                  'sinonimos': ['Kapacoag'],
                  'posologia_observacao': null,
                },
              ],
              'criado_em': '2026-12-10T00:00:00.000Z',
              'atualizado_em': '2026-12-10T00:00:00.000Z',
            },
          ],
          'base_conhecimento': {
            'fonte': 'Base Propria InteracaoMed',
            'versao': '0.3.0-motor-ficticio',
          },
        });
      }

      if (path == '/listas-medicamentos/lista-1/verificar-interacoes' &&
          req.method == 'POST') {
        return _jsonResponse(200, {
          'lista_id': 'lista-1',
          'lista_nome': 'Lista Ficticia Rotina',
          'perfil_id': 'perfil-1',
          'perfil_apelido': 'Perfil Ficticio Principal',
          'plano': planCode,
          'aviso_informativo':
              'Este aplicativo apenas informa e alerta com base em nossa base estruturada.',
          'base_conhecimento': {
            'fonte': 'Base Propria InteracaoMed',
            'versao': '0.3.0-motor-ficticio',
          },
          'alertas_graves_bloqueados': false,
          'resumo': {
            'total_medicamentos': 2,
            'total_pares_avaliados': 2,
            'graves': 2,
            'moderadas': 0,
            'leves': 0,
            'sem_interacao_conhecida': 1,
            'alertas_perfil': 1,
            'atencao_especial': includeSpecialAttention ? 1 : 0,
          },
          'atencao_especial': includeSpecialAttention
              ? [
                  {
                    'grupo': 'alzheimer',
                    'grupo_rotulo': 'Doença de Alzheimer',
                    'medicamento': {
                      'id': 1,
                      'nome_canonico': 'MedAlfa 500mg',
                      'principio_ativo': 'Alfamida Ficticia',
                    },
                    'gravidade': 'grave',
                    'resumo':
                        'Regra ficticia de teste para Alzheimer em MedAlfa 500mg.',
                    'nota_informativa':
                        'Informacao educativa ficticia de teste.',
                    'criterio':
                        'Condicao de atencao especial: Doenca de Alzheimer',
                    'source_name': 'Base Propria InteracaoMed',
                    'base_version': '0.3.0-motor-ficticio',
                    'fonte': 'Base Propria InteracaoMed',
                    'versao_base': '0.3.0-motor-ficticio',
                  },
                ]
              : [],
          'itens': [
            {
              'tipo': 'regra_alergia',
              'gravidade': 'grave',
              'encontrada': true,
              'medicamentos': [
                {
                  'id': 1,
                  'nome_canonico': 'MedAlfa 500mg',
                  'principio_ativo': 'Alfamida Ficticia',
                },
              ],
              'mensagem':
                  'Alerta ficticio de alergia: MedAlfa 500mg associado a sulfamida ficticia.',
              'nota_informativa':
                  'Informe suas alergias ao medico ou farmaceutico.',
              'regra_aplicada': {
                'tipo': 'alergia',
                'criterio': 'Alergia declarada: Sulfamida Ficticia',
              },
              'fonte': 'Base Propria InteracaoMed',
              'versao_base': '0.3.0-motor-ficticio',
            },
            {
              'tipo': 'par_medicamentos',
              'gravidade': 'grave',
              'encontrada': true,
              'medicamentos': [
                {
                  'id': 1,
                  'nome_canonico': 'MedAlfa 500mg',
                  'principio_ativo': 'Alfamida Ficticia',
                },
                {
                  'id': 10,
                  'nome_canonico': 'MedKapa 5mg',
                  'principio_ativo': 'Kapavarina Ficticia',
                },
              ],
              'mensagem':
                  'Alerta ficticio grave entre MedAlfa 500mg e MedKapa 5mg.',
              'nota_informativa': 'Consulte um medico ou farmaceutico.',
              'fonte': 'Base Propria InteracaoMed',
              'versao_base': '0.3.0-motor-ficticio',
            },
            {
              'tipo': 'par_medicamentos',
              'gravidade': 'nenhuma',
              'encontrada': false,
              'medicamentos': [
                {
                  'id': 1,
                  'nome_canonico': 'MedAlfa 500mg',
                  'principio_ativo': 'Alfamida Ficticia',
                },
                {
                  'id': 2,
                  'nome_canonico': 'MedBeta 20mg',
                  'principio_ativo': 'Betazol Ficticio',
                },
              ],
              'mensagem': 'sem interação conhecida nesta base',
              'nota_informativa':
                  'Ausencia de registro nesta base nao garante ausencia de risco.',
              'fonte': 'Base Propria InteracaoMed',
              'versao_base': '0.3.0-motor-ficticio',
            },
          ],
        });
      }

      if (path == '/listas-medicamentos/lista-1/relatorio-pdf' &&
          req.method == 'POST') {
        return _jsonResponse(403, {
          'codigo': 'RECURSO_EXIGE_PLANO_PAGO',
          'erro':
              'A exportacao do relatorio em PDF esta disponivel nos planos Premium, Familiar e Profissional.',
          'plano': 'gratuito',
          'alertas_graves_sempre_gratuitos': true,
        });
      }

      if (path == '/assinaturas/status' && req.method == 'GET') {
        return _jsonResponse(200, {
          'usuario_id': 'u-ficticio-1',
          'plano_efetivo': _planJson,
          'liberado_em_todas_plataformas': true,
          'assinaturas': [],
        });
      }

      return _jsonResponse(404, {'erro': 'Rota nao encontrada'});
    });
  }

  http.Response _jsonResponse(int statusCode, Map<String, dynamic> body) {
    return http.Response(
      jsonEncode(body),
      statusCode,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );
  }
}

void main() {
  testWidgets('Guarda de rota: sem login exibe apenas AuthScreen e exige LGPD antes de liberar o app',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final backend = _FakeBackend(consentActive: false);
    final storage = InMemoryTokenStorage();
    final apiClient = ApiClient(
      baseUrl: 'http://localhost:3333',
      httpClient: backend.buildClient(),
    );

    await tester.pumpWidget(
      InteracaoMedApp(
        healthService: _FakeHealthService(),
        apiClient: apiClient,
        tokenStorage: storage,
      ),
    );
    await tester.pumpAndSettle();

    // Sem login: apenas tela de login/cadastro
    expect(find.byKey(const ValueKey('auth-email-field')), findsOneWidget);
    expect(find.byKey(const ValueKey('bottom-navigation-bar')), findsNothing);
    expect(find.byKey(const ValueKey('side-navigation-rail')), findsNothing);

    // Faz login com conta sem consentimento LGPD ativo -> mostra tela LGPD obrigatoria
    await tester.enterText(
      find.byKey(const ValueKey('auth-email-field')),
      'ficticio@exemplo.test',
    );
    await tester.enterText(
      find.byKey(const ValueKey('auth-senha-field')),
      'SenhaFicticia#123',
    );
    await tester.tap(find.byKey(const ValueKey('auth-submit-button')));
    await tester.pumpAndSettle();

    expect(find.text('Consentimento LGPD obrigatório'), findsOneWidget);
    expect(find.byKey(const ValueKey('bottom-navigation-bar')), findsNothing);

    // Aceita termo LGPD -> libera o app principal
    final lgpdCheckbox = find.byKey(const ValueKey('lgpd-screen-checkbox'));
    await tester.ensureVisible(lgpdCheckbox);
    await tester.pumpAndSettle();
    await tester.tap(lgpdCheckbox);
    await tester.pumpAndSettle();
    final lgpdAccept = find.byKey(const ValueKey('lgpd-accept-button'));
    await tester.ensureVisible(lgpdAccept);
    await tester.pumpAndSettle();
    await tester.tap(lgpdAccept);
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('bottom-navigation-bar')), findsOneWidget);

    // Botao sair apaga o token e retorna para AuthScreen
    await tester.tap(find.byKey(const ValueKey('logout-button')));
    await tester.pumpAndSettle();
    expect(await storage.readToken(), isNull);
    expect(find.byKey(const ValueKey('auth-email-field')), findsOneWidget);
  });

  testWidgets('Mobile (390x844): navegacao inferior, verificacao com alerta grave gratuito, PDF 403 e limite 403 em perfis',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final backend = _FakeBackend(consentActive: true, planCode: 'gratuito');
    final storage = InMemoryTokenStorage('jwt-ficticio-valido');
    final apiClient = ApiClient(
      baseUrl: 'http://localhost:3333',
      httpClient: backend.buildClient(),
    );

    await tester.pumpWidget(
      InteracaoMedApp(
        healthService: _FakeHealthService(),
        apiClient: apiClient,
        tokenStorage: storage,
      ),
    );
    await tester.pumpAndSettle();

    // Navegacao inferior no mobile
    expect(find.byKey(const ValueKey('bottom-navigation-bar')), findsOneWidget);
    expect(find.byKey(const ValueKey('side-navigation-rail')), findsNothing);
    expect(find.textContaining('Aviso Informativo Obrigatório'), findsOneWidget);

    // Executa verificacao de interacoes no plano Gratuito
    await tester.tap(find.byKey(const ValueKey('run-verify-button')));
    await tester.pumpAndSettle();

    // Alerta grave visivel no Gratuito (Regra 3), par sem interacao (Regra 1) e fonte/versao (Regra 4)
    expect(find.text('GRAVE'), findsWidgets);
    expect(find.text('sem interação conhecida nesta base'), findsOneWidget);
    expect(find.textContaining('Base Propria InteracaoMed'), findsWidgets);
    expect(find.textContaining('0.3.0-motor-ficticio'), findsWidgets);

    // Tenta baixar PDF no Gratuito -> mostra 403 do servidor sem esconder alerta grave
    await tester.tap(find.byKey(const ValueKey('download-pdf-button')));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('exportacao do relatorio em PDF'),
      findsOneWidget,
    );
    expect(find.text('GRAVE'), findsWidgets);

    // Abre aba Perfis e verifica 403 de limite vindo do servidor
    await tester.tap(find.text('Perfis'));
    await tester.pumpAndSettle();
    expect(find.text('Perfil Ficticio Principal'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('new-profile-button')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('profile-apelido-field')),
      'Perfil Excedente',
    );
    await tester.tap(find.byKey(const ValueKey('profile-save-button')));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Limite de perfis de saude atingido'),
      findsOneWidget,
    );

    // Abre Base & API e valida Base & Regras + Status API
    await tester.tap(find.text('Base & API'));
    await tester.pumpAndSettle();
    expect(find.text('Transparência da Base de Conhecimento'), findsOneWidget);
    await tester.tap(find.text('Status API'));
    await tester.pumpAndSettle();
    expect(find.text('Status do Backend (GET /saude)'), findsOneWidget);
  });

  testWidgets('Web/Desktop (1280x800, modo escuro): navegacao lateral e planos autoritativos de GET /planos (Familiar = 6 perfis)',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final backend = _FakeBackend(consentActive: true, planCode: 'gratuito');
    final storage = InMemoryTokenStorage('jwt-ficticio-valido');
    final apiClient = ApiClient(
      baseUrl: 'http://localhost:3333',
      httpClient: backend.buildClient(),
    );

    await tester.pumpWidget(
      InteracaoMedApp(
        healthService: _FakeHealthService(),
        apiClient: apiClient,
        tokenStorage: storage,
        themeMode: ThemeMode.dark,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('side-navigation-rail')), findsOneWidget);
    expect(find.byKey(const ValueKey('bottom-navigation-bar')), findsNothing);
    expect(find.text('Layout Web'), findsOneWidget);

    // Abre Planos e confirma valores autoritativos de GET /planos (Familiar = 6 perfis)
    await tester.tap(find.text('Planos'));
    await tester.pumpAndSettle();

    expect(find.text('Planos e Assinatura'), findsOneWidget);
    expect(find.text('Familiar'), findsOneWidget);
    expect(find.text('Até 6 perfil(is) de saúde'), findsOneWidget);
    expect(find.text('Profissional'), findsOneWidget);
    expect(find.text('Até 50 perfil(is) de saúde'), findsOneWidget);
  });

  testWidgets('Token expirado (401) apaga token salvo e redireciona para login',
      (WidgetTester tester) async {
    final backend = _FakeBackend(rejectToken: true);
    final storage = InMemoryTokenStorage('jwt-expirado-ficticio');
    final apiClient = ApiClient(
      baseUrl: 'http://localhost:3333',
      httpClient: backend.buildClient(),
    );

    await tester.pumpWidget(
      InteracaoMedApp(
        healthService: _FakeHealthService(),
        apiClient: apiClient,
        tokenStorage: storage,
      ),
    );
    await tester.pumpAndSettle();

    expect(await storage.readToken(), isNull);
    expect(find.byKey(const ValueKey('auth-email-field')), findsOneWidget);
    expect(find.textContaining('sessão expirou'), findsOneWidget);
  });

  testWidgets('Atenção especial (Alzheimer e TEA): selos em Perfis/Listas, aviso LGPD para menor no formulário e seção separada no resultado',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final backend = _FakeBackend(
      consentActive: true,
      planCode: 'gratuito',
      includeSpecialAttention: true,
    );
    final storage = InMemoryTokenStorage('jwt-ficticio-valido');
    final apiClient = ApiClient(
      baseUrl: 'http://localhost:3333',
      httpClient: backend.buildClient(),
    );

    await tester.pumpWidget(
      InteracaoMedApp(
        healthService: _FakeHealthService(),
        apiClient: apiClient,
        tokenStorage: storage,
      ),
    );
    await tester.pumpAndSettle();

    // Resultado mostra secao separada "Atenção especial"
    await tester.tap(find.byKey(const ValueKey('run-verify-button')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('special-attention-section')), findsOneWidget);
    expect(find.text('Atenção especial: Alzheimer'), findsWidgets);
    expect(
      find.textContaining('Regra ficticia de teste para Alzheimer'),
      findsOneWidget,
    );

    // Listas exibe selo de atencao especial e destaca medicamento
    await tester.tap(find.text('Listas'));
    await tester.pumpAndSettle();
    expect(find.text('Atenção especial: Alzheimer'), findsWidgets);
    expect(find.text('Atenção especial: TEA'), findsOneWidget);

    // Perfis exibe selos, cuidador e checkboxes/aviso LGPD para menor no formulario
    await tester.tap(find.text('Perfis'));
    await tester.pumpAndSettle();
    expect(find.text('Atenção especial: Alzheimer'), findsOneWidget);
    expect(find.text('Atenção especial: TEA'), findsOneWidget);
    expect(find.textContaining('Cuidador Ficticio Responsavel'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('new-profile-button')));
    await tester.pumpAndSettle();
    expect(
      find.byKey(const ValueKey('profile-alzheimer-checkbox')),
      findsOneWidget,
    );
    expect(find.byKey(const ValueKey('profile-tea-checkbox')), findsOneWidget);
    expect(
      find.byKey(const ValueKey('profile-responsavel-field')),
      findsOneWidget,
    );

    // Digitar idade < 18 exibe aviso LGPD de responsavel legal
    await tester.enterText(
      find.byKey(const ValueKey('profile-idade-field')),
      '7',
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('Perfil de menor de idade (LGPD)'), findsOneWidget);
  });
}
