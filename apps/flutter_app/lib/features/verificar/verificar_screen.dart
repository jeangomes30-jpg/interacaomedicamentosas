import 'package:material_ui/material_ui.dart';
import '../../core/models/api_models.dart';
import '../../core/services/api_client.dart';
import '../../core/services/pdf_downloader.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/informative_banner.dart';

class VerificarScreen extends StatefulWidget {
  const VerificarScreen({
    super.key,
    required this.apiClient,
    this.initialListId,
    this.autoVerifyTrigger = 0,
    required this.onOpenListsTab,
    required this.onOpenPlansTab,
  });

  final ApiClient apiClient;
  final String? initialListId;
  final int autoVerifyTrigger;
  final VoidCallback onOpenListsTab;
  final VoidCallback onOpenPlansTab;

  @override
  State<VerificarScreen> createState() => _VerificarScreenState();
}

class _VerificarScreenState extends State<VerificarScreen> {
  List<MedicationListModel> _listas = const [];
  String? _selectedListId;
  InteractionEvaluationResponse? _result;
  bool _loadingLists = true;
  bool _verifying = false;
  bool _downloadingPdf = false;
  String? _errorMessage;
  String? _pdfMessage;
  bool _pdfRequiresUpgrade = false;

  @override
  void initState() {
    super.initState();
    _selectedListId = widget.initialListId;
    _loadLists(autoVerify: widget.initialListId != null);
  }

