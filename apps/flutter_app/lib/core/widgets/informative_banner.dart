import 'package:material_ui/material_ui.dart';

/// Banner informativo obrigatorio (Regra 2 de REGRAS.md).
class InformativeDisclaimerBanner extends StatelessWidget {
  const InformativeDisclaimerBanner({
    super.key,
    this.customText,
  });

  static const String defaultText =
      'Este aplicativo apenas informa e alerta com base em nossa base própria estruturada. '
      'Ele nunca diagnostica, prescreve ou orienta conduta médica. '
      'Em caso de dúvida, procure um médico ou farmacêutico.';

  final String? customText;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return Card(
      color: colors.tertiaryContainer.withValues(alpha: 0.45),
      child: Padding(
        padding: const EdgeInsets.all(14),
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
                    (customText != null && customText!.trim().isNotEmpty)
                        ? customText!
                        : defaultText,
                    style: theme.textTheme.bodySmall,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
