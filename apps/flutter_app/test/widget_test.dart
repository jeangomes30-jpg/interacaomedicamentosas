import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:interacaomed_app/app.dart';
import 'package:interacaomed_app/core/services/health_service.dart';

class _FakeHealthService extends HealthService {
  _FakeHealthService() : super(baseUrl: 'http://localhost:3000');

  @override
  Future<HealthStatus> fetchHealth() async {
    return const HealthStatus(
      apiUrl: 'http://localhost:3000/saude',
      httpStatus: 200,
      status: 'ok',
      servico: 'interacaomed-api',
      timestamp: '2026-12-10T00:00:00.000Z',
      bancoConfigurado: true,
      bancoStatus: 'conectado',
      latenciaMs: 5,
      baseFonte: 'Base Propria InteracaoMed',
      baseVersao: '0.1.0-inicial',
    );
  }
}

void main() {
  testWidgets('Usa navegacao inferior em viewport mobile (390x844)',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(InteracaoMedApp(healthService: _FakeHealthService()));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('bottom-navigation-bar')), findsOneWidget);
    expect(find.byKey(const ValueKey('side-navigation-rail')), findsNothing);
    expect(find.text('Layout Mobile'), findsOneWidget);
    expect(find.textContaining('Aviso Informativo Obrigatório'), findsOneWidget);

    await tester.tap(find.text('Status API'));
    await tester.pumpAndSettle();

    expect(find.text('Status do Backend (GET /saude)'), findsOneWidget);
    expect(find.text('Base Propria InteracaoMed'), findsOneWidget);
    expect(find.text('0.1.0-inicial'), findsOneWidget);
  });

  testWidgets('Usa navegacao lateral em viewport web/desktop (1280x800)',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(InteracaoMedApp(healthService: _FakeHealthService()));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('side-navigation-rail')), findsOneWidget);
    expect(find.byKey(const ValueKey('bottom-navigation-bar')), findsNothing);
    expect(find.text('Layout Web'), findsOneWidget);

    await tester.tap(find.text('Base & Regras'));
    await tester.pumpAndSettle();

    expect(find.text('Transparência da Base de Conhecimento'), findsOneWidget);
  });
}
