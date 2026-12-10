import 'package:material_ui/material_ui.dart';
import '../../core/auth/auth_controller.dart';
import '../../core/services/api_client.dart';
import '../../core/widgets/informative_banner.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({
    super.key,
    required this.authController,
  });

  final AuthController authController;

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nomeController = TextEditingController();
  final _emailController = TextEditingController();
  final _senhaController = TextEditingController();

  bool _isSignup = false;
  bool _aceitouLgpd = false;
  bool _obscurePassword = true;
  bool _submitting = false;
  String? _errorMessage;

  static const String _lgpdSummary =
      'Autorizo o tratamento dos dados de saúde informados (idade, alergias, condições, '
      'gestação/lactação e listas de medicamentos) exclusivamente para consulta informativa '
      'de interações medicamentosas na base própria estruturada do InteracaoMed. '
      'Os dados sensíveis são armazenados criptografados em repouso e você pode revogar '
      'este consentimento a qualquer momento (LGPD — Lei nº 13.709/2018).';

  @override
  void dispose() {
    _nomeController.dispose();
    _emailController.dispose();
    _senhaController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    widget.authController.clearNotice();

    try {
      if (_isSignup) {
        await widget.authController.signup(
          nome: _nomeController.text,
          email: _emailController.text,
          senha: _senhaController.text,
          aceitarLgpd: _aceitouLgpd,
        );
      } else {
        await widget.authController.login(
          email: _emailController.text,
          senha: _senhaController.text,
        );
      }
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _errorMessage = err.message);
    } catch (_) {
      if (!mounted) return;
      setState(
        () => _errorMessage =
            'Não foi possível completar a solicitação. Tente novamente em instantes.',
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
    final notice = widget.authController.sessionNotice;

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      CircleAvatar(
                        radius: 26,
                        backgroundColor: colors.primaryContainer,
                        child: Icon(
                          Icons.health_and_safety,
                          size: 30,
                          color: colors.primary,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Flexible(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'InteracaoMed',
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.headlineSmall?.copyWith(
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            Text(
                              'Consulta informativa de interações',
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),
                  if (notice != null && notice.isNotEmpty) ...[
                    Card(
                      color: colors.secondaryContainer,
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Row(
                          children: [
                            Icon(Icons.info_outline,
                                color: colors.onSecondaryContainer),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                notice,
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  color: colors.onSecondaryContainer,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Form(
                        key: _formKey,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            SegmentedButton<bool>(
                              segments: const [
                                ButtonSegment<bool>(
                                  value: false,
                                  label: Text('Entrar'),
                                  icon: Icon(Icons.login),
                                ),
                                ButtonSegment<bool>(
                                  value: true,
                                  label: Text('Criar conta'),
                                  icon: Icon(Icons.person_add_alt_1),
                                ),
                              ],
                              selected: {_isSignup},
                              onSelectionChanged: _submitting
                                  ? null
                                  : (selection) {
                                      setState(() {
                                        _isSignup = selection.first;
                                        _errorMessage = null;
                                      });
                                    },
                            ),
                            const SizedBox(height: 20),
                            if (_isSignup) ...[
                              TextFormField(
                                key: const ValueKey('auth-nome-field'),
                                controller: _nomeController,
                                textInputAction: TextInputAction.next,
                                decoration: const InputDecoration(
                                  labelText: 'Nome completo ou apelido',
                                  prefixIcon: Icon(Icons.person_outline),
                                ),
                                validator: (value) {
                                  final v = value?.trim() ?? '';
                                  if (v.length < 2) {
                                    return 'Informe um nome com pelo menos 2 caracteres.';
                                  }
                                  return null;
                                },
                              ),
                              const SizedBox(height: 12),
                            ],
                            TextFormField(
                              key: const ValueKey('auth-email-field'),
                              controller: _emailController,
                              keyboardType: TextInputType.emailAddress,
                              textInputAction: TextInputAction.next,
                              decoration: const InputDecoration(
                                labelText: 'E-mail',
                                prefixIcon: Icon(Icons.email_outlined),
                              ),
                              validator: (value) {
                                final v = value?.trim() ?? '';
                                if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
                                    .hasMatch(v)) {
                                  return 'Informe um e-mail válido.';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 12),
                            TextFormField(
                              key: const ValueKey('auth-senha-field'),
                              controller: _senhaController,
                              obscureText: _obscurePassword,
                              textInputAction: TextInputAction.done,
                              onFieldSubmitted: (_) => _submit(),
                              decoration: InputDecoration(
                                labelText: 'Senha',
                                helperText: _isSignup
                                    ? 'Mínimo de 8 caracteres'
                                    : null,
                                prefixIcon: const Icon(Icons.lock_outline),
                                suffixIcon: IconButton(
                                  tooltip: _obscurePassword
                                      ? 'Mostrar senha'
                                      : 'Ocultar senha',
                                  onPressed: () => setState(
                                    () => _obscurePassword = !_obscurePassword,
                                  ),
                                  icon: Icon(
                                    _obscurePassword
                                        ? Icons.visibility_outlined
                                        : Icons.visibility_off_outlined,
                                  ),
                                ),
                              ),
                              validator: (value) {
                                final v = value ?? '';
                                if (_isSignup && v.length < 8) {
                                  return 'A senha deve ter pelo menos 8 caracteres.';
                                }
                                if (!_isSignup && v.isEmpty) {
                                  return 'Informe sua senha.';
                                }
                                return null;
                              },
                            ),
                            if (_isSignup) ...[
                              const SizedBox(height: 16),
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: colors.surfaceContainerLow,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(
                                    color: colors.outlineVariant,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Termo de Consentimento LGPD (versão 1.0.0)',
                                      style:
                                          theme.textTheme.labelLarge?.copyWith(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    const SizedBox(height: 6),
                                    Text(
                                      _lgpdSummary,
                                      style: theme.textTheme.bodySmall,
                                    ),
                                    const SizedBox(height: 6),
                                    CheckboxListTile(
                                      key: const ValueKey(
                                        'auth-lgpd-checkbox',
                                      ),
                                      contentPadding: EdgeInsets.zero,
                                      controlAffinity:
                                          ListTileControlAffinity.leading,
                                      value: _aceitouLgpd,
                                      onChanged: _submitting
                                          ? null
                                          : (v) => setState(
                                                () => _aceitouLgpd = v ?? false,
                                              ),
                                      title: Text(
                                        'Li e aceito o termo de consentimento LGPD para armazenar meus dados de saúde.',
                                        style: theme.textTheme.bodySmall
                                            ?.copyWith(
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                'Contas novas iniciam no plano Gratuito. Alertas graves são sempre gratuitos em todos os planos.',
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: colors.onSurfaceVariant,
                                ),
                              ),
                            ],
                            if (_errorMessage != null) ...[
                              const SizedBox(height: 12),
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: colors.errorContainer,
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Row(
                                  children: [
                                    Icon(Icons.error_outline,
                                        color: colors.onErrorContainer),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        _errorMessage!,
                                        style: theme.textTheme.bodySmall
                                            ?.copyWith(
                                          color: colors.onErrorContainer,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              key: const ValueKey('auth-submit-button'),
                              onPressed: _submitting ? null : _submit,
                              icon: _submitting
                                  ? const SizedBox(
                                      width: 18,
                                      height: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : Icon(
                                      _isSignup
                                          ? Icons.person_add
                                          : Icons.login,
                                    ),
                              label: Text(
                                _isSignup ? 'Criar conta gratuita' : 'Entrar',
                              ),
                            ),
                          ],
                        ),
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
      ),
    );
  }
}
