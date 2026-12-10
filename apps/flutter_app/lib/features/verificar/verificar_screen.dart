import 'package:material_ui/material_ui.dart';
import '../../core/services/health_service.dart';

class VerificarScreen extends StatelessWidget {
  const VerificarScreen({
    super.key,
    required this.healthStatus,
    required this.loadingHealth,
    required this.onRefreshHealth,
    required this.onOpenHealthTab,
  });

  final HealthStatus? healthStatus;
  final bool loadingHealth;
  final VoidCallback onRefreshHealth;
  final VoidCallback onOpenHealthTab;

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
                color: colors.primaryContainer.withValues(alpha: 0.45),
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(Icons.medication_liquid_outlined,
                              color: colors.primary, size: 28),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Text(
                              'Consulta de Interações Medicamentosas',
                              style: theme.textTheme.headlineSmall?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'Aplicativo único para Android, iOS e Web conectado à nossa base própria estruturada. '
                        'O motor de consulta será habilitado nas próximas etapas seguindo rigorosamente o REGRAS.md.',
                        style: theme.textTheme.bodyMedium,
                      ),
                      const SizedBox(height: 16),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          Chip(
                            avatar: const Icon(Icons.storage_outlined, size: 18),
                            label: Text(
                              'Fonte: ${healthStatus?.baseFonte ?? 'Base Propria InteracaoMed'}',
                            ),
                          ),
                          Chip(
                            avatar: const Icon(Icons.tag_outlined, size: 18),
                            label: Text(
                              'Versão: ${healthStatus?.baseVersao ?? 'aguardando API'}',
                            ),
                          ),
                          const Chip(
                            avatar: Icon(Icons.warning_amber_rounded, size: 18),
                            label: Text('Alertas graves sempre gratuitos'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Card(
                color: colors.tertiaryContainer.withValues(alpha: 0.45),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(Icons.info_outline, color: colors.onTertiaryContainer),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Aviso Informativo Obrigatório',
                              style: theme.textTheme.titleSmall?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Este aplicativo apenas informa e alerta com base em dados estruturados. '
                              'Ele nunca diagnostica, prescreve ou orienta a interromper, trocar ou ajustar qualquer medicamento. '
                              'Em caso de dúvida, consulte um médico ou farmacêutico.',
                              style: theme.textTheme.bodyMedium,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Conexão com o Backend (/saude)',
                              style: theme.textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          IconButton(
                            tooltip: 'Atualizar status',
                            onPressed: loadingHealth ? null : onRefreshHealth,
                            icon: loadingHealth
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  )
                                : const Icon(Icons.refresh),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        healthStatus == null
                            ? 'Verificando disponibilidade da API...'
                            : 'API: ${healthStatus!.status} • PostgreSQL: ${healthStatus!.bancoStatus}',
                        style: theme.textTheme.bodyLarge,
                      ),
                      const SizedBox(height: 12),
                      FilledButton.tonalIcon(
                        onPressed: onOpenHealthTab,
                        icon: const Icon(Icons.monitor_heart_outlined),
                        label: const Text('Ver detalhes de /saude'),
                      ),
                    ],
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
