import 'package:material_ui/material_ui.dart';
import '../../core/auth/auth_controller.dart';
import '../../core/models/api_models.dart';
import '../../core/services/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/informative_banner.dart';

class ListasScreen extends StatefulWidget {
  const ListasScreen({
    super.key,
    required this.apiClient,
    required this.authController,
    this.initialProfileId,
    required this.onOpenPlansTab,
    required this.onOpenProfilesTab,
    required this.onVerifyList,
  });

  final ApiClient apiClient;
  final AuthController authController;
  final String? initialProfileId;
  final VoidCallback onOpenPlansTab;
  final VoidCallback onOpenProfilesTab;
  final ValueChanged<MedicationListModel> onVerifyList;

  @override
  State<ListasScreen> createState() => _ListasScreenState();
}

class _ListasScreenState extends State<ListasScreen> {
  List<HealthProfileModel> _perfis = const [];
  String? _selectedProfileId;
  List<MedicationListModel> _listas = const [];
  KnowledgeBaseMeta? _baseMeta;
  PlanPolicyModel? _planPolicy;
  bool _loading = true;
  String? _errorMessage;
  bool _showUpgradeAction = false;

  @override
  void initState() {
    super.initState();
    _selectedProfileId = widget.initialProfileId;
    _loadAll();
  }

