import 'package:material_ui/material_ui.dart';
import '../../core/auth/auth_controller.dart';
import '../../core/models/api_models.dart';
import '../../core/services/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/informative_banner.dart';

class PerfisScreen extends StatefulWidget {
  const PerfisScreen({
    super.key,
    required this.apiClient,
    required this.authController,
    required this.onOpenPlansTab,
    required this.onOpenListsForProfile,
  });

  final ApiClient apiClient;
  final AuthController authController;
  final VoidCallback onOpenPlansTab;
  final ValueChanged<HealthProfileModel> onOpenListsForProfile;

  @override
  State<PerfisScreen> createState() => _PerfisScreenState();
}

class _PerfisScreenState extends State<PerfisScreen> {
  List<HealthProfileModel> _perfis = const [];
  Map<String, List<MedicationListItemModel>> _medsByProfile = const {};
  ProfileQuotaModel? _cota;
  PlanPolicyModel? _planPolicyFromServer;
  bool _loading = true;
  String? _errorMessage;
  bool _showUpgradeAction = false;

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() {
      _loading = true;
      _errorMessage = null;
      _showUpgradeAction = false;
    });

    try {
      final results = await Future.wait([
        widget.apiClient.getJson('/perfis-saude'),
        widget.apiClient.getJson('/planos', authenticated: false),
      ]);
      if (!mounted) return;

      final perfisData = results[0];
      final planosData = results[1];

      final perfis = ((perfisData['perfis'] as List<dynamic>?) ?? const [])
          .map((e) => HealthProfileModel.fromJson(e as Map<String, dynamic>))
          .toList();
      final cota = perfisData['cota'] is Map<String, dynamic>
          ? ProfileQuotaModel.fromJson(
              perfisData['cota'] as Map<String, dynamic>,
            )
          : null;

      final planos = ((planosData['planos'] as List<dynamic>?) ?? const [])
          .map((e) => PlanPolicyModel.fromJson(e as Map<String, dynamic>))
          .toList();
      final currentCode =
          cota?.plano ?? widget.authController.user?.plano.codigo ?? 'gratuito';
      final matchingPlan = planos.where((p) => p.codigo == currentCode);

      final medsByProfile = <String, List<MedicationListItemModel>>{};
      try {
        final listasData =
            await widget.apiClient.getJson('/listas-medicamentos');
        final listas = ((listasData['listas'] as List<dynamic>?) ?? const [])
            .map(
              (e) => MedicationListModel.fromJson(e as Map<String, dynamic>),
            )
            .toList();
        for (final list in listas) {
          final bucket = medsByProfile.putIfAbsent(
            list.profileId,
            () => <MedicationListItemModel>[],
          );
          for (final item in list.itens) {
            if (!bucket.any((m) => m.medicationId == item.medicationId)) {
              bucket.add(item);
            }
          }
        }
      } catch (_) {
        // Falha secundaria ao listar medicamentos nao bloqueia exibicao dos perfis
      }
      if (!mounted) return;

      setState(() {
        _perfis = perfis;
        _medsByProfile = medsByProfile;
        _cota = cota;
        _planPolicyFromServer =
            matchingPlan.isNotEmpty ? matchingPlan.first : null;
        _loading = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _errorMessage = err.message;
        _showUpgradeAction = err.isPlanLimit;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _errorMessage = 'Não foi possível carregar os perfis de saúde agora.';
        _loading = false;
      });
    }
  }

  Future<void> _openForm({HealthProfileModel? editing}) async {
    if (!widget.authController.hasActiveLgpdConsent) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'É obrigatório registrar consentimento LGPD ativo antes de salvar perfis de saúde.',
          ),
        ),
      );
      return;
    }

    final saved = await showDialog<bool>(
      context: context,
      builder: (context) => _ProfileFormDialog(
        apiClient: widget.apiClient,
        editing: editing,
        onPlanLimitError: (message) {
          setState(() {
            _errorMessage = message;
            _showUpgradeAction = true;
          });
        },
      ),
    );

    if (saved == true) {
      await _loadData();
    }
  }

  Future<void> _deleteProfile(HealthProfileModel profile) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Excluir perfil de saúde'),
        content: Text(
          'Deseja excluir "${profile.apelido}"? As listas de medicamentos vinculadas a este perfil também serão removidas.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Excluir'),
          ),
        ],
      ),
    );

    if (confirm != true) return;

    try {
      await widget.apiClient.delete('/perfis-saude/${profile.id}');
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Perfil "${profile.apelido}" excluído.')),
      );
      await _loadData();
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _errorMessage = err.message);
    }
  }

  String _formatGestacao(String value) {
    return switch (value) {
      'gestante' => 'Gestante',
      'lactante' => 'Lactante',
      'nao' => 'Não gestante/lactante',
      _ => 'Não informado',
    };
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final limite = _planPolicyFromServer?.maxPerfisSaude ?? _cota?.limite;
    final planoNome = _planPolicyFromServer?.nome ??
        widget.authController.user?.plano.nome ??
        '';

    return RefreshIndicator(
      onRefresh: _loadData,
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 960),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Wrap(
                    spacing: 12,
                    runSpacing: 12,
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Perfis de Saúde',
                            style: theme.textTheme.headlineSmall?.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          if (limite != null)
                            Text(
                              'Plano $planoNome: ${_perfis.length} de $limite perfis utilizados • Dados sensíveis criptografados em repouso',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                        ],
                      ),
                      FilledButton.icon(
                        key: const ValueKey('new-profile-button'),
                        onPressed: _loading ? null : () => _openForm(),
                        icon: const Icon(Icons.add),
                        label: const Text('Novo perfil'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (_errorMessage != null) ...[
                    Card(
                      color: colors.errorContainer,
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Icon(Icons.error_outline,
                                    color: colors.onErrorContainer),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    _errorMessage!,
                                    style: TextStyle(
                                      color: colors.onErrorContainer,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            if (_showUpgradeAction) ...[
                              const SizedBox(height: 10),
                              Wrap(
                                spacing: 10,
                                runSpacing: 8,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  FilledButton.tonalIcon(
                                    onPressed: widget.onOpenPlansTab,
                                    icon: const Icon(
                                      Icons.workspace_premium_outlined,
                                    ),
                                    label: const Text('Ver planos disponíveis'),
                                  ),
                                  Text(
                                    'Alertas graves continuam sempre gratuitos em qualquer plano.',
                                    style: theme.textTheme.bodySmall?.copyWith(
                                      color: colors.onErrorContainer,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (_loading)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 48),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  else if (_perfis.isEmpty)
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          children: [
                            Icon(Icons.person_outline,
                                size: 42, color: colors.primary),
                            const SizedBox(height: 12),
                            Text(
                              'Nenhum perfil de saúde cadastrado',
                              style: theme.textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'Crie um perfil para registrar idade, alergias, condições e montar suas listas de medicamentos.',
                              textAlign: TextAlign.center,
                              style: theme.textTheme.bodyMedium?.copyWith(
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: () => _openForm(),
                              icon: const Icon(Icons.add),
                              label: const Text('Criar primeiro perfil'),
                            ),
                          ],
                        ),
                      ),
                    )
                  else
                    ..._perfis.map(
                      (profile) => Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Card(
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    CircleAvatar(
                                      backgroundColor:
                                          colors.secondaryContainer,
                                      child: Icon(
                                        Icons.person,
                                        color: colors.onSecondaryContainer,
                                      ),
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            profile.apelido,
                                            style: theme.textTheme.titleMedium
                                                ?.copyWith(
                                              fontWeight: FontWeight.w700,
                                            ),
                                          ),
                                          Text(
                                            '${profile.idade != null ? '${profile.idade} anos' : 'Idade não informada'} • ${_formatGestacao(profile.gestanteOuLactante)}',
                                            style: theme.textTheme.bodySmall
                                                ?.copyWith(
                                              color: colors.onSurfaceVariant,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    IconButton(
                                      tooltip: 'Editar perfil',
                                      onPressed: () =>
                                          _openForm(editing: profile),
                                      icon: const Icon(Icons.edit_outlined),
                                    ),
                                    IconButton(
                                      tooltip: 'Excluir perfil',
                                      onPressed: () => _deleteProfile(profile),
                                      icon: Icon(
                                        Icons.delete_outline,
                                        color: colors.error,
                                      ),
                                    ),
                                  ],
                                ),
                                if (profile.hasSpecialAttention) ...[
                                  const SizedBox(height: 10),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: [
                                      if (profile.hasAlzheimer)
                                        _SpecialAttentionProfileBadge(
                                          label: 'Atenção especial: Alzheimer',
                                          icon: Icons.psychology_outlined,
                                        ),
                                      if (profile.hasTea)
                                        _SpecialAttentionProfileBadge(
                                          label: 'Atenção especial: TEA',
                                          icon: Icons.diversity_1_outlined,
                                        ),
                                    ],
                                  ),
                                ],
                                if (profile.responsavelCuidador != null &&
                                    profile.responsavelCuidador!
                                        .isNotEmpty) ...[
                                  const SizedBox(height: 8),
                                  Row(
                                    children: [
                                      Icon(
                                        Icons.supervisor_account_outlined,
                                        size: 16,
                                        color: colors.onSurfaceVariant,
                                      ),
                                      const SizedBox(width: 6),
                                      Expanded(
                                        child: Text(
                                          'Cuidador / responsável: ${profile.responsavelCuidador}',
                                          style: theme.textTheme.bodySmall
                                              ?.copyWith(
                                            fontWeight: FontWeight.w600,
                                            color: colors.onSurfaceVariant,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                                if (profile.alergias.isNotEmpty ||
                                    profile.condicoes.isNotEmpty) ...[
                                  const SizedBox(height: 12),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: [
                                      ...profile.alergias.map(
                                        (a) => Chip(
                                          visualDensity: VisualDensity.compact,
                                          avatar: const Icon(
                                            Icons.warning_amber_rounded,
                                            size: 16,
                                          ),
                                          label: Text('Alergia: $a'),
                                        ),
                                      ),
                                      ...profile.otherConditions.map(
                                        (c) => Chip(
                                          visualDensity: VisualDensity.compact,
                                          avatar: const Icon(
                                            Icons.medical_information_outlined,
                                            size: 16,
                                          ),
                                          label: Text('Condição: $c'),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                                if ((_medsByProfile[profile.id] ?? const [])
                                    .isNotEmpty) ...[
                                  const SizedBox(height: 12),
                                  Text(
                                    'Medicamentos em uso:',
                                    style: theme.textTheme.labelMedium?.copyWith(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(height: 6),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: (_medsByProfile[profile.id] ??
                                            const [])
                                        .map((med) {
                                      final sevPalette =
                                          AppTheme.severityOf(context);
                                      final hasAlert = med.hasSpecialAttention;
                                      final sevColors = hasAlert
                                          ? sevPalette.forSeverity(
                                              med.atencaoEspecialGravidadeMaxima ??
                                                  'moderada',
                                            )
                                          : null;
                                      return Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 6,
                                        ),
                                        decoration: BoxDecoration(
                                          color: hasAlert
                                              ? sevColors!.background
                                              : colors.surfaceContainerHighest,
                                          borderRadius:
                                              BorderRadius.circular(10),
                                          border: Border.all(
                                            color: hasAlert
                                                ? sevColors!.border
                                                : colors.outlineVariant,
                                            width: hasAlert ? 1.5 : 1,
                                          ),
                                        ),
                                        child: Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            Icon(
                                              hasAlert
                                                  ? Icons.priority_high_rounded
                                                  : Icons.medication_outlined,
                                              size: 15,
                                              color: hasAlert
                                                  ? sevColors!.foreground
                                                  : colors.onSurfaceVariant,
                                            ),
                                            const SizedBox(width: 5),
                                            Flexible(
                                              child: Text(
                                                hasAlert
                                                    ? '${med.nomeCanonico} • Atenção especial'
                                                    : med.nomeCanonico,
                                                style: theme
                                                    .textTheme.labelMedium
                                                    ?.copyWith(
                                                  fontWeight: hasAlert
                                                      ? FontWeight.w700
                                                      : FontWeight.w500,
                                                  color: hasAlert
                                                      ? sevColors!.foreground
                                                      : colors.onSurface,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                      );
                                    }).toList(),
                                  ),
                                ],
                                if (profile.observacoesSaude.isNotEmpty) ...[
                                  const SizedBox(height: 10),
                                  Text(
                                    'Observações: ${profile.observacoesSaude}',
                                    style: theme.textTheme.bodySmall,
                                  ),
                                ],
                                const SizedBox(height: 12),
                                Align(
                                  alignment: Alignment.centerRight,
                                  child: FilledButton.tonalIcon(
                                    onPressed: () =>
                                        widget.onOpenListsForProfile(profile),
                                    icon: const Icon(
                                      Icons.format_list_bulleted,
                                    ),
                                    label: const Text('Listas de medicamentos'),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  const SizedBox(height: 12),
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

class _ProfileFormDialog extends StatefulWidget {
  const _ProfileFormDialog({
    required this.apiClient,
    this.editing,
    required this.onPlanLimitError,
  });

  final ApiClient apiClient;
  final HealthProfileModel? editing;
  final ValueChanged<String> onPlanLimitError;

  @override
  State<_ProfileFormDialog> createState() => _ProfileFormDialogState();
}

class _ProfileFormDialogState extends State<_ProfileFormDialog> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _apelidoController;
  late final TextEditingController _idadeController;
  late final TextEditingController _alergiasController;
  late final TextEditingController _condicoesController;
  late final TextEditingController _responsavelController;
  late final TextEditingController _observacoesController;
  late String _gestacao;
  late bool _hasAlzheimer;
  late bool _hasTea;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final e = widget.editing;
    _apelidoController = TextEditingController(text: e?.apelido ?? '');
    _idadeController = TextEditingController(
      text: e?.idade != null ? '${e!.idade}' : '',
    );
    _alergiasController = TextEditingController(
      text: e?.alergias.join(', ') ?? '',
    );
    _hasAlzheimer = e?.hasAlzheimer ?? false;
    _hasTea = e?.hasTea ?? false;
    _condicoesController = TextEditingController(
      text: e?.otherConditions.join(', ') ?? '',
    );
    _responsavelController = TextEditingController(
      text: e?.responsavelCuidador ?? '',
    );
    _observacoesController =
        TextEditingController(text: e?.observacoesSaude ?? '');
    _gestacao = e?.gestanteOuLactante ?? 'nao_informado';
    _idadeController.addListener(_onIdadeChanged);
  }

  void _onIdadeChanged() {
    setState(() {});
  }

  bool get _isMinor {
    final parsed = int.tryParse(_idadeController.text.trim());
    return parsed != null && parsed < 18;
  }

  @override
  void dispose() {
    _idadeController.removeListener(_onIdadeChanged);
    _apelidoController.dispose();
    _idadeController.dispose();
    _alergiasController.dispose();
    _condicoesController.dispose();
    _responsavelController.dispose();
    _observacoesController.dispose();
    super.dispose();
  }

  List<String> _splitComma(String text) {
    return text
        .split(',')
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList();
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() {
      _saving = true;
      _error = null;
    });

    final idadeText = _idadeController.text.trim();
    final int? idade = idadeText.isEmpty ? null : int.tryParse(idadeText);
    final responsavel = _responsavelController.text.trim();

    final condicoes = <String>[
      if (_hasAlzheimer) SpecialConditionCodes.alzheimer,
      if (_hasTea) SpecialConditionCodes.tea,
      ..._splitComma(_condicoesController.text),
    ];

    final payload = <String, dynamic>{
      'apelido': _apelidoController.text.trim(),
      'idade': idade,
      'alergias': _splitComma(_alergiasController.text),
      'condicoes': condicoes,
      'gestante_ou_lactante': _gestacao,
      'responsavel_cuidador': responsavel.isEmpty ? null : responsavel,
      'observacoes_saude': _observacoesController.text.trim(),
    };

    try {
      if (widget.editing == null) {
        await widget.apiClient.postJson('/perfis-saude', body: payload);
      } else {
        await widget.apiClient.putJson(
          '/perfis-saude/${widget.editing!.id}',
          body: payload,
        );
      }
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } on ApiException catch (err) {
      if (!mounted) return;
      if (err.isPlanLimit) {
        widget.onPlanLimitError(err.message);
        Navigator.of(context).pop(false);
        return;
      }
      setState(() => _error = err.message);
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = 'Não foi possível salvar o perfil agora.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isEditing = widget.editing != null;
    return AlertDialog(
      title: Text(isEditing ? 'Editar perfil de saúde' : 'Novo perfil de saúde'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Form(
            key: _formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextFormField(
                  key: const ValueKey('profile-apelido-field'),
                  controller: _apelidoController,
                  decoration: const InputDecoration(
                    labelText: 'Apelido do perfil *',
                    hintText: 'Ex.: Meu Perfil',
                  ),
                  validator: (v) {
                    final trimmed = v?.trim() ?? '';
                    if (trimmed.length < 2 || trimmed.length > 80) {
                      return 'Informe entre 2 e 80 caracteres.';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const ValueKey('profile-idade-field'),
                  controller: _idadeController,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Idade (opcional)',
                    hintText: '0 a 130',
                  ),
                  validator: (v) {
                    final trimmed = v?.trim() ?? '';
                    if (trimmed.isEmpty) return null;
                    final parsed = int.tryParse(trimmed);
                    if (parsed == null || parsed < 0 || parsed > 130) {
                      return 'Informe uma idade inteira entre 0 e 130.';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: _gestacao,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Gestação ou lactação',
                  ),
                  items: const [
                    DropdownMenuItem(
                      value: 'nao_informado',
                      child: Text('Não informado'),
                    ),
                    DropdownMenuItem(
                      value: 'nao',
                      child: Text('Não gestante / não lactante'),
                    ),
                    DropdownMenuItem(
                      value: 'gestante',
                      child: Text('Gestante'),
                    ),
                    DropdownMenuItem(
                      value: 'lactante',
                      child: Text('Lactante'),
                    ),
                  ],
                  onChanged: _saving
                      ? null
                      : (v) => setState(() => _gestacao = v ?? 'nao_informado'),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const ValueKey('profile-alergias-field'),
                  controller: _alergiasController,
                  decoration: const InputDecoration(
                    labelText: 'Alergias (separadas por vírgula)',
                    hintText: 'Ex.: Sulfamida Ficticia',
                  ),
                ),
                const SizedBox(height: 12),
                Material(
                  color: Theme.of(context)
                      .colorScheme
                      .secondaryContainer
                      .withValues(alpha: 0.45),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                    side: BorderSide(
                      color: Theme.of(context).colorScheme.outlineVariant,
                    ),
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Atenção especial (opcional)',
                          style:
                              Theme.of(context).textTheme.titleSmall?.copyWith(
                                    fontWeight: FontWeight.w700,
                                  ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Marcar esta opção faz o app mostrar atenções especiais registradas na base para os remédios deste perfil.',
                          style:
                              Theme.of(context).textTheme.bodySmall?.copyWith(
                                    color: Theme.of(context)
                                        .colorScheme
                                        .onSurfaceVariant,
                                  ),
                        ),
                        CheckboxListTile(
                          key: const ValueKey('profile-alzheimer-checkbox'),
                          contentPadding: EdgeInsets.zero,
                          dense: true,
                          controlAffinity: ListTileControlAffinity.leading,
                          value: _hasAlzheimer,
                          title:
                              const Text(SpecialConditionCodes.alzheimerLabel),
                          onChanged: _saving
                              ? null
                              : (v) =>
                                  setState(() => _hasAlzheimer = v ?? false),
                        ),
                        CheckboxListTile(
                          key: const ValueKey('profile-tea-checkbox'),
                          contentPadding: EdgeInsets.zero,
                          dense: true,
                          controlAffinity: ListTileControlAffinity.leading,
                          value: _hasTea,
                          title: const Text(SpecialConditionCodes.teaLabel),
                          onChanged: _saving
                              ? null
                              : (v) => setState(() => _hasTea = v ?? false),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                if (_isMinor) ...[
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Theme.of(context).colorScheme.tertiaryContainer,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.family_restroom_outlined,
                          size: 18,
                          color:
                              Theme.of(context).colorScheme.onTertiaryContainer,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Perfil de menor de idade (LGPD): o cadastro e o consentimento devem ser feitos pelo responsável legal.',
                            style:
                                Theme.of(context).textTheme.bodySmall?.copyWith(
                                      color: Theme.of(context)
                                          .colorScheme
                                          .onTertiaryContainer,
                                      fontWeight: FontWeight.w600,
                                    ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
                TextFormField(
                  key: const ValueKey('profile-responsavel-field'),
                  controller: _responsavelController,
                  decoration: InputDecoration(
                    labelText: _isMinor
                        ? 'Cuidador / responsável legal *'
                        : 'Cuidador / responsável (opcional)',
                    hintText: 'Nome do cuidador ou responsável',
                  ),
                  validator: (v) {
                    final trimmed = v?.trim() ?? '';
                    if (_isMinor && trimmed.length < 2) {
                      return 'Informe o responsável legal para perfil de menor de idade.';
                    }
                    if (trimmed.length > 120) {
                      return 'Informe no máximo 120 caracteres.';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const ValueKey('profile-condicoes-field'),
                  controller: _condicoesController,
                  decoration: const InputDecoration(
                    labelText: 'Outras condições de saúde (separadas por vírgula)',
                    hintText: 'Ex.: Condição renal, Condição hepática',
                  ),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _observacoesController,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    labelText: 'Observações de saúde (opcional)',
                  ),
                ),
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    _error!,
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancelar'),
        ),
        FilledButton(
          key: const ValueKey('profile-save-button'),
          onPressed: _saving ? null : _save,
          child: _saving
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Salvar'),
        ),
      ],
    );
  }
}

class _SpecialAttentionProfileBadge extends StatelessWidget {
  const _SpecialAttentionProfileBadge({
    required this.label,
    required this.icon,
  });

  final String label;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: colors.tertiaryContainer,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: colors.tertiary.withValues(alpha: 0.4)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 16, color: colors.onTertiaryContainer),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              label,
              style: Theme.of(context).textTheme.labelMedium?.copyWith(
                    color: colors.onTertiaryContainer,
                    fontWeight: FontWeight.w800,
                  ),
            ),
          ),
        ],
      ),
    );
  }
}
