# Exam Studio — Contrato de integração EX-1A

O cliente importa os tipos da visão pública de `src/features/exam-studio/contracts.ts` e os tipos privados de autoria de `src/features/exam-studio/authoring.ts`.

| Método | Caminho sob `/api/exam-studio` | Corpo e retorno |
|---|---|---|
| GET | `/questions`, `/exams` | `Page<QuestionSummary>` ou `Page<ExamSummary>` |
| POST | `/questions`, `/exams` | `{ draft, idempotencyKey }`; detalhe com HTTP 201 (primeira gravação), 200 (reenvio) |
| GET | `/questions/[id]`, `/exams/[id]` | `QuestionDraft` ou `ExamDraft` |
| PATCH | `/questions/[id]`, `/exams/[id]` | Substituição integral do rascunho + `expectedRevision`; detalhe |
| DELETE | `/questions/[id]`, `/exams/[id]` | `{ expectedRevision }`; detalhe arquivado |
| POST | `/questions/[id]/duplicate`, `/exams/[id]/duplicate` | `{ expectedRevision, idempotencyKey }`; detalhe da cópia |
| POST | `/questions/[id]/versions` | `{ expectedRevision, idempotencyKey }`; `QuestionVersion` |
| GET | `/questions/[id]/versions/[versionId]` | `QuestionVersion` privada |
| GET | `/exams/[id]/preview` | `ExamPreview`, projetada com as mesmas informações que um participante poderá ver |

Listas usam `page` (1), `limit` (20, máximo 50), `archived` (false) e `search`. O banco de questões também aceita `discipline`, `topic`, `tag`, `kind`, `difficulty` e `style`. Reordenar consiste em enviar a nova sequência de itens em PATCH, mantendo os IDs de cada item. Duplicatas recebem novo ID e revisão 1. Uma questão duplicada precisa da própria aprovação. Arquivamento preserva versões referenciadas.

Todas as rotas exigem sessão ativa e o cabeçalho `X-StudyAI-Session-User`. Mutações também exigem `X-CSRF-Token`. Usar o cliente de autenticação existente. Distinguir carregamento, lista vazia, salvamento em andamento e erro. Aceitar respostas apenas na sessão que fez a solicitação. Em `409 REVISION_CONFLICT`, manter a edição local, carregar a revisão do servidor para comparação e reenviar somente por ação do autor. O detalhe e a prévia refletem a última edição salva.

- `400 INVALID_INPUT` ou `INVALID_REFERENCE` com `field` quando aplicável. JSON malformado devolve `JSON_INVALID`. IDs de recurso são UUIDs. Referências inválidas e de terceiros têm a mesma resposta.
- `401 AUTH_REQUIRED`, `403 CSRF_INVALID`, `404 NOT_FOUND`, `409 SESSION_CHANGED`, `409 ARCHIVED`, `409 IDEMPOTENCY_CONFLICT`, `413 PAYLOAD_TOO_LARGE`, `429` por limite, `503` por indisponibilidade.
- Enviar uma chave por intenção de criar, duplicar ou aprovar. Reusar a mesma chave e a mesma entrada quando a resposta se perder.
- Aprovar grava uma revisão imutável sem incrementar a revisão do rascunho. Um segundo pedido para a mesma revisão só é aceito com a mesma chave. Reenvios de criação e duplicação retornam o estado atual do mesmo recurso.

Exemplo de criação:

```json
{
  "idempotencyKey": "criar-q-matrizes-1",
  "draft": {
    "kind": "true_false",
    "title": "Matriz identidade",
    "prompt": "A identidade é neutra para a multiplicação matricial compatível.",
    "discipline": "Matemática",
    "topics": ["Matrizes"],
    "tags": ["Álgebra"],
    "difficulty": "easy",
    "style": "college",
    "assets": [],
    "fields": {},
    "provenance": {"kind": "manual"},
    "maxUnits": 500,
    "correction": {"correct": true}
  }
}
```

Exemplo de atualização de prova com uma questão aprovada:

```json
{
  "expectedRevision": 2,
  "title": "Prova de Álgebra",
  "instructions": "Leia o enunciado.",
  "items": [
    {"id": "item-1", "questionVersionId": "11111111-1111-4111-8111-111111111111", "maxUnits": 500}
  ]
}
```

Exemplo de conflito de revisão: `{"error":"REVISION_CONFLICT","currentRevision":3}`.

Os pontos usam unidades inteiras. As alocações por alternativa, par, posição ou lacuna totalizam a parcela principal da questão. Se houver justificativa, a soma dos critérios dela é descontada do total antes de validar a parcela principal. Rubricas de discursivas e programação são obrigatórias. Em cálculo, tolerância absoluta finita e não negativa. EX-1A armazena a regra de pontuação parcial. A aplicação e a correção de respostas reais terão seu próprio fluxo.

Mídia referencia arquivo da conta com `fileId`, hash SHA-256 em base64url devolvido pelo upload, tipo e texto alternativo. O frontend solicita o arquivo autenticado sem cache. O ETag forte identifica a versão armazenada. Antes de reproduzir, o frontend também calcula o SHA-256 dos bytes recebidos e compara com a revisão aprovada. Se o arquivo tiver sido substituído ou removido, mostra indisponibilidade. A retenção de mídia publicada fica no EX-1E. A prévia contém o enunciado da justificativa e mantém os critérios privados.
