import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import '../../core/auth/auth_controller.dart';
import '../../core/models/api_models.dart';
import '../../core/services/api_client.dart';
import '../../core/widgets/informative_banner.dart';

class PlanosScreen extends StatefulWidget {
  const PlanosScreen({
    super.key,
    required this.apiClient,
    required this.authController,
  });

  final ApiClient apiClient;
  final AuthController authController;

  @override
  State<PlanosScreen> createState() => _PlanosScreenState();
}

class _PlanosScreenState extends State<PlanosScreen> {
  List<PlanPolicyModel> _planos = const [];
  SubscriptionStatusResponse? _status;
  bool _loading = true;
  bool _processing = false;
  String? _errorMessage;
  String? _infoMessage;
  WebCheckoutResponse? _lastWebCheckout;

  // Campos para integracao real de recibo mobile (Google Play / App Store)
  String _selectedStore = 'google_play';
  String _selectedProductId = 'interacaomed_premium_mensal';
  final _purchaseTokenController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  @override
  void dispose() {
    _purchaseTokenController.dispose();
    super.dispose();
  }

  Future<void> _loadData() async {
    setState(() {
      _loading = true;
      _errorMessage = null;
    });

    try {
      final results = await Future.wait([
        widget.apiClient.getJson('/planos', authenticated: false),
        widget.apiClient.getJson('/assinaturas/status'),
      ]);
      if (!mounted) return;

      final planos = ((results[0]['planos'] as List<dynamic>?) ?? const [])
          .map((e) => PlanPolicyModel.fromJson(e as Map<String, dynamic>))
          .toList();
      final status = SubscriptionStatusResponse.fromJson(results[1]);

      await widget.authController.updatePlanFromStatus(status.planoEfetivo);
      if (!mounted) return;

      setState(() {
        _planos = planos;
        _status = status;
        _loading = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _errorMessage = err.message;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _errorMessage = 'Não foi possível carregar os planos e o status da assinatura.';
        _loading = false;
      });
    }
  }

