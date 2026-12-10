class PlanPolicyModel {
  const PlanPolicyModel({
    required this.codigo,
    required this.nome,
    required this.maxPerfisSaude,
    required this.maxListasPorPerfil,
    required this.maxMedicamentosPorLista,
    required this.permiteExportarPdf,
    required this.alertasGravesLiberados,
  });

  final String codigo;
  final String nome;
  final int maxPerfisSaude;
  final int maxListasPorPerfil;
  final int maxMedicamentosPorLista;
  final bool permiteExportarPdf;
  final bool alertasGravesLiberados;

  factory PlanPolicyModel.fromJson(Map<String, dynamic> json) {
    return PlanPolicyModel(
      codigo: (json['codigo'] as String?) ?? 'gratuito',
      nome: (json['nome'] as String?) ?? 'Gratuito',
      maxPerfisSaude: (json['max_perfis_saude'] as num?)?.toInt() ?? 1,
      maxListasPorPerfil: (json['max_listas_por_perfil'] as num?)?.toInt() ?? 1,
      maxMedicamentosPorLista:
          (json['max_medicamentos_por_lista'] as num?)?.toInt() ?? 5,
      permiteExportarPdf: (json['permite_exportar_pdf'] as bool?) ?? false,
      alertasGravesLiberados:
          (json['alertas_graves_liberados'] as bool?) ?? true,
    );
  }
}

class UserModel {
  const UserModel({
    required this.id,
    required this.nome,
    required this.email,
    required this.plano,
    required this.criadoEm,
  });

  final String id;
  final String nome;
  final String email;
  final PlanPolicyModel plano;
  final String criadoEm;

  factory UserModel.fromJson(Map<String, dynamic> json) {
    return UserModel(
      id: (json['id'] as String?) ?? '',
      nome: (json['nome'] as String?) ?? '',
      email: (json['email'] as String?) ?? '',
      plano: PlanPolicyModel.fromJson(
        (json['plano'] as Map<String, dynamic>?) ?? const {},
      ),
      criadoEm: (json['criado_em'] as String?) ?? '',
    );
  }
}

class LgpdRecordModel {
  const LgpdRecordModel({
    required this.id,
    required this.termoVersao,
    required this.aceito,
    required this.aceitoEm,
    this.revogadoEm,
    this.finalidade,
  });

  final String id;
  final String termoVersao;
  final bool aceito;
  final String aceitoEm;
  final String? revogadoEm;
  final String? finalidade;

  factory LgpdRecordModel.fromJson(Map<String, dynamic> json) {
    return LgpdRecordModel(
      id: (json['id'] as String?) ?? '',
      termoVersao: (json['termo_versao'] as String?) ?? '',
      aceito: (json['aceito'] as bool?) ?? false,
      aceitoEm: (json['aceito_em'] as String?) ?? '',
      revogadoEm: json['revogado_em'] as String?,
      finalidade: json['finalidade'] as String?,
    );
  }
}

class LgpdStatusModel {
  const LgpdStatusModel({
    required this.termoVersaoAtual,
    required this.consentimentoAtivo,
    this.ultimoRegistro,
  });

  final String termoVersaoAtual;
  final bool consentimentoAtivo;
  final LgpdRecordModel? ultimoRegistro;

  factory LgpdStatusModel.fromJson(Map<String, dynamic> json) {
    final ultimo = json['ultimo_registro'] as Map<String, dynamic>?;
    return LgpdStatusModel(
      termoVersaoAtual: (json['termo_versao_atual'] as String?) ?? '1.0.0',
      consentimentoAtivo: (json['consentimento_ativo'] as bool?) ?? false,
      ultimoRegistro: ultimo != null ? LgpdRecordModel.fromJson(ultimo) : null,
    );
  }
}

class KnowledgeBaseMeta {
  const KnowledgeBaseMeta({
    required this.fonte,
    required this.versao,
  });

  final String fonte;
  final String versao;

  factory KnowledgeBaseMeta.fromJson(Map<String, dynamic> json) {
    return KnowledgeBaseMeta(
      fonte: (json['fonte'] as String?) ?? 'Base Propria InteracaoMed',
      versao: (json['versao'] as String?) ?? 'nao informada',
    );
  }
}

class SpecialConditionCodes {
  static const String alzheimer = 'doenca_alzheimer';
  static const String tea = 'tea_transtorno_espectro_autista';

  static const String alzheimerLabel = 'Doença de Alzheimer';
  static const String teaLabel = 'TEA — Transtorno do Espectro Autista';