  @override
  void didUpdateWidget(covariant VerificarScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.autoVerifyTrigger != oldWidget.autoVerifyTrigger &&
        widget.initialListId != null) {
      _selectedListId = widget.initialListId;
      _loadLists(autoVerify: true);
    }
  }

  Future<void> _loadLists({bool autoVerify = false}) async {
    setState(() {
      _loadingLists = true;
      _errorMessage = null;
    });

    try {
      final data = await widget.apiClient.getJson('/listas-medicamentos');
      if (!mounted) return;
      final listas = ((data['listas'] as List<dynamic>?) ?? const [])
          .map((e) => MedicationListModel.fromJson(e as Map<String, dynamic>))
          .toList();

      String? selected = _selectedListId;
      if (selected == null || !listas.any((l) => l.id == selected)) {
        selected = listas.isNotEmpty ? listas.first.id : null;
      }

      setState(() {
        _listas = listas;
        _selectedListId = selected;
        _loadingLists = false;
      });

      if (autoVerify && selected != null) {
        await _verifySelectedList();
      }
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _errorMessage = err.message;
        _loadingLists = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _errorMessage = 'Não foi possível carregar suas listas de medicamentos.';
        _loadingLists = false;
      });
    }
  }

  Future<void> _verifySelectedList() async {
    final listId = _selectedListId;
    if (listId == null) return;

    setState(() {
      _verifying = true;
      _errorMessage = null;
      _pdfMessage = null;
      _pdfRequiresUpgrade = false;
    });

    try {
      final data = await widget.apiClient.postJson(
        '/listas-medicamentos/$listId/verificar-interacoes',
      );
      if (!mounted) return;
      setState(() {
        _result = InteractionEvaluationResponse.fromJson(data);
        _verifying = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _errorMessage = err.message;
        _verifying = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _errorMessage =
            'Não foi possível consultar as interações agora. Tente novamente em instantes.';
        _verifying = false;
      });
    }
  }

  Future<void> _downloadPdf() async {
    final listId = _result?.listaId ?? _selectedListId;
    if (listId == null) return;

    setState(() {
      _downloadingPdf = true;
      _pdfMessage = null;
      _pdfRequiresUpgrade = false;
    });

    try {
      final file = await widget.apiClient.postBinary(
        '/listas-medicamentos/$listId/relatorio-pdf',
        fallbackFilename: 'relatorio-interacoes-$listId.pdf',
      );
      final savedNotice = await saveOrDownloadPdf(
        bytes: file.bytes,
        filename: file.filename,
      );
      if (!mounted) return;
      setState(() {
        _pdfMessage = savedNotice;
        _pdfRequiresUpgrade = false;
        _downloadingPdf = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _pdfMessage = err.message;
        _pdfRequiresUpgrade = err.isPlanLimit;
        _downloadingPdf = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _pdfMessage =
            'Não foi possível gerar o relatório em PDF agora. Tente novamente.';
        _pdfRequiresUpgrade = false;
        _downloadingPdf = false;
      });
    }
  }

  String _severityLabel(String gravidade) {
    return switch (gravidade.toLowerCase()) {
      'grave' => 'GRAVE',
      'moderada' => 'MODERADA',
      'leve' => 'LEVE',
      _ => 'SEM INTERAÇÃO CONHECIDA',
    };
  }

  String _ruleTypeLabel(String tipo) {
    return switch (tipo) {
      'regra_alergia' => 'Regra de perfil • Alergia',
      'regra_idade' => 'Regra de perfil • Idade',
      'regra_gestacao' => 'Regra de perfil • Gestação/Lactação',
      'regra_rim' => 'Regra de perfil • Rim',
      'regra_figado' => 'Regra de perfil • Fígado',
      _ => 'Interação entre medicamentos',
    };
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final severityPalette = AppTheme.severityOf(context);

    return RefreshIndicator(
      onRefresh: () => _loadLists(autoVerify: _result != null),
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 960),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Verificação de Interações',
                    style: theme.textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Consulta exclusiva à nossa base própria estruturada. Alertas graves aparecem em destaque em todos os planos.',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 16),
                  const InformativeDisclaimerBanner(),
                  const SizedBox(height: 16),
                  if (_loadingLists)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 40),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  else if (_listas.isEmpty)
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          children: [
                            Icon(Icons.medication_outlined,
                                size: 42, color: colors.primary),
                            const SizedBox(height: 12),
                            Text(
                              'Nenhuma lista disponível para verificação',
                              style: theme.textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 6),
                            const Text(
                              'Cadastre um perfil de saúde e crie uma lista com medicamentos da base própria para verificar interações.',
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: widget.onOpenListsTab,
                              icon: const Icon(Icons.format_list_bulleted),
                              label: const Text('Ir para Listas'),
                            ),
                          ],
                        ),
                      ),
                    )
                  else
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            DropdownButtonFormField<String>(
                              key: const ValueKey('verify-list-selector'),
                              initialValue: _selectedListId,
                              isExpanded: true,
                              decoration: const InputDecoration(
                                labelText: 'Lista de medicamentos',
                                prefixIcon: Icon(Icons.medication_outlined),
                              ),
                              items: _listas
                                  .map(
                                    (l) => DropdownMenuItem(
                                      value: l.id,
                                      child: Text(
                                        '${l.nome} (${l.itens.length} itens)',
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ),
                                  )
                                  .toList(),
                              onChanged: _verifying
                                  ? null
                                  : (value) =>
                                      setState(() => _selectedListId = value),
                            ),
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 10,
                              runSpacing: 10,
                              children: [
                                FilledButton.icon(
                                  key: const ValueKey('run-verify-button'),
                                  onPressed:
                                      (_verifying || _selectedListId == null)
                                          ? null
                                          : _verifySelectedList,
                                  icon: _verifying
                                      ? const SizedBox(
                                          width: 16,
                                          height: 16,
                                          child: CircularProgressIndicator(
                                            strokeWidth: 2,
                                          ),
                                        )
                                      : const Icon(Icons.science_outlined),
                                  label: const Text('Verificar interações'),
                                ),
                                if (_result != null)
                                  OutlinedButton.icon(
                                    key: const ValueKey('download-pdf-button'),
                                    onPressed:
                                        _downloadingPdf ? null : _downloadPdf,
                                    icon: _downloadingPdf
                                        ? const SizedBox(
                                            width: 16,
                                            height: 16,
                                            child: CircularProgressIndicator(
                                              strokeWidth: 2,
                                            ),
                                          )
                                        : const Icon(Icons.picture_as_pdf),
                                    label:
                                        const Text('Baixar relatório em PDF'),
                                  ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  if (_errorMessage != null) ...[
                    const SizedBox(height: 12),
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
                  ],
                  if (_pdfMessage != null) ...[
                    const SizedBox(height: 12),
                    Card(
                      color: _pdfRequiresUpgrade
                          ? colors.secondaryContainer
                          : colors.primaryContainer.withValues(alpha: 0.5),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _pdfMessage!,
                              style: theme.textTheme.bodyMedium?.copyWith(
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            if (_pdfRequiresUpgrade) ...[
                              const SizedBox(height: 10),
                              Wrap(
                                spacing: 10,
                                runSpacing: 8,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  FilledButton.tonalIcon(
                                    key: const ValueKey(
                                      'pdf-upgrade-button',
                                    ),
                                    onPressed: widget.onOpenPlansTab,
                                    icon: const Icon(
                                      Icons.workspace_premium_outlined,
                                    ),
                                    label: const Text('Ver planos'),
                                  ),
                                  Text(
                                    'A visualização dos alertas graves abaixo permanece sempre gratuita.',
                                    style: theme.textTheme.bodySmall,
                                  ),
                                ],
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ],
                  if (_result != null) ...[
                    const SizedBox(height: 16),
                    _buildResultHeader(context, _result!),
                    if (_result!.atencaoEspecial.isNotEmpty) ...[
                      const SizedBox(height: 16),
                      _buildSpecialAttentionSection(
                        context,
                        _result!.atencaoEspecial,
                        severityPalette,
                      ),
                    ],
                    const SizedBox(height: 12),
                    if (_result!.atencaoEspecial.isNotEmpty &&
                        _result!.itens.isNotEmpty) ...[
                      Text(
                        'Interações entre medicamentos e regras gerais',
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 8),
                    ],
                    if (_result!.itens.isEmpty &&
                        _result!.atencaoEspecial.isEmpty)
                      const Card(
                        child: Padding(
                          padding: EdgeInsets.all(16),
                          child: Text(
                            'Adicione pelo menos dois medicamentos ou preencha condições no perfil para avaliar pares e regras.',
                          ),
                        ),
                      )
                    else
                      ..._result!.itens.map(
                        (item) => Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: _buildResultItemCard(
                            context,
                            item,
                            severityPalette.forSeverity(item.gravidade),
                          ),
                        ),
                      ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildResultHeader(
    BuildContext context,
    InteractionEvaluationResponse res,
  ) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final palette = AppTheme.severityOf(context);

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Resultado: ${res.listaNome}',
              style: theme.textTheme.titleLarge?.copyWith(
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              'Perfil: ${res.perfilApelido} • Plano: ${res.plano}',
              style: theme.textTheme.bodySmall?.copyWith(
                color: colors.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                Chip(
                  visualDensity: VisualDensity.compact,
                  avatar: const Icon(Icons.storage_outlined, size: 16),
                  label: Text('Fonte: ${res.baseConhecimento.fonte}'),
                ),
                Chip(
                  visualDensity: VisualDensity.compact,
                  avatar: const Icon(Icons.tag_outlined, size: 16),
                  label: Text('Versão: ${res.baseConhecimento.versao}'),
                ),
                _SummaryBadge(
                  label: 'Graves: ${res.resumo.graves}',
                  colors: palette.grave,
                ),
                _SummaryBadge(
                  label: 'Moderadas: ${res.resumo.moderadas}',
                  colors: palette.moderada,
                ),
                _SummaryBadge(
                  label: 'Leves: ${res.resumo.leves}',
                  colors: palette.leve,
                ),
                _SummaryBadge(
                  label:
                      'Sem interação conhecida: ${res.resumo.semInteracaoConhecida}',
                  colors: palette.nenhuma,
                ),
                if (res.resumo.atencaoEspecial > 0)
                  _SummaryBadge(
                    label: 'Atenção especial: ${res.resumo.atencaoEspecial}',
                    colors: palette.grave,
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSpecialAttentionSection(
    BuildContext context,
    List<SpecialAttentionItemModel> items,
    AppSeverityPalette severityPalette,
  ) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return Column(
      key: const ValueKey('special-attention-section'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Icon(Icons.health_and_safety_outlined, color: colors.primary),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                'Atenção especial',
                style: theme.textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Text(
          'Avisos registrados na nossa base própria para perfis com Doença de Alzheimer ou TEA. Este app apenas informa — procure o médico ou farmacêutico antes de qualquer mudança no tratamento.',
          style: theme.textTheme.bodySmall?.copyWith(
            color: colors.onSurfaceVariant,
          ),
        ),
        const SizedBox(height: 10),
        ...items.map((item) {
          final sevColors = severityPalette.forSeverity(item.gravidade);
          final isGrave = item.gravidade.toLowerCase() == 'grave';
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Card(
              color: sevColors.background,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
                side: BorderSide(
                  color: sevColors.border,
                  width: isGrave ? 2 : 1.5,
                ),
              ),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: sevColors.badgeBackground,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            _severityLabel(item.gravidade),
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: sevColors.badgeForeground,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: colors.tertiaryContainer,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            SpecialConditionCodes.badgeLabelForGroup(
                              item.grupo,
                            ),
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: colors.onTertiaryContainer,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      '${item.medicamento.nomeCanonico} (${item.medicamento.principioAtivo})',
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w800,
                        color: sevColors.foreground,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      item.resumo,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: sevColors.foreground,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (item.criterio.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(
                        item.criterio,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: sevColors.foreground,
                        ),
                      ),
                    ],
                    if (item.notaInformativa.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(
                        item.notaInformativa,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: sevColors.foreground.withValues(alpha: 0.9),
                        ),
                      ),
                    ],
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color:
                            sevColors.badgeBackground.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.local_hospital_outlined,
                            size: 18,
                            color: sevColors.foreground,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'Este app apenas informa — procure o médico ou farmacêutico antes de qualquer mudança no tratamento.',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: sevColors.foreground,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 12,
                      runSpacing: 4,
                      children: [
                        Text(
                          'Fonte: ${item.sourceName}',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: sevColors.foreground.withValues(alpha: 0.85),
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Text(
                          'Versão da base: ${item.baseVersion}',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: sevColors.foreground.withValues(alpha: 0.85),
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          );
        }),
      ],
    );
  }

  Widget _buildResultItemCard(
    BuildContext context,
    InteractionResultItem item,
    SeverityColors sevColors,
  ) {
    final theme = Theme.of(context);
    final isGrave = item.gravidade.toLowerCase() == 'grave';
    final medsTitle =
        item.medicamentos.map((m) => m.nomeCanonico).join('  +  ');

    return Card(
      color: sevColors.background,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(
          color: sevColors.border,
          width: isGrave ? 2 : 1,
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: sevColors.badgeBackground,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    _severityLabel(item.gravidade),
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: sevColors.badgeForeground,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.4,
                    ),
                  ),
                ),
                Text(
                  _ruleTypeLabel(item.tipo),
                  style: theme.textTheme.labelMedium?.copyWith(
                    color: sevColors.foreground,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              medsTitle,
              style: theme.textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w800,
                color: sevColors.foreground,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              item.mensagem,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: sevColors.foreground,
                fontWeight: isGrave ? FontWeight.w600 : FontWeight.w500,
              ),
            ),
            if (item.regraAplicada != null) ...[
              const SizedBox(height: 6),
              Text(
                'Critério aplicado: ${item.regraAplicada!.criterio}',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: sevColors.foreground,
                ),
              ),
            ],
            if (item.notaInformativa.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                item.notaInformativa,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: sevColors.foreground.withValues(alpha: 0.9),
                ),
              ),
            ],
            if (isGrave) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: sevColors.badgeBackground.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    Icon(Icons.local_hospital_outlined,
                        size: 18, color: sevColors.foreground),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Alerta grave: procure um médico ou farmacêutico para orientação profissional.',
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: sevColors.foreground,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 10),
            Wrap(
              spacing: 12,
              runSpacing: 4,
              children: [
                Text(
                  'Fonte: ${item.fonte}',
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: sevColors.foreground.withValues(alpha: 0.85),
                    fontWeight: FontWeight.w600,
                  ),
                ),
                Text(
                  'Versão da base: ${item.versaoBase}',
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: sevColors.foreground.withValues(alpha: 0.85),
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _SummaryBadge extends StatelessWidget {
  const _SummaryBadge({
    required this.label,
    required this.colors,
  });

  final String label;
  final SeverityColors colors;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: colors.background,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: colors.border),
      ),
      child: Text(
        label,
        style: Theme.of(context).textTheme.labelMedium?.copyWith(
              color: colors.foreground,
              fontWeight: FontWeight.w700,
            ),
      ),
    );
  }
}
