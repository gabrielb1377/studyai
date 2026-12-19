# Exam Studio — Contrato de Publicação Definitiva, Versões Imutáveis e Retenção de Mídia (EX-1E)

Base homologada: `16a53dcd8e1e525e52340c6e96e042400c38b680` (`integration/v1.3-ex1`, CI `47223532794` 6/6).

## 1. Rotas HTTP (`/api/exam-studio/exams/[id]/...`)

Todas as rotas exigem sessão ativa (`requireActiveSession`), cabeçalho `X-StudyAI-Session-User`, `Cache-Control: private, no-store`, rate limit estrito e isolamento estrito de propriedade (`owner_id`). Mutações exigem `X-CSRF-Token`.

| Método | Caminho | Finalidade e resposta |
|---|---|---|
| `GET` | `/api/exam-studio/exams/[id]/publish` | Retorna `ExamPublicationReadiness`: checklist de prontidão, verificação SHA-256 dos anexos de mídia, `ExamVersionDiff` do rascunho atual contra a última versão publicada e lista de versões publicadas. |
| `POST` | `/api/exam-studio/exams/[id]/publish` | Publica definitivamente a revisão atual do rascunho como snapshot imutável em `exam_studio_exam_versions` e fixa todos os anexos referenciados em `exam_studio_published_assets`. Corpo: `{ expectedRevision, idempotencyKey, approved: true, releaseNotes? }`. Retorna `201` na primeira criação, `200` em reenvio idempotente exato, `409` em conflito de revisão/idempotência/arquivamento ou `400` se o checklist possuir itens bloqueantes. |
| `GET` | `/api/exam-studio/exams/[id]/versions` | Lista `PublishedExamVersionSummary[]` em ordem decrescente de `versionNumber`. |
| `GET` | `/api/exam-studio/exams/[id]/versions/[versionId]` | Retorna `PublishedExamVersionDetail` da versão imutável. Aceita `?compareTo=<otherVersionId|draft>` para incluir `diff: ExamVersionDiff`. |
| `GET` | `/api/exam-studio/exams/[id]/versions/[versionId]/export` | Exporta a versão imutável em `?format=pdf|html|json&mode=student|answer_key`. O modo `student` usa projeção allowlist (`projectQuestion`) e nunca inclui gabarito, rubrica ou explicação do autor. Retorna `Content-Disposition: attachment` e `X-Content-Type-Options: nosniff`. |

## 2. Retenção de mídia publicada (Migration `0007`)

- Tabela aditiva `exam_studio_published_assets` vincula `(owner_id, exam_version_id, file_id, asset_hash, mime_kind)` no mesmo commit transacional da publicação.
- O trigger `exam_studio_protect_published_files` na tabela `files` e a verificação prévia em `CloudDatabase.saveFile`/`CloudDatabase.deleteFile` impedem:
  - remoção (`DELETE /api/files/[id]`) de arquivo referenciado por versão publicada (`409 FILE_RETAINED_BY_PUBLISHED_EXAM`);
  - sobrescrita com hash ou MIME divergente (`PUT /api/files/[id]`) de arquivo retido (`409 FILE_RETAINED_BY_PUBLISHED_EXAM`), antes de qualquer alteração ou remoção no S3.
- A exclusão integral da conta (`DELETE FROM users WHERE id = $1`) permanece preservada em cascata (LGPD).
- A tabela `exam_studio_published_assets` herda o trigger de imutabilidade `exam_studio_keep_history()`.

## 3. Reversão segura

- Reversão de código sem perda de dados: `git revert` no commit de integração, preservando `exam_studio_exam_versions` e `exam_studio_published_assets`.
- Em ambiente descartável (ou com snapshot verificado e autorização explícita): aplicar `migrations/0007_ex1e_published_media_retention.rollback.sql`.
