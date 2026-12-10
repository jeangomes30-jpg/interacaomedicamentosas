import type { FastifyInstance } from 'fastify';
import type { ApiEnv } from '../config/env.js';
import type { ApiRepository } from '../repositories/types.js';
import { authenticateRequest } from '../security/authGuard.js';

export interface MedicationRouteDeps {
  env: ApiEnv;
  repo: ApiRepository | null;
}

export async function registerMedicationRoutes(
  app: FastifyInstance,
  deps: MedicationRouteDeps,
): Promise<void> {
  // Busca estritamente na tabela medications (base propria estruturada - Regra 1 e Regra 4)
  app.get('/medicamentos', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;

    const query = (request.query ?? {}) as Record<string, unknown>;
    const busca = typeof query.busca === 'string' ? query.busca.trim() : '';
    const rawLimit =
      typeof query.limite === 'string'
        ? Number.parseInt(query.limite, 10)
        : 20;
    const limite =
      Number.isFinite(rawLimit) && rawLimit >= 1 && rawLimit <= 50
        ? rawLimit
        : 20;

    const medications = await deps.repo.searchMedications(busca, limite);

    return reply.code(200).send({
      consulta: busca,
      total: medications.length,
      resultados: medications.map((med) => ({
        id: med.id,
        nome_canonico: med.canonicalName,
        principio_ativo: med.activeIngredient,
        sinonimos: med.synonyms,
      })),
      base_conhecimento: {
        fonte: deps.env.knowledgeBaseSource,
        versao: deps.env.knowledgeBaseVersion,
      },
    });
  });
}
