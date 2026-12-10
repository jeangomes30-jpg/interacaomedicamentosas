import 'package:material_ui/material_ui.dart';
import '../../core/auth/auth_controller.dart';
import '../../core/services/api_client.dart';
import '../../core/widgets/informative_banner.dart';

/// Tela obrigatoria de consentimento LGPD quando o usuario autenticado ainda nao
/// possui consentimento ativo para a versao atual do termo (bloqueia escrita).
class LgpdConsentScreen extends StatefulWidget {
  const LgpdConsentScreen({
    super.key,
    required this.authController,
  });

  final AuthController authController;

  @override
  State<LgpdConsentScreen> createState() => _LgpdConsentScreenState();
}

class _LgpdConsentScreenState extends State<LgpdConsentScreen> {
  bool _accepted = false;
  bool _submitting = false;
  String? _errorMessage;

  Future<void> _confirmConsent() async {
    if (!_accepted) {
      setState(
        () => _errorMessage =
            'Marque a caixa de aceite para registrar o consentimento LGPD.',
      );
      return;
    }

    setState(() {
      _submitting = true;
      _errorMessage = null;
    });

    try {
      await widget.authController.submitLgpdConsent(aceito: true);
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _errorMessage = err.message);
    } catch (_) {
      if (!mounted) return;
      setState(
        () => _errorMessage =
            'Não foi possível registrar o consentimento agora. Tente novamente.',
      );
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final versao = widget.authController.currentTermsVersion;
    final userName = widget.authController.user?.nome ?? '';

    return Scaffold(
      appBar: AppBar(
        title: const Text('Consentimento LGPD obrigatório'),
        actions: [
          TextButton.icon(
            onPressed: _submitting ? null : widget.authController.logout,
            icon: const Icon(Icons.logout),
            label: const Text('Sair'),
          ),
        ],
      ),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 640),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(Icons.privacy_tip_outlined,
                                color: colors.primary, size: 28),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                'Termo de Privacidade e Dados de Saúde',
                                style: theme.textTheme.titleLarge?.copyWith(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Chip(
                          visualDensity: VisualDensity.compact,
                          label: Text('Versão do termo: $versao'),
                        ),
                        const SizedBox(height: 12),
                        if (userName.isNotEmpty) ...[
                          Text(
                            'Olá, $userName. Para criar perfis de saúde, salvar listas de medicamentos e consultar interações, é obrigatório registrar seu consentimento LGPD ativo.',
                            style: theme.textTheme.bodyMedium,
                          ),
                          const SizedBox(height: 12),
                        ],
                        Text(
                          '• Finalidade: tratamento exclusivo para alertas informativos de interações medicamentosas a partir de nossa base própria estruturada.\n'
                          '• Segurança: todos os campos sensíveis de saúde (idade, alergias, condições, gestação/lactação e observações) são criptografados em repouso no servidor.\n'
                          '• Controle: seu aceite fica registrado com data e versão do termo e pode ser revogado a qualquer momento conforme a LGPD (Lei nº 13.709/2018).\n'
                          '• Alertas graves permanecem sempre gratuitos em qualquer plano.',
                          style: theme.textTheme.bodyMedium,
                        ),
                        const SizedBox(height: 16),
                        CheckboxListTile(
                          key: const ValueKey('lgpd-screen-checkbox'),
                          contentPadding: EdgeInsets.zero,
                          controlAffinity: ListTileControlAffinity.leading,
                          value: _accepted,
                          onChanged: _submitting
                              ? null
                              : (v) => setState(() => _accepted = v ?? false),
                          title: const Text(
                            'Li e concordo com o tratamento dos dados de saúde conforme este termo (LGPD).',
                          ),
                        ),
                        if (_errorMessage != null) ...[
                          const SizedBox(height: 10),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: colors.errorContainer,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Text(
                              _errorMessage!,
                              style: TextStyle(color: colors.onErrorContainer),
                            ),
                          ),
                        ],
                        const SizedBox(height: 16),
                        FilledButton.icon(
                          key: const ValueKey('lgpd-accept-button'),
                          onPressed: _submitting ? null : _confirmConsent,
                          icon: _submitting
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Icon(Icons.check_circle_outline),
                          label: const Text('Registrar consentimento e continuar'),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                const InformativeDisclaimerBanner(),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