  static String _norm(String raw) => raw.trim().toLowerCase();

  static bool isAlzheimer(String value) {
    final n = _norm(value);
    return n == alzheimer ||
        n == 'alzheimer' ||
        n == 'doença de alzheimer' ||
        n == 'doenca de alzheimer' ||
        n.contains('alzheimer');
  }

  static bool isTea(String value) {
    final n = _norm(value);
    return n == tea ||
        n == 'tea' ||
        n == 'autismo' ||
        n == 'transtorno do espectro autista' ||
        n == 'espectro autista' ||
        n.contains('espectro autista');
  }

  static String displayLabel(String codeOrText) {
    if (isAlzheimer(codeOrText)) return alzheimerLabel;
    if (isTea(codeOrText)) return teaLabel;
    return codeOrText;
  }

  static String badgeLabelForGroup(String group) {
    return switch (group.toLowerCase()) {
      'alzheimer' => 'Atenção especial: Alzheimer',
      'tea' => 'Atenção especial: TEA',
      _ => 'Atenção especial',
    };
  }
}

class HealthProfileModel {
  const HealthProfileModel({
    required this.id,
    required this.apelido,
    this.idade,
    required this.alergias,
    required this.condicoes,
    required this.observacoesSaude,
    required this.gestanteOuLactante,
    this.responsavelCuidador,
    required this.criptografia,
    required this.criadoEm,
    required this.atualizadoEm,
  });

  final String id;
  final String apelido;
  final int? idade;
  final List<String> alergias;
  final List<String> condicoes;
  final String observacoesSaude;
  final String gestanteOuLactante;
  final String? responsavelCuidador;
  final String criptografia;
  final String criadoEm;
  final String atualizadoEm;

  bool get hasAlzheimer => condicoes.any(SpecialConditionCodes.isAlzheimer);
  bool get hasTea => condicoes.any(SpecialConditionCodes.isTea);
  bool get hasSpecialAttention => hasAlzheimer || hasTea;

  List<String> get otherConditions => condicoes
      .where(
        (c) =>
            !SpecialConditionCodes.isAlzheimer(c) &&
            !SpecialConditionCodes.isTea(c),
      )
      .toList();

