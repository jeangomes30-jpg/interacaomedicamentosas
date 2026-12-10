import 'package:material_ui/material_ui.dart';
import '../../core/services/health_service.dart';

class BaseRegrasScreen extends StatelessWidget {
  const BaseRegrasScreen({
    super.key,
    required this.healthStatus,
  });

  final HealthStatus? healthStatus;

  static const List<(IconData, String, String)> _principios = [
    (
      Icons.storage_outlined,
      'Base própria estruturada exclusiva',
      'O motor consulta somente a base estruturada. Pares fora da base retornam "sem interação conhecida nesta base".',
    ),
    (
      Icons.info_outline,
      'Somente informação e alerta',
      'O app nunca diagnostica, prescreve ou manda parar, trocar ou ajustar qualquer medicamento.',
    ),
    (
      Icons.shield_outlined,
      'Alerta grave nunca é pago',
      'Alertas graves permanecem acessíveis em qualquer plano, sem bloqueio comercial.',
    ),
    (
      Icons.history_edu_outlined,
      'Fonte, versão e revisão humana',
      'Todo resultado mostra a fonte e a versão da base, e nenhum alerta grave é removido automaticamente sem revisão humana.',
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 920),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Transparência da Base de Conhecimento',
                        style: theme.textTheme.headlineSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Fonte ativa: ${healthStatus?.baseFonte ?? 'Base Propria InteracaoMed'}',
                        style: theme.textTheme.bodyLarge,
                      ),
                      Text(
                        'Versão ativa: ${healthStatus?.baseVersao ?? 'aguardando API'}',
                        style: theme.textTheme.bodyMedium?.copyWith(
                          color: colors.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              ..._principios.map(
                (item) => Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Card(
                    child: ListTile(
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 8,
                      ),
                      leading: CircleAvatar(
                        backgroundColor: colors.secondaryContainer,
                        child: Icon(item.$1, color: colors.onSecondaryContainer),
                      ),
                      title: Text(
                        item.$2,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      subtitle: Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(item.$3),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
