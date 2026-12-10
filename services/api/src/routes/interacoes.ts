import type { FastifyInstance } from 'fastify';
import type { ApiEnv } from '../config/env.js';
import { getPlanPolicy } from '../domain/plans.js';
import { evaluateInteractions } from '../engine/index.js';
import { generateConsultationPdf } from '../reports/pdfGenerator.js';
import type { ApiRepository } from '../repositories/types.js';
import { authenticateRequest } from '../security/authGuard.js';
import type { HealthFieldCipher } from '../security/encryption.js';
import { decryptProfile } from './perfisSaude.js';

export interface InteractionRouteDeps {
  env: ApiEnv;
  repo: ApiRepository | null;
  cipher: HealthFieldCipher | null;
}

export async function registerInteractionRoutes(
  app: FastifyInstance,
  deps: InteractionRouteDeps,
): Promise<void> {
  async function evaluateListForUser(listId: string, userId: string) {
    if (!deps.repo || !deps.cipher) {
      throw new Error('Dependencias internas indisponiveis.');
    }

    const list = await deps.repo.findMedicationListByIdAndUser(listId, userId);
    if (!list) return { ok: false as const, code: 404, codigo: 'LISTA_NAO_ENCONTRADA', erro: 'Lista de medicamentos nao encontrada.' };

    const encryptedProfile = await deps.repo.findHealthProfileByIdAndUser(
      list.profileId,
      userId,
    );
    if (!encryptedProfile) {
      return {
        ok: false as const,
        code: 404,
        codigo: 'PERFIL_NAO_ENCONTRADO',
        erro: 'Perfil de saude vinculado a esta lista nao foi encontrado.',
      };
    }

    const profile = decryptProfile(encryptedProfile, deps.cipher);
    const medications = list.itens.map((item) => item.medication);
    const medicationIds = medications.map((m) => m.id);

    const [interactions, safetyRules] = await Promise.all([
      deps.repo.findActiveInteractionsForMedications(medicationIds),
      deps.repo.findActiveSafetyRulesForMedications(medicationIds),
    ]);

    const evaluation = evaluateInteractions({
      profile: {
        id: profile.id,
        apelido: profile.apelido,
        idade: profile.idade,
        alergias: profile.alergias,
        condicoes: profile.condicoes,
        gestanteOuLactante: profile.gestante_ou_lactante,
      },
      medications,
      interactions,
      safetyRules,
      knowledgeBase: {
        fonte: deps.env.knowledgeBaseSource,
        versao: deps.env.knowledgeBaseVersion,
      },
    });

    return { ok: true as const, list, profile, medications, evaluation };
  }

  /**
   * Avalia todas as combinacoes de pares e regras de perfil da lista de medicamentos.
   * Regra 1: consulta SOMENTE a base propria estruturada via motor isolado (zero internet/LLM).
   * Regra 3: disponivel em TODOS os planos — alertas graves nunca ficam atras de pagamento.
   * Regra 4: retorna fonte e versao da base no resultado e em cada item.
   */
  app.post(
    '/listas-medicamentos/:id/verificar-interacoes',
    async (request, reply) => {
      const user = await authenticateRequest(request, reply, deps);
      if (!user || !deps.repo) return;
      if (!deps.cipher) {
        return reply.code(503).send({
          codigo: 'CRIPTOGRAFIA_NAO_CONFIGURADA',
          erro: 'Variavel de ambiente HEALTH_ENCRYPTION_KEY nao configurada (Regra 7).',
        });
      }

      const { id } = request.params as { id: string };
      const result = await evaluateListForUser(id, user.id);
      if (!result.ok) {
        return reply.code(result.code).send({
          codigo: result.codigo,
          erro: result.erro,
        });
      }

      return reply.code(200).send({
        lista_id: result.list.id,
        lista_nome: result.list.nome,
        perfil_id: result.profile.id,
        perfil_apelido: result.profile.apelido,
        plano: user.plano,
        ...result.evaluation,
      });
    },
  );

  /**
   * Gera o relatorio informativo da consulta em PDF (application/pdf).
   * Permissao validada exclusivamente no servidor (planos Premium, Familiar e Profissional).
   * Alertas graves seguem sempre gratuitos em /verificar-interacoes (Regra 3).
   */
  app.post(
    '/listas-medicamentos/:id/relatorio-pdf',
    async (request, reply) => {
      const user = await authenticateRequest(request, reply, deps);
      if (!user || !deps.repo) return;
      if (!deps.cipher) {
        return reply.code(503).send({
          codigo: 'CRIPTOGRAFIA_NAO_CONFIGURADA',
          erro: 'Variavel de ambiente HEALTH_ENCRYPTION_KEY nao configurada (Regra 7).',
        });
      }

      const policy = getPlanPolicy(user.plano);
      if (!policy.permiteExportarPdf) {
        return reply.code(403).send({
          codigo: 'RECURSO_EXIGE_PLANO_PAGO',
          erro: 'A exportacao do relatorio em PDF esta disponivel nos planos Premium, Familiar e Profissional.',
          plano: policy.codigo,
          alertas_graves_sempre_gratuitos: policy.alertasGravesLiberados,
        });
      }

      const { id } = request.params as { id: string };
      const result = await evaluateListForUser(id, user.id);
      if (!result.ok) {
        return reply.code(result.code).send({
          codigo: result.codigo,
          erro: result.erro,
        });
      }

      const pdfBuffer = generateConsultationPdf({
        listaNome: result.list.nome,
        perfilApelido: result.profile.apelido,
        plano: policy.nome,
        geradoEmIso: new Date().toISOString(),
        medicamentos: result.medications.map((m) => ({
          nome_canonico: m.canonicalName,
          principio_ativo: m.activeIngredient,
        })),
        avaliacao: result.evaluation,
      });

      const safeFilename = `relatorio-interacoes-${result.list.id}.pdf`;
      return reply
        .code(200)
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `attachment; filename="${safeFilename}"`)
        .send(pdfBuffer);
    },
  );
}
