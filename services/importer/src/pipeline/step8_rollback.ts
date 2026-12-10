import type { ImporterRepository, KnowledgeBaseSnapshot } from './types.js';

/**
 * Passo 8: Rollback versionado.
 * Restaura a producao exatamente para um snapshot publicado anteriormente,
 * exigindo identificacao humana e motivo para manter a rastreabilidade (Regras 4 e 5).
 */
export async function rollbackToVersion(options: {
  repo: ImporterRepository;
  targetVersion: string;
  requestedBy: string;
  reason: string;
  rolledBackBatchId?: string;
}): Promise<{
  restoredSnapshot: KnowledgeBaseSnapshot;
  restoredAt: string;
}> {
  if (!options.requestedBy.trim()) {
    throw new Error('Identificacao humana (requestedBy) obrigatoria para rollback.');
  }
  if (!options.reason.trim()) {
    throw new Error('Motivo (reason) obrigatorio para rollback.');
  }

  const snapshot = await options.repo.getSnapshot(options.targetVersion);
  if (!snapshot) {
    throw new Error(
      `Snapshot nao encontrado para a versao "${options.targetVersion}".`,
    );
  }

  await options.repo.restoreSnapshotState({
    snapshot,
    requestedBy: options.requestedBy.trim(),
    reason: options.reason.trim(),
  });

  if (options.rolledBackBatchId) {
    await options.repo.updateStagingBatchStatus(
      options.rolledBackBatchId,
      'revertido',
    );
  }

  return {
    restoredSnapshot: snapshot,
    restoredAt: new Date().toISOString(),
  };
}