  Future<void> _startWebCheckout({
    required String plano,
    required String metodo,
  }) async {
    setState(() {
      _processing = true;
      _errorMessage = null;
      _infoMessage = null;
      _lastWebCheckout = null;
    });

    try {
      final data = await widget.apiClient.postJson(
        '/assinaturas/web/checkout',
        body: {
          'plano': plano,
          'metodo': metodo,
        },
      );
      if (!mounted) return;

      final checkout = WebCheckoutResponse.fromJson(data);
      final isPlaceholderGateway =
          (checkout.checkoutUrl?.contains('exemplo.ficticio') ?? false) ||
          (checkout.pixCopiaECola?.endsWith('FICT') ?? false);

      setState(() {
        _lastWebCheckout = checkout;
        _infoMessage = isPlaceholderGateway
            ? 'Checkout criado em modo de preparação no servidor (status: pendente). '
                'O gateway real de pagamento Cartão/Pix ainda precisa ser conectado nas variáveis de ambiente do backend para processar cobranças reais — nenhuma cobrança foi efetuada.'
            : 'Checkout criado (status: pendente). Conclua o pagamento e clique em "Atualizar status da assinatura" para sincronizar nas duas plataformas.';
        _processing = false;
      });
      await _refreshStatusOnly();
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _errorMessage = err.message;
        _processing = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _errorMessage = 'Não foi possível iniciar o checkout web agora.';
        _processing = false;
      });
    }
  }

  Future<void> _validateMobileReceipt() async {
    final token = _purchaseTokenController.text.trim();
    if (token.isEmpty) {
      setState(
        () => _errorMessage =
            'Informe o token de compra emitido pela Google Play ou App Store para validação no servidor.',
      );
      return;
    }

    setState(() {
      _processing = true;
      _errorMessage = null;
      _infoMessage = null;
    });

    try {
      await widget.apiClient.postJson(
        '/assinaturas/mobile/validar-recibo',
        body: {
          'loja': _selectedStore,
          'produto_id': _selectedProductId,
          'purchase_token': token,
        },
      );
      await _refreshStatusOnly();
      if (!mounted) return;
      _purchaseTokenController.clear();
      setState(() {
        _infoMessage =
            'Recibo validado pelo servidor. Seu plano efetivo foi sincronizado para Mobile e Web com o mesmo login.';
        _processing = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _errorMessage = err.message;
        _processing = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _errorMessage = 'Não foi possível validar o recibo da loja agora.';
        _processing = false;
      });
    }
  }

  Future<void> _refreshStatusOnly() async {
    try {
      final data = await widget.apiClient.getJson('/assinaturas/status');
      if (!mounted) return;
      final status = SubscriptionStatusResponse.fromJson(data);
      await widget.authController.updatePlanFromStatus(status.planoEfetivo);
      if (!mounted) return;
      setState(() => _status = status);
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _errorMessage = err.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final activePlan = _status?.planoEfetivo ?? widget.authController.user?.plano;

    return RefreshIndicator(
      onRefresh: _loadData,
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 1020),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Wrap(
                    spacing: 12,
                    runSpacing: 10,
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Planos e Assinatura',
                            style: theme.textTheme.headlineSmall?.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          Text(
                            'Limites carregados diretamente do servidor (GET /planos). Assinar em uma plataforma libera na outra com o mesmo login.',
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: colors.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                      OutlinedButton.icon(
                        key: const ValueKey('refresh-subscription-button'),
                        onPressed: _loading ? null : _loadData,
                        icon: const Icon(Icons.sync),
                        label: const Text('Atualizar status'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  // Regra 3 em destaque permanente
                  Card(
                    color: colors.primaryContainer.withValues(alpha: 0.45),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Row(
                        children: [
                          Icon(Icons.shield_outlined, color: colors.primary),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              'Compromisso de segurança: alertas graves nunca ficam atrás de pagamento e aparecem em todos os planos, inclusive no Gratuito.',
                              style: theme.textTheme.bodyMedium?.copyWith(
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (_errorMessage != null) ...[
                    Card(
                      color: colors.errorContainer,
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Text(
                          _errorMessage!,
                          style: TextStyle(
                            color: colors.onErrorContainer,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (_infoMessage != null) ...[
                    Card(
                      color: colors.secondaryContainer,
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Text(
                          _infoMessage!,
                          style: TextStyle(
                            color: colors.onSecondaryContainer,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (_loading)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 48),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  else ...[
                    if (activePlan != null) ...[
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Seu plano atual: ${activePlan.nome}',
                                style: theme.textTheme.titleMedium?.copyWith(
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: [
                                  Chip(
                                    visualDensity: VisualDensity.compact,
                                    label: Text(
                                      'Perfis: até ${activePlan.maxPerfisSaude}',
                                    ),
                                  ),
                                  Chip(
                                    visualDensity: VisualDensity.compact,
                                    label: Text(
                                      'Listas/perfil: até ${activePlan.maxListasPorPerfil}',
                                    ),
                                  ),
                                  Chip(
                                    visualDensity: VisualDensity.compact,
                                    label: Text(
                                      'Meds/lista: até ${activePlan.maxMedicamentosPorLista}',
                                    ),
                                  ),
                                  Chip(
                                    visualDensity: VisualDensity.compact,
                                    label: Text(
                                      activePlan.permiteExportarPdf
                                          ? 'Relatório PDF: Liberado'
                                          : 'Relatório PDF: Planos pagos',
                                    ),
                                  ),
                                  const Chip(
                                    visualDensity: VisualDensity.compact,
                                    label: Text('Alertas graves: Liberados'),
                                  ),
                                ],
                              ),
                              if (_status != null &&
                                  _status!.assinaturas.isNotEmpty) ...[
                                const SizedBox(height: 12),
                                Text(
                                  'Registros de assinatura vinculados à sua conta',
                                  style: theme.textTheme.labelLarge?.copyWith(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                ..._status!.assinaturas.map(
                                  (sub) => Padding(
                                    padding: const EdgeInsets.only(bottom: 4),
                                    child: Text(
                                      '• ${sub.plano} (${sub.canal}) — status: ${sub.status}',
                                      style: theme.textTheme.bodySmall,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                    ],
                    // Grade responsiva dos 4 planos retornados por GET /planos
                    Text(
                      'Planos disponíveis (fonte autoritativa do servidor)',
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 10),
                    LayoutBuilder(
                      builder: (context, constraints) {
                        final isWide = constraints.maxWidth >= 700;
                        final cardWidth = isWide
                            ? (constraints.maxWidth - 12) / 2
                            : constraints.maxWidth;
                        return Wrap(
                          spacing: 12,
                          runSpacing: 12,
                          children: _planos.map((plan) {
                            final isCurrent =
                                activePlan?.codigo == plan.codigo;
                            final isPaid = plan.codigo != 'gratuito';
                            return SizedBox(
                              width: cardWidth,
                              child: Card(
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  side: BorderSide(
                                    color: isCurrent
                                        ? colors.primary
                                        : colors.outlineVariant,
                                    width: isCurrent ? 2 : 1,
                                  ),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.all(16),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Expanded(
                                            child: Text(
                                              plan.nome,
                                              style: theme.textTheme.titleLarge
                                                  ?.copyWith(
                                                fontWeight: FontWeight.w800,
                                              ),
                                            ),
                                          ),
                                          if (isCurrent)
                                            Chip(
                                              visualDensity:
                                                  VisualDensity.compact,
                                              backgroundColor:
                                                  colors.primaryContainer,
                                              label: const Text('Atual'),
                                            ),
                                        ],
                                      ),
                                      const SizedBox(height: 10),
                                      _PlanFeatureLine(
                                        text:
                                            'Até ${plan.maxPerfisSaude} perfil(is) de saúde',
                                      ),
                                      _PlanFeatureLine(
                                        text:
                                            'Até ${plan.maxListasPorPerfil} lista(s) por perfil',
                                      ),
                                      _PlanFeatureLine(
                                        text:
                                            'Até ${plan.maxMedicamentosPorLista} medicamentos por lista',
                                      ),
                                      _PlanFeatureLine(
                                        text: plan.permiteExportarPdf
                                            ? 'Relatório da consulta em PDF incluído'
                                            : 'Relatório PDF apenas nos planos pagos',
                                        included: plan.permiteExportarPdf,
                                      ),
                                      const _PlanFeatureLine(
                                        text:
                                            'Alertas graves sempre liberados (Regra 3)',
                                      ),
                                      if (isPaid) ...[
                                        const SizedBox(height: 12),
                                        Wrap(
                                          spacing: 8,
                                          runSpacing: 8,
                                          children: [
                                            FilledButton.tonalIcon(
                                              key: ValueKey(
                                                'checkout-pix-${plan.codigo}',
                                              ),
                                              onPressed: _processing
                                                  ? null
                                                  : () => _startWebCheckout(
                                                        plano: plan.codigo,
                                                        metodo: 'pix',
                                                      ),
                                              icon: const Icon(
                                                Icons.pix_outlined,
                                                size: 18,
                                              ),
                                              label: const Text('Web • Pix'),
                                            ),
                                            OutlinedButton.icon(
                                              key: ValueKey(
                                                'checkout-cartao-${plan.codigo}',
                                              ),
                                              onPressed: _processing
                                                  ? null
                                                  : () => _startWebCheckout(
                                                        plano: plan.codigo,
                                                        metodo: 'cartao',
                                                      ),
                                              icon: const Icon(
                                                Icons.credit_card,
                                                size: 18,
                                              ),
                                              label: const Text('Web • Cartão'),
                                            ),
                                          ],
                                        ),
                                      ],
                                    ],
                                  ),
                                ),
                              ),
                            );
                          }).toList(),
                        );
                      },
                    ),
                    if (_lastWebCheckout != null) ...[
                      const SizedBox(height: 16),
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Checkout Web iniciado (${_lastWebCheckout!.assinatura.plano} • ${_lastWebCheckout!.metodo})',
                                style: theme.textTheme.titleSmall?.copyWith(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                'Status no servidor: ${_lastWebCheckout!.assinatura.status}',
                                style: theme.textTheme.bodySmall,
                              ),
                              if (_lastWebCheckout!.checkoutUrl != null) ...[
                                const SizedBox(height: 8),
                                SelectableText(
                                  'URL de pagamento: ${_lastWebCheckout!.checkoutUrl}',
                                ),
                              ],
                              if (_lastWebCheckout!.pixCopiaECola != null) ...[
                                const SizedBox(height: 8),
                                SelectableText(
                                  'Pix copia e cola: ${_lastWebCheckout!.pixCopiaECola}',
                                ),
                                const SizedBox(height: 8),
                                OutlinedButton.icon(
                                  onPressed: () async {
                                    await Clipboard.setData(
                                      ClipboardData(
                                        text: _lastWebCheckout!.pixCopiaECola!,
                                      ),
                                    );
                                    if (!context.mounted) return;
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text(
                                          'Código Pix copiado para a área de transferência.',
                                        ),
                                      ),
                                    );
                                  },
                                  icon: const Icon(Icons.copy, size: 18),
                                  label: const Text('Copiar código Pix'),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),
                    // Secao transparente de cobrança em duas vias (Lojas Mobile e Gateway Web)
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Icon(Icons.storefront_outlined,
                                    color: colors.primary),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    'Assinatura via Lojas Mobile (Google Play / App Store)',
                                    style:
                                        theme.textTheme.titleMedium?.copyWith(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Text(
                              'Status da integração de cobrança real: os endpoints do servidor '
                              '(POST /assinaturas/mobile/validar-recibo e POST /assinaturas/web/checkout) '
                              'estão prontos para sincronizar o mesmo login entre Mobile e Web, mas a compra '
                              'direta nas lojas e no gateway real ainda depende da conexão das credenciais '
                              'da Google Play Developer API, App Store Server API e do provedor Cartão/Pix no backend.',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 12,
                              runSpacing: 12,
                              children: [
                                SizedBox(
                                  width: 220,
                                  child: DropdownButtonFormField<String>(
                                    initialValue: _selectedStore,
                                    isExpanded: true,
                                    decoration: const InputDecoration(
                                      labelText: 'Loja',
                                    ),
                                    items: const [
                                      DropdownMenuItem(
                                        value: 'google_play',
                                        child: Text('Google Play'),
                                      ),
                                      DropdownMenuItem(
                                        value: 'app_store',
                                        child: Text('App Store'),
                                      ),
                                    ],
                                    onChanged: _processing
                                        ? null
                                        : (v) => setState(
                                              () => _selectedStore =
                                                  v ?? 'google_play',
                                            ),
                                  ),
                                ),
                                SizedBox(
                                  width: 280,
                                  child: DropdownButtonFormField<String>(
                                    initialValue: _selectedProductId,
                                    isExpanded: true,
                                    decoration: const InputDecoration(
                                      labelText: 'Produto da loja (SKU)',
                                    ),
                                    items: const [
                                      DropdownMenuItem(
                                        value: 'interacaomed_premium_mensal',
                                        child: Text('Premium Mensal'),
                                      ),
                                      DropdownMenuItem(
                                        value: 'interacaomed_familiar_mensal',
                                        child: Text('Familiar Mensal'),
                                      ),
                                      DropdownMenuItem(
                                        value:
                                            'interacaomed_profissional_mensal',
                                        child: Text('Profissional Mensal'),
                                      ),
                                    ],
                                    onChanged: _processing
                                        ? null
                                        : (v) => setState(
                                              () => _selectedProductId = v ??
                                                  'interacaomed_premium_mensal',
                                            ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              key: const ValueKey('mobile-receipt-token-field'),
                              controller: _purchaseTokenController,
                              decoration: const InputDecoration(
                                labelText: 'Token do recibo da loja (purchase_token)',
                                hintText:
                                    'Preenchido apenas com recibo real emitido pela loja',
                              ),
                            ),
                            const SizedBox(height: 12),
                            FilledButton.tonalIcon(
                              key: const ValueKey(
                                'validate-mobile-receipt-button',
                              ),
                              onPressed:
                                  _processing ? null : _validateMobileReceipt,
                              icon: const Icon(Icons.verified_outlined),
                              label: const Text(
                                'Validar recibo da loja no servidor',
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  const InformativeDisclaimerBanner(),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _PlanFeatureLine extends StatelessWidget {
  const _PlanFeatureLine({
    required this.text,
    this.included = true,
  });

  final String text;
  final bool included;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        children: [
          Icon(
            included ? Icons.check_circle_outline : Icons.remove_circle_outline,
            size: 18,
            color: included ? colors.primary : colors.onSurfaceVariant,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ),
        ],
      ),
    );
  }
}
