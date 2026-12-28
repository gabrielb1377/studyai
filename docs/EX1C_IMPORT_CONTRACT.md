# EX-1C — Contrato de Importação Inteligente de Provas

## 1. Objetivo e Princípios
O módulo **EX-1C** adiciona importação determinística e revisão assistida ao **Exam Studio** (`/provas/studio/importar`), reutilizando integralmente:
- os **10 formatos canônicos** de questão definidos em `src/features/exam-studio/contracts.ts` e `src/features/exam-studio/authoring.ts` (sem segundo modelo de questão);
- a API privada de autoria do **EX-1A** (`POST /api/exam-studio/questions`, sempre criando **rascunhos** — nunca aprovando automaticamente);
- os motores locais existentes (`OCRService` com Tesseract `por`/`eng`, `inspectPdf`/`renderPdfPage`, `ContentExtractionService`, `exercise-review`, `FileSecurity`, `SessionOperationManager` e `QuestionEditorForm`).

## 2. Fontes Suportadas e Não-Escopo
| Origem | Suporte EX-1C | Observações |
| :--- | :--- | :--- |
| PDF textual | Sim | Extração nativa via `inspectPdf` |
| PDF escaneado | Sim | Renderização + OCR local Tesseract (`por` + `eng`) |
| PDF misto | Sim | Decisão por página (`text` / `ocr` / `mixed`) |
| DOCX | Sim | Parsing XML via `jszip` com proteção anti-ZIP-bomb/XXE |
| Google Docs exportado | Sim (via PDF ou DOCX) | Sem conector OAuth/API externa nesta etapa |
| PNG / JPEG / WebP | Sim | Validação por magic bytes + OCR local |
| Câmera | Sim | `input accept="image/*" capture="environment"` + OCR local |
| Texto colado | Sim | Segmentação determinística imediata |
| JSON / CSV | Sim | Templates estruturados documentados abaixo |
| Google Forms / Docs API | **Fora de escopo** | Requer autorização futura específica |
| IA externa / execução de código | **Proibido** | Custo adicional **R\$ 0/mês**; código de questões nunca é executado |

## 3. Limites e Segurança de Arquivos
Definidos em `IMPORT_LIMITS` (`src/features/exam-studio/import/contracts.ts`):
- **Tamanho máximo de arquivo**: `20 MB`.
- **Máximo de páginas em PDF**: `40` páginas.
- **Limites anti-ZIP-bomb para DOCX**: máximo `400` entradas, `25 MB` descomprimidos e razão de compressão `<= 100x`; rejeição de path traversal (`../`), macros (`vbaProject.bin`), conteúdo ativo (`<script>`, `<svg>`, executáveis) e `<!DOCTYPE`/`<!ENTITY` (XXE).
- **Validação por conteúdo**: verificação obrigatória de assinaturas binárias (magic bytes) além do MIME/extensão.
- **Concorrência e tempo**: `1` worker OCR por vez, persistência sequencial (`1` por vez), limite máximo de `5 min` por job, `200.000` caracteres em texto colado e `120` questões candidatas por lote.
- **Hashes legados preservados**: o SHA-256 usado em EX-1C para proveniência e fingerprint é isolado no módulo de importação; `getFileContentHash` legado em `src/features/import/import-utils.ts` não é alterado.

## 4. Templates Estruturados Documentados

### 4.1 JSON (`application/json`)
```json
{
  "version": "1",
  "defaults": {
    "discipline": "Matemática",
    "topic": "Funções",
    "difficulty": "medium",
    "style": "enem",
    "maxUnits": 100
  },
  "questions": [
    {
      "title": "Função afim",
      "kind": "single_choice",
      "prompt": "Qual é a raiz da função f(x) = 2x - 6?",
      "options": ["x = 1", "x = 2", "x = 3", "x = 6"],
      "correct": "C",
      "explanation": "2x - 6 = 0 => x = 3."
    }
  ]
}
```

### 4.2 CSV (`text/csv`, UTF-8 com cabeçalho)
Colunas suportadas:
`title,kind,prompt,discipline,topics,tags,difficulty,style,maxUnits,options,correct,explanation,reference,unit,tolerance,language,hint`
- Múltiplas opções ou tópicos separados por `|` (pipe).
- Exemplo:
```csv
title,kind,prompt,discipline,topics,difficulty,style,maxUnits,options,correct,explanation
"Função afim","single_choice","Qual é a raiz de f(x) = 2x - 6?","Matemática","Funções","medium","enem",100,"x = 1|x = 2|x = 3|x = 6","C","2x - 6 = 0 => x = 3"
```

## 5. Deduplicação, Idempotência, Falhas Parciais e Cancelamento
- **Deduplicação**:
  - `exact_fingerprint`: SHA-256 sobre tipo + enunciado normalizado + opções/itens canônicos. Detectado no lote atual e no banco da conta ativa.
  - `similar_text`: similaridade lexical (Jaccard >= 0,72) exibida **apenas como aviso informativo**, nunca tratada como prova de duplicidade.
  - Ações disponíveis por duplicata: **Ignorar**, **Revisar** ou **Importar separadamente**. Nenhuma questão existente é sobrescrita automaticamente.
- **Persistência e Idempotência**:
  - Persistência ocorre **somente após confirmação explícita** do usuário.
  - Toda questão importada é gravada como **rascunho** (`POST /api/exam-studio/questions`, `latestVersionId === null`), com `provenance.kind === "import"`.
  - Cada item usa chave estável `ex1c:${operationId}:${tempId}`: reenviar itens com falha não duplica itens já confirmados.
- **Falhas parciais e Cancelamento**:
  - O envio pode ser cancelado a qualquer momento via `AbortSignal` ou transição de sessão (`SessionOperationManager`).
  - Itens ainda não enviados são marcados como `cancelled`.
  - **Semântica honesta**: rascunhos já confirmados pelo servidor (`status === "created"`) **permanecem salvos** e não são revertidos automaticamente; o relatório final exibe `alreadyConfirmedNotice: true` com o resultado individual por item.
  - Respostas tardias de uma sessão A após logout ou troca para a sessão B são descartadas pela verificação de `sessionUserId` + `sessionGeneration` + `AbortSignal`.