  @override
  void didUpdateWidget(covariant ListasScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialProfileId != null &&
        widget.initialProfileId != oldWidget.initialProfileId &&
        widget.initialProfileId != _selectedProfileId) {
      _selectedProfileId = widget.initialProfileId;
      _loadListsOnly();
    }
  }

  Future<void> _loadAll() async {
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

      final perfis = ((results[0]['perfis'] as List<dynamic>?) ?? const [])
          .map((e) => HealthProfileModel.fromJson(e as Map<String, dynamic>))
          .toList();

      final planos = ((results[1]['planos'] as List<dynamic>?) ?? const [])
          .map((e) => PlanPolicyModel.fromJson(e as Map<String, dynamic>))
          .toList();
      final userPlanCode =
          widget.authController.user?.plano.codigo ?? 'gratuito';
      final matching = planos.where((p) => p.codigo == userPlanCode);

      String? selectedId = _selectedProfileId;
      if (selectedId == null || !perfis.any((p) => p.id == selectedId)) {
        selectedId = perfis.isNotEmpty ? perfis.first.id : null;
      }

      _perfis = perfis;
      _selectedProfileId = selectedId;
      _planPolicy = matching.isNotEmpty ? matching.first : null;

      if (selectedId != null) {
        await _fetchListsForProfile(selectedId);
      } else {
        setState(() {
          _listas = const [];
          _loading = false;
        });
      }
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
        _errorMessage = 'Não foi possível carregar as listas de medicamentos.';
        _loading = false;
      });
    }
  }

  Future<void> _loadListsOnly() async {
    final profileId = _selectedProfileId;
    if (profileId == null) return;
    setState(() {
      _loading = true;
      _errorMessage = null;
      _showUpgradeAction = false;
    });
    try {
      await _fetchListsForProfile(profileId);
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _errorMessage = err.message;
        _showUpgradeAction = err.isPlanLimit;
        _loading = false;
      });
    }
  }

  Future<void> _fetchListsForProfile(String profileId) async {
    final data = await widget.apiClient.getJson(
      '/listas-medicamentos',
      queryParameters: {'profile_id': profileId},
    );
    if (!mounted) return;

    final listas = ((data['listas'] as List<dynamic>?) ?? const [])
        .map((e) => MedicationListModel.fromJson(e as Map<String, dynamic>))
        .toList();
    final meta = data['base_conhecimento'] is Map<String, dynamic>
        ? KnowledgeBaseMeta.fromJson(
            data['base_conhecimento'] as Map<String, dynamic>,
          )
        : null;

    setState(() {
      _listas = listas;
      _baseMeta = meta;
      _loading = false;
    });
  }

  Future<void> _openListForm({MedicationListModel? editing}) async {
    final profileId = _selectedProfileId;
    if (profileId == null) return;

    if (!widget.authController.hasActiveLgpdConsent) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Consentimento LGPD ativo é obrigatório para criar ou editar listas.',
          ),
        ),
      );
      return;
    }

    final saved = await showDialog<bool>(
      context: context,
      builder: (context) => _MedicationListFormDialog(
        apiClient: widget.apiClient,
        profileId: profileId,
        editing: editing,
        onPlanLimitError: (msg) {
          setState(() {
            _errorMessage = msg;
            _showUpgradeAction = true;
          });
        },
      ),
    );

    if (saved == true) {
      await _loadListsOnly();
    }
  }

  Future<void> _deleteList(MedicationListModel list) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Excluir lista de medicamentos'),
        content: Text('Deseja excluir a lista "${list.nome}"?'),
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
      await widget.apiClient.delete('/listas-medicamentos/${list.id}');
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Lista "${list.nome}" excluída.')),
      );
      await _loadListsOnly();
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _errorMessage = err.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final matchingProfiles =
        _perfis.where((p) => p.id == _selectedProfileId).toList();
    final HealthProfileModel? selectedProfile =
        matchingProfiles.isNotEmpty ? matchingProfiles.first : null;

    return RefreshIndicator(
      onRefresh: _loadAll,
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
                            'Listas de Medicamentos',
                            style: theme.textTheme.headlineSmall?.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          if (_planPolicy != null)
                            Text(
                              'Plano ${_planPolicy!.nome}: até ${_planPolicy!.maxListasPorPerfil} lista(s) por perfil e ${_planPolicy!.maxMedicamentosPorLista} medicamentos por lista',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                        ],
                      ),
                      FilledButton.icon(
                        key: const ValueKey('new-list-button'),
                        onPressed:
                            (_loading || _selectedProfileId == null)
                                ? null
                                : () => _openListForm(),
                        icon: const Icon(Icons.playlist_add),
                        label: const Text('Nova lista'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (_perfis.isNotEmpty) ...[
                    DropdownButtonFormField<String>(
                      key: const ValueKey('lists-profile-selector'),
                      initialValue: _selectedProfileId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Perfil de saúde selecionado',
                        prefixIcon: Icon(Icons.person_outline),
                      ),
                      items: _perfis
                          .map(
                            (p) => DropdownMenuItem(
                              value: p.id,
                              child: Text(
                                p.apelido,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          )
                          .toList(),
                      onChanged: (value) {
                        if (value == null) return;
                        setState(() => _selectedProfileId = value);
                        _loadListsOnly();
                      },
                    ),
                    if (selectedProfile != null &&
                        selectedProfile.hasSpecialAttention) ...[
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          if (selectedProfile.hasAlzheimer)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: colors.tertiaryContainer,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                  color: colors.tertiary.withValues(alpha: 0.4),
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    Icons.psychology_outlined,
                                    size: 16,
                                    color: colors.onTertiaryContainer,
                                  ),
                                  const SizedBox(width: 6),
                                  Flexible(
                                    child: Text(
                                      'Atenção especial: Alzheimer',
                                      style:
                                          theme.textTheme.labelMedium?.copyWith(
                                        color: colors.onTertiaryContainer,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          if (selectedProfile.hasTea)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: colors.tertiaryContainer,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                  color: colors.tertiary.withValues(alpha: 0.4),
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    Icons.diversity_1_outlined,
                                    size: 16,
                                    color: colors.onTertiaryContainer,
                                  ),
                                  const SizedBox(width: 6),
                                  Flexible(
                                    child: Text(
                                      'Atenção especial: TEA',
                                      style:
                                          theme.textTheme.labelMedium?.copyWith(
                                        color: colors.onTertiaryContainer,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                        ],
                      ),
                    ],
                    const SizedBox(height: 12),
                  ],
                  if (_baseMeta != null) ...[
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        Chip(
                          visualDensity: VisualDensity.compact,
                          avatar: const Icon(Icons.storage_outlined, size: 16),
                          label: Text('Fonte: ${_baseMeta!.fonte}'),
                        ),
                        Chip(
                          visualDensity: VisualDensity.compact,
                          avatar: const Icon(Icons.tag_outlined, size: 16),
                          label: Text('Versão: ${_baseMeta!.versao}'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (_errorMessage != null) ...[
                    Card(
                      color: colors.errorContainer,
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _errorMessage!,
                              style: TextStyle(
                                color: colors.onErrorContainer,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            if (_showUpgradeAction) ...[
                              const SizedBox(height: 10),
                              FilledButton.tonalIcon(
                                onPressed: widget.onOpenPlansTab,
                                icon: const Icon(
                                  Icons.workspace_premium_outlined,
                                ),
                                label: const Text('Ver planos disponíveis'),
                              ),
                            ],
                          ],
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
                  else if (_perfis.isEmpty)
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          children: [
                            Icon(Icons.person_add_outlined,
                                size: 42, color: colors.primary),
                            const SizedBox(height: 12),
                            Text(
                              'Crie um perfil de saúde primeiro',
                              style: theme.textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 8),
                            const Text(
                              'Cada lista de medicamentos fica vinculada a um perfil de saúde para aplicar as regras de idade, alergia, gestação e condições.',
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: widget.onOpenProfilesTab,
                              icon: const Icon(Icons.person_outline),
                              label: const Text('Ir para Perfis de Saúde'),
                            ),
                          ],
                        ),
                      ),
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
                              'Nenhuma lista cadastrada para este perfil',
                              style: theme.textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 8),
                            const Text(
                              'Adicione medicamentos selecionando somente itens da nossa base própria estruturada e depois verifique interações.',
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: () => _openListForm(),
                              icon: const Icon(Icons.playlist_add),
                              label: const Text('Criar primeira lista'),
                            ),
                          ],
                        ),
                      ),
                    )
                  else
                    ..._listas.map(
                      (list) => Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Card(
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Icon(Icons.medication_liquid_outlined,
                                        color: colors.primary),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            list.nome,
                                            style: theme.textTheme.titleMedium
                                                ?.copyWith(
                                              fontWeight: FontWeight.w700,
                                            ),
                                          ),
                                          Text(
                                            '${list.itens.length} medicamento(s) da base própria',
                                            style: theme.textTheme.bodySmall
                                                ?.copyWith(
                                              color: colors.onSurfaceVariant,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    IconButton(
                                      tooltip: 'Editar lista',
                                      onPressed: () =>
                                          _openListForm(editing: list),
                                      icon: const Icon(Icons.edit_outlined),
                                    ),
                                    IconButton(
                                      tooltip: 'Excluir lista',
                                      onPressed: () => _deleteList(list),
                                      icon: Icon(
                                        Icons.delete_outline,
                                        color: colors.error,
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                if (list.itens.isEmpty)
                                  Text(
                                    'Sem medicamentos adicionados.',
                                    style: theme.textTheme.bodySmall,
                                  )
                                else
                                  ...list.itens.map((item) {
                                    final hasAlert = item.hasSpecialAttention;
                                    final sevColors = hasAlert
                                        ? AppTheme.severityOf(context)
                                            .forSeverity(
                                            item.atencaoEspecialGravidadeMaxima ??
                                                'moderada',
                                          )
                                        : null;
                                    final medText =
                                        item.posologiaObservacao != null &&
                                                item.posologiaObservacao!
                                                    .isNotEmpty
                                            ? '${item.nomeCanonico} (${item.principioAtivo}) — ${item.posologiaObservacao}'
                                            : '${item.nomeCanonico} (${item.principioAtivo})';

                                    if (!hasAlert) {
                                      return Padding(
                                        padding:
                                            const EdgeInsets.only(bottom: 6),
                                        child: Row(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            const Padding(
                                              padding: EdgeInsets.only(top: 6),
                                              child: Icon(Icons.circle, size: 7),
                                            ),
                                            const SizedBox(width: 8),
                                            Expanded(
                                              child: Text(
                                                medText,
                                                style:
                                                    theme.textTheme.bodyMedium,
                                              ),
                                            ),
                                          ],
                                        ),
                                      );
                                    }

                                    return Container(
                                      margin: const EdgeInsets.only(bottom: 8),
                                      padding: const EdgeInsets.all(10),
                                      decoration: BoxDecoration(
                                        color: sevColors!.background,
                                        borderRadius: BorderRadius.circular(10),
                                        border: Border.all(
                                          color: sevColors.border,
                                          width: 1.5,
                                        ),
                                      ),
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Row(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Icon(
                                                Icons.priority_high_rounded,
                                                size: 18,
                                                color: sevColors.foreground,
                                              ),
                                              const SizedBox(width: 6),
                                              Expanded(
                                                child: Text(
                                                  medText,
                                                  style: theme
                                                      .textTheme.bodyMedium
                                                      ?.copyWith(
                                                    fontWeight: FontWeight.w700,
                                                    color: sevColors.foreground,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                          const SizedBox(height: 6),
                                          Wrap(
                                            spacing: 6,
                                            runSpacing: 6,
                                            children: item.atencaoEspecialGrupos
                                                .map(
                                                  (g) => Container(
                                                    padding: const EdgeInsets
                                                        .symmetric(
                                                      horizontal: 8,
                                                      vertical: 3,
                                                    ),
                                                    decoration: BoxDecoration(
                                                      color: sevColors
                                                          .badgeBackground,
                                                      borderRadius:
                                                          BorderRadius.circular(
                                                        8,
                                                      ),
                                                    ),
                                                    child: Text(
                                                      SpecialConditionCodes
                                                          .badgeLabelForGroup(
                                                        g,
                                                      ),
                                                      style: theme
                                                          .textTheme.labelSmall
                                                          ?.copyWith(
                                                        color: sevColors
                                                            .badgeForeground,
                                                        fontWeight:
                                                            FontWeight.w800,
                                                      ),
                                                    ),
                                                  ),
                                                )
                                                .toList(),
                                          ),
                                        ],
                                      ),
                                    );
                                  }),
                                const SizedBox(height: 12),
                                Align(
                                  alignment: Alignment.centerRight,
                                  child: FilledButton.icon(
                                    key: ValueKey('verify-list-${list.id}'),
                                    onPressed: list.itens.isEmpty
                                        ? null
                                        : () => widget.onVerifyList(list),
                                    icon: const Icon(Icons.science_outlined),
                                    label: const Text('Verificar interações'),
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

class _MedicationListFormDialog extends StatefulWidget {
  const _MedicationListFormDialog({
    required this.apiClient,
    required this.profileId,
    this.editing,
    required this.onPlanLimitError,
  });

  final ApiClient apiClient;
  final String profileId;
  final MedicationListModel? editing;
  final ValueChanged<String> onPlanLimitError;

  @override
  State<_MedicationListFormDialog> createState() =>
      _MedicationListFormDialogState();
}

class _MedicationListFormDialogState extends State<_MedicationListFormDialog> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _nomeController;
  final _searchController = TextEditingController();
  final _noteController = TextEditingController();

  late List<MedicationListItemModel> _selectedItems;
  List<CatalogMedicationModel> _searchResults = const [];
  KnowledgeBaseMeta? _searchBaseMeta;
  bool _searching = false;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _nomeController = TextEditingController(text: widget.editing?.nome ?? '');
    _selectedItems = List<MedicationListItemModel>.from(
      widget.editing?.itens ?? const [],
    );
    _searchMedications('');
  }

  @override
  void dispose() {
    _nomeController.dispose();
    _searchController.dispose();
    _noteController.dispose();
    super.dispose();
  }

  Future<void> _searchMedications(String query) async {
    setState(() {
      _searching = true;
      _error = null;
    });

    try {
      final data = await widget.apiClient.getJson(
        '/medicamentos',
        queryParameters: {
          'busca': query.trim(),
          'limite': '20',
        },
      );
      if (!mounted) return;
      final list = ((data['resultados'] as List<dynamic>?) ?? const [])
          .map(
            (e) => CatalogMedicationModel.fromJson(e as Map<String, dynamic>),
          )
          .toList();
      final meta = data['base_conhecimento'] is Map<String, dynamic>
          ? KnowledgeBaseMeta.fromJson(
              data['base_conhecimento'] as Map<String, dynamic>,
            )
          : null;
      setState(() {
        _searchResults = list;
        _searchBaseMeta = meta;
        _searching = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.message;
        _searching = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Não foi possível buscar medicamentos na base própria.';
        _searching = false;
      });
    }
  }

  void _addCatalogMedication(CatalogMedicationModel med) {
    if (_selectedItems.any((i) => i.medicationId == med.id)) {
      setState(() => _error = '${med.nomeCanonico} já está nesta lista.');
      return;
    }
    final note = _noteController.text.trim();
    setState(() {
      _error = null;
      _selectedItems.add(
        MedicationListItemModel(
          medicationId: med.id,
          nomeCanonico: med.nomeCanonico,
          principioAtivo: med.principioAtivo,
          sinonimos: med.sinonimos,
          posologiaObservacao: note.isEmpty ? null : note,
        ),
      );
      _noteController.clear();
    });
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() {
      _saving = true;
      _error = null;
    });

    final payload = <String, dynamic>{
      'nome': _nomeController.text.trim(),
      'itens': _selectedItems.map((i) => i.toRequestJson()).toList(),
    };

    try {
      if (widget.editing == null) {
        await widget.apiClient.postJson(
          '/listas-medicamentos',
          body: {
            'profile_id': widget.profileId,
            ...payload,
          },
        );
      } else {
        await widget.apiClient.putJson(
          '/listas-medicamentos/${widget.editing!.id}',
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
      setState(() => _error = 'Não foi possível salvar a lista agora.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final isEditing = widget.editing != null;

    return AlertDialog(
      title: Text(
        isEditing ? 'Editar lista de medicamentos' : 'Nova lista de medicamentos',
      ),
      content: SizedBox(
        width: 520,
        child: SingleChildScrollView(
          child: Form(
            key: _formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextFormField(
                  key: const ValueKey('list-name-field'),
                  controller: _nomeController,
                  decoration: const InputDecoration(
                    labelText: 'Nome da lista *',
                    hintText: 'Ex.: Uso Diário',
                  ),
                  validator: (v) {
                    final trimmed = v?.trim() ?? '';
                    if (trimmed.length < 2 || trimmed.length > 80) {
                      return 'Informe entre 2 e 80 caracteres.';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 14),
                Text(
                  'Buscar somente na base própria',
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                if (_searchBaseMeta != null)
                  Text(
                    'Fonte: ${_searchBaseMeta!.fonte} • Versão: ${_searchBaseMeta!.versao}',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        key: const ValueKey('med-search-field'),
                        controller: _searchController,
                        onSubmitted: _searchMedications,
                        decoration: const InputDecoration(
                          labelText: 'Nome ou princípio ativo',
                          prefixIcon: Icon(Icons.search),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    FilledButton.tonal(
                      key: const ValueKey('med-search-button'),
                      onPressed: _searching
                          ? null
                          : () => _searchMedications(_searchController.text),
                      child: const Text('Buscar'),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _noteController,
                  decoration: const InputDecoration(
                    labelText: 'Observação de posologia para o próximo item (opcional)',
                    hintText: 'Ex.: Manhã após café',
                  ),
                ),
                const SizedBox(height: 10),
                if (_searching)
                  const Padding(
                    padding: EdgeInsets.all(12),
                    child: Center(child: CircularProgressIndicator()),
                  )
                else if (_searchResults.isEmpty)
                  Padding(
                    padding: const EdgeInsets.all(10),
                    child: Text(
                      'Nenhum medicamento encontrado na base própria para esta busca. Apenas medicamentos cadastrados na base podem ser adicionados.',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: colors.onSurfaceVariant,
                      ),
                    ),
                  )
                else
                  Container(
                    constraints: const BoxConstraints(maxHeight: 190),
                    decoration: BoxDecoration(
                      border: Border.all(color: colors.outlineVariant),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: ListView.separated(
                      shrinkWrap: true,
                      itemCount: _searchResults.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (context, index) {
                        final med = _searchResults[index];
                        final alreadyAdded = _selectedItems
                            .any((i) => i.medicationId == med.id);
                        return ListTile(
                          dense: true,
                          title: Text(med.nomeCanonico),
                          subtitle: Text(med.principioAtivo),
                          trailing: alreadyAdded
                              ? const Icon(Icons.check, size: 18)
                              : IconButton(
                                  key: ValueKey('add-med-${med.id}'),
                                  tooltip: 'Adicionar à lista',
                                  onPressed: () => _addCatalogMedication(med),
                                  icon: const Icon(Icons.add_circle_outline),
                                ),
                        );
                      },
                    ),
                  ),
                const SizedBox(height: 14),
                Text(
                  'Medicamentos selecionados (${_selectedItems.length})',
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 6),
                if (_selectedItems.isEmpty)
                  Text(
                    'Selecione ao menos um medicamento na busca acima.',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  )
                else
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: _selectedItems
                        .map(
                          (item) => InputChip(
                            label: Text(
                              item.posologiaObservacao != null
                                  ? '${item.nomeCanonico} (${item.posologiaObservacao})'
                                  : item.nomeCanonico,
                            ),
                            onDeleted: _saving
                                ? null
                                : () => setState(
                                      () => _selectedItems.removeWhere(
                                        (x) =>
                                            x.medicationId == item.medicationId,
                                      ),
                                    ),
                          ),
                        )
                        .toList(),
                  ),
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    _error!,
                    style: TextStyle(
                      color: colors.error,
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
          key: const ValueKey('list-save-button'),
          onPressed: _saving ? null : _save,
          child: _saving
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Salvar lista'),
        ),
      ],
    );
  }
}
