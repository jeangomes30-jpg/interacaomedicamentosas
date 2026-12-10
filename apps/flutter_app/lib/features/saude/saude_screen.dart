import 'package:material_ui/material_ui.dart';
import '../../core/services/health_service.dart';

class SaudeScreen extends StatelessWidget {
  const SaudeScreen({
    super.key,
    required this.healthStatus,
    required this.loading,
    required this.onRefresh,
  });

  final HealthStatus? healthStatus;
  final bool loading;
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final status = healthStatus;

    final Color badgeColor;
    final String badgeText;
    if (status == null) {
      badgeColor = colors.secondaryContainer;
      badgeText = 'Verificando...';
    } else if (status.isOk) {
      badgeColor = const Color(0xFFD1FAE5);
      badgeText = 'Operacional (HTTP ${status.httpStatus})';
    } else if (status.isApiReachable) {
      badgeColor = const Color(0xFFFEF3C7);
      badgeText = 'API online / Banco ${status.bancoStatus} (HTTP ${status.httpStatus})';
    } else {
      badgeColor = colors.errorContainer;
      badgeText = 'API indisponível';
    }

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
                      Wrap(
                        spacing: 12,
                        runSpacing: 12,
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            'Status do Backend (GET /saude)',
                            style: theme.textTheme.headlineSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          FilledButton.icon(
                            onPressed: loading ? null : onRefresh,
                            icon: loading
                                ? const SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  )
                                : const Icon(Icons.refresh),
                            label: const Text('Atualizar'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 16),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          color: badgeColor,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          badgeText,
                          style: theme.textTheme.labelLarge?.copyWith(
                            fontWeight: FontWeight.w700,
                            color: Colors.black87,
                          ),
                        ),
                      ),
                      const SizedBox(height: 20),
                      if (status != null) ...[
                        _InfoRow(label: 'Endpoint', value: status.apiUrl),
                        _InfoRow(label: 'Serviço', value: status.servico),
                        _InfoRow(label: 'Status geral', value: status.status),
                        _InfoRow(
                          label: 'PostgreSQL',
                          value: status.latenciaMs != null
                              ? '${status.bancoStatus} (${status.latenciaMs} ms)'
                              : status.bancoStatus,
                        ),
                        if (status.bancoDetalhe != null)
                          _InfoRow(
                            label: 'Detalhe do banco',
                            value: status.bancoDetalhe!,
                          ),
                        _InfoRow(label: 'Fonte da base', value: status.baseFonte),
                        _InfoRow(label: 'Versão da base', value: status.baseVersao),
                        _InfoRow(label: 'Timestamp', value: status.timestamp),
                        if (status.erroRede != null)
                          _InfoRow(label: 'Erro de rede', value: status.erroRede!),
                      ],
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

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 140,
            child: Text(
              label,
              style: theme.textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w600,
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
          Expanded(
            child: SelectableText(
              value,
              style: theme.textTheme.bodyMedium,
            ),
          ),
        ],
      ),
    );
  }
}