  factory HealthProfileModel.fromJson(Map<String, dynamic> json) {
    return HealthProfileModel(
      id: (json['id'] as String?) ?? '',
      apelido: (json['apelido'] as String?) ?? '',
      idade: (json['idade'] as num?)?.toInt(),
      alergias: ((json['alergias'] as List<dynamic>?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      condicoes: ((json['condicoes'] as List<dynamic>?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      observacoesSaude: (json['observacoes_saude'] as String?) ?? '',
      gestanteOuLactante:
          (json['gestante_ou_lactante'] as String?) ?? 'nao_informado',
      responsavelCuidador: json['responsavel_cuidador'] as String?,
      criptografia: (json['criptografia'] as String?) ?? '',
      criadoEm: (json['criado_em'] as String?) ?? '',
      atualizadoEm: (json['atualizado_em'] as String?) ?? '',
    );
  }
}

class ProfileQuotaModel {
  const ProfileQuotaModel({
    required this.plano,
    required this.limite,
    required this.utilizado,
    required this.alertasGravesSempreGratuitos,
  });

  final String plano;
  final int limite;
  final int utilizado;
  final bool alertasGravesSempreGratuitos;

  factory ProfileQuotaModel.fromJson(Map<String, dynamic> json) {
    return ProfileQuotaModel(
      plano: (json['plano'] as String?) ?? 'gratuito',
      limite: (json['limite'] as num?)?.toInt() ?? 1,
      utilizado: (json['utilizado'] as num?)?.toInt() ?? 0,
      alertasGravesSempreGratuitos:
          (json['alertas_graves_sempre_gratuitos'] as bool?) ?? true,
    );
  }
}

class CatalogMedicationModel {
  const CatalogMedicationModel({
    required this.id,
    required this.nomeCanonico,
    required this.principioAtivo,
    required this.sinonimos,
  });

  final int id;
  final String nomeCanonico;
  final String principioAtivo;
  final List<String> sinonimos;

  factory CatalogMedicationModel.fromJson(Map<String, dynamic> json) {
    return CatalogMedicationModel(
      id: (json['id'] as num).toInt(),
      nomeCanonico: (json['nome_canonico'] as String?) ?? '',
      principioAtivo: (json['principio_ativo'] as String?) ?? '',
      sinonimos: ((json['sinonimos'] as List<dynamic>?) ?? const [])
          .map((e) => e.toString())
          .toList(),
    );
  }
}

class MedicationListItemModel {
  const MedicationListItemModel({
    this.id,
    required this.medicationId,
    required this.nomeCanonico,
    required this.principioAtivo,
    required this.sinonimos,
    this.posologiaObservacao,
    this.atencaoEspecialGrupos = const [],
    this.atencaoEspecialGravidadeMaxima,
  });

  final String? id;
  final int medicationId;
  final String nomeCanonico;
  final String principioAtivo;
  final List<String> sinonimos;
  final String? posologiaObservacao;
  final List<String> atencaoEspecialGrupos;
  final String? atencaoEspecialGravidadeMaxima;

  bool get hasSpecialAttention => atencaoEspecialGrupos.isNotEmpty;

  factory MedicationListItemModel.fromJson(Map<String, dynamic> json) {
    return MedicationListItemModel(
      id: json['id'] as String?,
      medicationId: (json['medication_id'] as num).toInt(),
      nomeCanonico: (json['nome_canonico'] as String?) ?? '',
      principioAtivo: (json['principio_ativo'] as String?) ?? '',
      sinonimos: ((json['sinonimos'] as List<dynamic>?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      posologiaObservacao: json['posologia_observacao'] as String?,
      atencaoEspecialGrupos:
          ((json['atencao_especial_grupos'] as List<dynamic>?) ?? const [])
              .map((e) => e.toString())
              .toList(),
      atencaoEspecialGravidadeMaxima:
          json['atencao_especial_gravidade_maxima'] as String?,
    );
  }

  Map<String, dynamic> toRequestJson() {
    return {
      'medication_id': medicationId,
      if (posologiaObservacao != null && posologiaObservacao!.trim().isNotEmpty)
        'posologia_observacao': posologiaObservacao!.trim(),
    };
  }
}

class MedicationListModel {
  const MedicationListModel({
    required this.id,
    required this.profileId,
    required this.nome,
    required this.itens,
    required this.criadoEm,
    required this.atualizadoEm,
  });

  final String id;
  final String profileId;
  final String nome;
  final List<MedicationListItemModel> itens;
  final String criadoEm;
  final String atualizadoEm;

  factory MedicationListModel.fromJson(Map<String, dynamic> json) {
    return MedicationListModel(
      id: (json['id'] as String?) ?? '',
      profileId: (json['profile_id'] as String?) ?? '',
      nome: (json['nome'] as String?) ?? '',
      itens: ((json['itens'] as List<dynamic>?) ?? const [])
          .map(
            (e) => MedicationListItemModel.fromJson(e as Map<String, dynamic>),
          )
          .toList(),
      criadoEm: (json['criado_em'] as String?) ?? '',
      atualizadoEm: (json['atualizado_em'] as String?) ?? '',
    );
  }
}

class InteractionMedicationRef {
  const InteractionMedicationRef({
    required this.id,
    required this.nomeCanonico,
    required this.principioAtivo,
  });

  final int id;
  final String nomeCanonico;
  final String principioAtivo;

  factory InteractionMedicationRef.fromJson(Map<String, dynamic> json) {
    return InteractionMedicationRef(
      id: (json['id'] as num).toInt(),
      nomeCanonico: (json['nome_canonico'] as String?) ?? '',
      principioAtivo: (json['principio_ativo'] as String?) ?? '',
    );
  }
}

class InteractionRuleApplied {
  const InteractionRuleApplied({
    required this.tipo,
    required this.criterio,
  });

  final String tipo;
  final String criterio;

  factory InteractionRuleApplied.fromJson(Map<String, dynamic> json) {
    return InteractionRuleApplied(
      tipo: (json['tipo'] as String?) ?? '',
      criterio: (json['criterio'] as String?) ?? '',
    );
  }
}

class InteractionResultItem {
  const InteractionResultItem({
    required this.tipo,
    required this.gravidade,
    required this.encontrada,
    required this.medicamentos,
    required this.mensagem,
    required this.notaInformativa,
    this.regraAplicada,
    required this.fonte,
    required this.versaoBase,
  });

  final String tipo;
  final String gravidade;
  final bool encontrada;
  final List<InteractionMedicationRef> medicamentos;
  final String mensagem;
  final String notaInformativa;
  final InteractionRuleApplied? regraAplicada;
  final String fonte;
  final String versaoBase;

  factory InteractionResultItem.fromJson(Map<String, dynamic> json) {
    final regra = json['regra_aplicada'] as Map<String, dynamic>?;
    return InteractionResultItem(
      tipo: (json['tipo'] as String?) ?? 'par_medicamentos',
      gravidade: (json['gravidade'] as String?) ?? 'nenhuma',
      encontrada: (json['encontrada'] as bool?) ?? false,
      medicamentos: ((json['medicamentos'] as List<dynamic>?) ?? const [])
          .map(
            (e) =>
                InteractionMedicationRef.fromJson(e as Map<String, dynamic>),
          )
          .toList(),
      mensagem: (json['mensagem'] as String?) ?? '',
      notaInformativa: (json['nota_informativa'] as String?) ?? '',
      regraAplicada:
          regra != null ? InteractionRuleApplied.fromJson(regra) : null,
      fonte: (json['fonte'] as String?) ?? '',
      versaoBase: (json['versao_base'] as String?) ?? '',
    );
  }
}

class SpecialAttentionItemModel {
  const SpecialAttentionItemModel({
    required this.grupo,
    required this.grupoRotulo,
    required this.medicamento,
    required this.gravidade,
    required this.resumo,
    required this.notaInformativa,
    required this.criterio,
    required this.sourceName,
    required this.baseVersion,
  });

  final String grupo;
  final String grupoRotulo;
  final InteractionMedicationRef medicamento;
  final String gravidade;
  final String resumo;
  final String notaInformativa;
  final String criterio;
  final String sourceName;
  final String baseVersion;

  factory SpecialAttentionItemModel.fromJson(Map<String, dynamic> json) {
    return SpecialAttentionItemModel(
      grupo: (json['grupo'] as String?) ?? '',
      grupoRotulo: (json['grupo_rotulo'] as String?) ??
          SpecialConditionCodes.badgeLabelForGroup(
            (json['grupo'] as String?) ?? '',
          ),
      medicamento: InteractionMedicationRef.fromJson(
        (json['medicamento'] as Map<String, dynamic>?) ?? const {},
      ),
      gravidade: (json['gravidade'] as String?) ?? 'moderada',
      resumo: (json['resumo'] as String?) ?? '',
      notaInformativa: (json['nota_informativa'] as String?) ?? '',
      criterio: (json['criterio'] as String?) ?? '',
      sourceName:
          (json['source_name'] as String?) ?? (json['fonte'] as String?) ?? '',
      baseVersion: (json['base_version'] as String?) ??
          (json['versao_base'] as String?) ??
          '',
    );
  }
}

class InteractionSummaryModel {
  const InteractionSummaryModel({
    required this.totalMedicamentos,
    required this.totalParesAvaliados,
    required this.graves,
    required this.moderadas,
    required this.leves,
    required this.semInteracaoConhecida,
    required this.alertasPerfil,
    this.atencaoEspecial = 0,
  });

  final int totalMedicamentos;
  final int totalParesAvaliados;
  final int graves;
  final int moderadas;
  final int leves;
  final int semInteracaoConhecida;
  final int alertasPerfil;
  final int atencaoEspecial;

  factory InteractionSummaryModel.fromJson(Map<String, dynamic> json) {
    return InteractionSummaryModel(
      totalMedicamentos: (json['total_medicamentos'] as num?)?.toInt() ?? 0,
      totalParesAvaliados:
          (json['total_pares_avaliados'] as num?)?.toInt() ?? 0,
      graves: (json['graves'] as num?)?.toInt() ?? 0,
      moderadas: (json['moderadas'] as num?)?.toInt() ?? 0,
      leves: (json['leves'] as num?)?.toInt() ?? 0,
      semInteracaoConhecida:
          (json['sem_interacao_conhecida'] as num?)?.toInt() ?? 0,
      alertasPerfil: (json['alertas_perfil'] as num?)?.toInt() ?? 0,
      atencaoEspecial: (json['atencao_especial'] as num?)?.toInt() ?? 0,
    );
  }
}

class InteractionEvaluationResponse {
  const InteractionEvaluationResponse({
    required this.listaId,
    required this.listaNome,
    required this.perfilId,
    required this.perfilApelido,
    required this.plano,
    required this.avisoInformativo,
    required this.baseConhecimento,
    required this.alertasGravesBloqueados,
    required this.resumo,
    this.atencaoEspecial = const [],
    required this.itens,
  });

  final String listaId;
  final String listaNome;
  final String perfilId;
  final String perfilApelido;
  final String plano;
  final String avisoInformativo;
  final KnowledgeBaseMeta baseConhecimento;
  final bool alertasGravesBloqueados;
  final InteractionSummaryModel resumo;
  final List<SpecialAttentionItemModel> atencaoEspecial;
  final List<InteractionResultItem> itens;

  factory InteractionEvaluationResponse.fromJson(Map<String, dynamic> json) {
    return InteractionEvaluationResponse(
      listaId: (json['lista_id'] as String?) ?? '',
      listaNome: (json['lista_nome'] as String?) ?? '',
      perfilId: (json['perfil_id'] as String?) ?? '',
      perfilApelido: (json['perfil_apelido'] as String?) ?? '',
      plano: (json['plano'] as String?) ?? 'gratuito',
      avisoInformativo: (json['aviso_informativo'] as String?) ?? '',
      baseConhecimento: KnowledgeBaseMeta.fromJson(
        (json['base_conhecimento'] as Map<String, dynamic>?) ?? const {},
      ),
      alertasGravesBloqueados:
          (json['alertas_graves_bloqueados'] as bool?) ?? false,
      resumo: InteractionSummaryModel.fromJson(
        (json['resumo'] as Map<String, dynamic>?) ?? const {},
      ),
      atencaoEspecial:
          ((json['atencao_especial'] as List<dynamic>?) ?? const [])
              .map(
                (e) => SpecialAttentionItemModel.fromJson(
                  e as Map<String, dynamic>,
                ),
              )
              .toList(),
      itens: ((json['itens'] as List<dynamic>?) ?? const [])
          .map((e) => InteractionResultItem.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class SubscriptionModel {
  const SubscriptionModel({
    required this.id,
    required this.plano,
    required this.status,
    required this.canal,
    required this.provedor,
    required this.externalSubscriptionId,
    required this.periodoInicio,
    required this.periodoFim,
    this.canceladaEm,
  });

  final String id;
  final String plano;
  final String status;
  final String canal;
  final String provedor;
  final String externalSubscriptionId;
  final String periodoInicio;
  final String periodoFim;
  final String? canceladaEm;

  factory SubscriptionModel.fromJson(Map<String, dynamic> json) {
    return SubscriptionModel(
      id: (json['id'] as String?) ?? '',
      plano: (json['plano'] as String?) ?? 'gratuito',
      status: (json['status'] as String?) ?? '',
      canal: (json['canal'] as String?) ?? '',
      provedor: (json['provedor'] as String?) ?? '',
      externalSubscriptionId:
          (json['external_subscription_id'] as String?) ?? '',
      periodoInicio: (json['periodo_inicio'] as String?) ?? '',
      periodoFim: (json['periodo_fim'] as String?) ?? '',
      canceladaEm: json['cancelada_em'] as String?,
    );
  }
}

class SubscriptionStatusResponse {
  const SubscriptionStatusResponse({
    required this.usuarioId,
    required this.planoEfetivo,
    required this.liberadoEmTodasPlataformas,
    required this.assinaturas,
  });

  final String usuarioId;
  final PlanPolicyModel planoEfetivo;
  final bool liberadoEmTodasPlataformas;
  final List<SubscriptionModel> assinaturas;

  factory SubscriptionStatusResponse.fromJson(Map<String, dynamic> json) {
    return SubscriptionStatusResponse(
      usuarioId: (json['usuario_id'] as String?) ?? '',
      planoEfetivo: PlanPolicyModel.fromJson(
        (json['plano_efetivo'] as Map<String, dynamic>?) ?? const {},
      ),
      liberadoEmTodasPlataformas:
          (json['liberado_em_todas_plataformas'] as bool?) ?? true,
      assinaturas: ((json['assinaturas'] as List<dynamic>?) ?? const [])
          .map((e) => SubscriptionModel.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class WebCheckoutResponse {
  const WebCheckoutResponse({
    required this.assinatura,
    required this.metodo,
    this.checkoutUrl,
    this.pixCopiaECola,
    this.pixExpiraEm,
  });

  final SubscriptionModel assinatura;
  final String metodo;
  final String? checkoutUrl;
  final String? pixCopiaECola;
  final String? pixExpiraEm;

  factory WebCheckoutResponse.fromJson(Map<String, dynamic> json) {
    final checkout = (json['checkout'] as Map<String, dynamic>?) ?? const {};
    return WebCheckoutResponse(
      assinatura: SubscriptionModel.fromJson(
        (json['assinatura'] as Map<String, dynamic>?) ?? const {},
      ),
      metodo: (checkout['metodo'] as String?) ?? '',
      checkoutUrl: checkout['checkout_url'] as String?,
      pixCopiaECola: checkout['pix_copia_e_cola'] as String?,
      pixExpiraEm: checkout['pix_expira_em'] as String?,
    );
  }
}
