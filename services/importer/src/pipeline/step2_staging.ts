import { randomUUID } from 'node:crypto';
import {
  assertAllowedSourceUrl,
  isCommercialPublicationAllowed,
  SOURCE_REGISTRY,
} from '../sources/policy.js';
import type {
  ImporterRepository,
  RawCollectedDocument,
  StagingBatchRecord,
  StagingDocumentRecord,
} from './types.js';

/**
 * Passo 2: Staging obrigatorio.
 * Persiste todos os documentos brutos coletados em tabelas de staging com
 * sinalizacao explicita de licenca e permissao de uso comercial.
 * Nada vai ao ar sem passar por este estagio.
 */
export async function stageCollectedDocuments(options: {
  repo: ImporterRepository;
  targetVersion: string;
  sourceName: string;
  scheduledTrigger: string;
  documents: RawCollectedDocument[];
}): Promise<{
  batch: StagingBatchRecord;
  stagedDocuments: StagingDocumentRecord[];
}> {
  const batchId = randomUUID();
  await options.repo.createStagingBatch({
    id: batchId,
    targetVersion: options.targetVersion,
    sourceName: options.sourceName,
    scheduledTrigger: options.scheduledTrigger,
  });

  const now = new Date().toISOString();
  const stagedDocuments: StagingDocumentRecord[] = options.documents.map((doc) => {
    assertAllowedSourceUrl(doc.sourceUrl);
    const policy = SOURCE_REGISTRY[doc.sourceKey];
    const commercialUseAllowed = isCommercialPublicationAllowed(doc.sourceKey);

    return {
      id: randomUUID(),
      batchId,
      sourceKey: doc.sourceKey,
      sourceLicense: policy.license,
      commercialUseAllowed,
      externalId: doc.externalId,
      medicationName: doc.medicationName,
      rawPayload: {
        ...doc.rawPayload,
        sourceUrl: doc.sourceUrl,
        documentReference:
          doc.documentReference ?? `${policy.nome} (${doc.externalId})`,
        activeIngredient: doc.activeIngredient ?? null,
        anvisaRegistration: doc.anvisaRegistration ?? null,
        synonyms: doc.synonyms ?? [],
        labelSections: doc.labelSections ?? null,
        drugInteractionsText: doc.drugInteractionsText,
        researchOnly: policy.researchOnly,
      },
      collectedAt: now,
    };
  });

  await options.repo.saveStagingDocuments(stagedDocuments);
  const batch = await options.repo.updateStagingBatchStatus(batchId, 'staged', {
    documentos_staged: stagedDocuments.length,
    documentos_pesquisa_cc_by_nc: stagedDocuments.filter(
      (d) => !d.commercialUseAllowed,
    ).length,
  });

  return { batch, stagedDocuments };
}
