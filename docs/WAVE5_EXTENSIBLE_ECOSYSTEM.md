# Onda 5 — Ecossistema extensível (W5-A a W5-D)

Bloco de 08/12/2026 sobre a base `0446087` (`v1.3-development`). Custo adicional: **R$ 0/mês** (sem IA paga, sem serviço externo, sem deploy, sem migration remota). Implementa as pré-condições do roadmap (`docs/STUDYAI_FUTURE_ROADMAP.md` §3, §7.1, §7.4): modelo de permissões, revisão de licença e privacidade por pacote, assinatura verificável e sandbox real no servidor.

## 1. Modelo

Uma **extensão** é um pacote **declarativo por conta**: um manifesto JSON com metadados, declaração de privacidade, permissões e 1–5 ferramentas (`tools[]`). Cada ferramenta traz o corpo de `function run(input)` (recebe string, devolve string) que só executa no sandbox. Não existe loja, preço, catálogo público nem compartilhamento entre contas; o pacote pertence a quem o importou (`extension_packages.owner_user_id`).

Regras não negociáveis implementadas:

| Regra | Onde |
|---|---|
| Importar **nunca** ativa: nasce `disabled`, sem permissões concedidas | `ExtensionStore.importManifest` |
| Ativar exige **todas** as permissões solicitadas aprovadas e assinatura não inválida; sem assinatura exige aceite explícito do risco | `ExtensionStore.toggle` |
| Revogar qualquer permissão desativa na hora (`revoked`); reaprovar volta a `disabled` | `ExtensionStore.setPermissions` |
| Isolamento por usuário: toda consulta filtra por `user_id`; terceiros recebem `404` | `ExtensionStore` (`user_id = $1 AND id = $2`) |
| Trilha de auditoria **append-only** (UPDATE/DELETE bloqueados por trigger; a cascata da exclusão da conta é preservada) | migration `0015` |
| A trilha registra metadados (ferramenta, status, tempo, bytes), **nunca** o texto do usuário nem a saída | `ExtensionStore.execute` |

## 2. Checkpoints

### W5-A — Migration `0015`, manifesto e permissões
- `migrations/0015_wave5_extensible_ecosystem.sql` + rollback; `schema.sql` sincronizado (**57 → 60 tabelas**); `postgresHealth()` valida as três:
  - `extension_packages` (slug, SemVer, autor, `license_spdx`, `privacy_summary`, `requested_permissions`, `manifest_json`, `manifest_sha256`, `signature_status verified|unsigned|invalid`; `UNIQUE (owner_user_id, manifest_sha256)`);
  - `user_installed_extensions` (`status disabled|enabled|revoked`, `granted_permissions` JSONB, `approved_at`; `UNIQUE (user_id, package_id)` e `UNIQUE (user_id, package_slug)`);
  - `extension_audit_logs` (`install`, `approve_permissions`, `revoke_permissions`, `enable`, `disable`, `sandbox_execute`, `sandbox_blocked`).
- `src/features/extensions/contracts.ts` e `ExtensionManifestValidator` (função pura e determinística): SemVer estrito, slug `^[a-z][a-z0-9-]{2,39}$` (sem ponto, logo nunca colide com skills `grupo.nome`), IDs reservados (11 ferramentas canônicas, termos de autoridade e prefixos `studyai`, `core-`, `system-`), campos desconhecidos recusados, permissões em lista fechada (`context:notes`, `context:flashcards`, `context:library_metadata`, `tool:transform_text`, `tool:quiz_formatter`), `networkAccess: "none"` obrigatório, privacidade obrigatória (sem coleta de dados pessoais nem compartilhamento com terceiros).

### W5-B — Licença, privacidade e assinatura
- `ExtensionTrustService` (apenas `node:crypto`): JSON canônico + SHA-256 do manifesto sem o bloco `signature`; verificação HMAC-SHA256 (segredo `EXTENSION_SIGNING_SECRET`, ≥ 16 caracteres, `keyId` `local-hmac`) e Ed25519 (`EXTENSION_ED25519_PUBLIC_KEYS`, JSON `keyId → SPKI base64/PEM`); comparação em tempo constante.
- Resultado: sem assinatura → `unsigned`; assinatura que confere → `verified`; qualquer divergência (conteúdo alterado depois de assinar, chave desconhecida, chave não configurada, algoritmo/valor malformado) → `invalid`. `invalid` nunca é aprovado, ativado nem executado.
- Licenças aceitas (SPDX): MIT, Apache-2.0, BSD-2/3-Clause, ISC, GPL-3.0(-only/-or-later), MPL-2.0, CC-BY-4.0, CC0-1.0, Unlicense.

### W5-C — Sandbox, store e APIs
- `ExtensionSandboxRunner`: cada execução usa um `worker_threads` descartável com `env: {}`, limites de memória e kill rígido (2 000 ms), e um contexto `node:vm` **sem protótipo**, sem `process`, `require`, `fetch`, `fs`, rede, `Buffer`, timers, e com `codeGeneration: { strings: false }` (`eval`/`Function` bloqueados). O código recebe só uma string e devolve só uma string. Entrada/saída ≤ 64 KB, fonte ≤ 8 KB, no máximo 4 sandboxes simultâneos. A saída passa por `sanitizeUntrustedBoundaries` e é entregue também como bloco `wrapUntrustedMaterialData`.
- APIs (sessão ativa, CSRF, rate limit, `Cache-Control: private, no-store`): `GET/POST /api/extensions`, `GET /api/extensions/[id]`, `POST /api/extensions/[id]/permissions`, `/toggle`, `/execute`. Erros de domínio: `INVALID_MANIFEST` (400, com lista de códigos), `SIGNATURE_INVALID`, `PERMISSIONS_NOT_APPROVED`, `UNSIGNED_RISK_NOT_ACCEPTED`, `EXTENSION_NOT_ENABLED` (409), `PERMISSION_NOT_GRANTED` (403), `NOT_FOUND` (404).
- **Decisão sobre `ToolGateway`/`SkillRegistry`**: as extensões **não** são registradas nos registros globais (que seguem com as 33 skills e as ferramentas canônicas, flags desligadas). O catálogo de execução é por usuário (`ExtensionStore`), o que garante que a extensão de A não existe nem pode ser invocada por B. Integrar ferramentas de extensão ao fluxo de chat do Tool Gateway fica como evolução explícita, dependente de autorização.
- Honestidade sobre o escopo das permissões `context:*`: o servidor não lê notas, flashcards ou biblioteca (ficam no cliente). A permissão controla qual origem de texto o usuário pode declarar ao executar (`contextSource`); sem ela, `403`.

### W5-D — Interface, testes e fechamento
- `/configuracoes` → categoria **Extensões** (`ExtensionsManagerPanel`, `ExtensionsClient`): importar manifesto, ficha de licença/privacidade/integridade, selo de assinatura (`Verificada`, `Não assinada`, `Assinatura inválida`), checklist de permissões, aprovar/revogar, ativar/desativar, teste no sandbox e histórico de auditoria. Sem qualquer elemento de loja ou marketplace (o teste E2E verifica a ausência dos termos).
- `tests/wave5-extensible-ecosystem.spec.ts` (10 testes, `retries=0`), `tests/lote4-infrastructure-readiness.spec.ts` atualizado (60 tabelas, `0015` em upgrade/rollback/idempotência), `playwright.ex1a.config.ts` (`WAVE5_PG_FIXTURE`) e `.github/workflows/ci.yml` (`WAVE5_PG_FIXTURE`, `EXTENSION_SIGNING_SECRET` de uso exclusivo da CI).

## 3. Critérios de aceite

| Critério | Evidência |
|---|---|
| CA-01 manifesto inválido/ID reservado/sem licença/sem privacidade/assinatura adulterada | unitários + API/PG: `400 INVALID_MANIFEST` com código e nada instalado; adulterada vira `invalid` e recebe `409 SIGNATURE_INVALID` em aprovar, ativar e executar |
| CA-02 nasce desativada; nada executa antes da aprovação | API/PG: `disabled`, `grantedPermissions: []`, `execute` → `EXTENSION_NOT_ENABLED`, `toggle` parcial → `PERMISSIONS_NOT_APPROVED`; E2E: botão de execução só existe após ativar |
| CA-03 isolamento A→B | API/PG: B vê catálogo vazio e recebe `404` em detalhe, permissões, toggle e execute com o id de A; B importa o mesmo manifesto como instalação própria |
| CA-04 sandbox bloqueia env/fs/rede/loop e audita | unitários com o runner real (`process`, `require`, `fetch`, `eval`, `Function`, escape por `constructor`, laço infinito → `timeout` < 3,5 s, memória → `resource_limit`, I/O > 64 KB) + API/PG: `sandbox_blocked` ×2 e `sandbox_execute` ×1 na trilha, sem o texto do usuário |
| CA-05 UI sem overflow e sem marketplace | E2E Chromium `390×844` e desktop |

## 4. Validação local (`--retries=0`, PG18 descartável na porta `54733`, encerrado ao final; demo `54633` intacta)
- `wave5-extensible-ecosystem`: **10/10** (unitários, API + PG com append-only e cascata da exclusão de conta, E2E multi-contexto).
- Regressões: `lote4` **7/7** (60 tabelas, upgrade/rollback/idempotência incluindo `0015`); `ex3a` + `ex3b` + `ex3c` + `ex2d` **25/25**.
- `typecheck`, `lint` (0 erros; 41 avisos preexistentes, nenhum novo), `build` (rotas `/api/extensions/**` presentes) e `git diff --check` aprovados.

## 5. CI e riscos conhecidos
- CI do commit `0446087` (run `47945895826`): `quality` e `e2e (1..4)` aprovados — a falha de `tests/workspace-v2.spec.ts:66` do run anterior **não se repetiu** (intermitência preexistente do runner, sem retry nem alteração do teste). O job `postgres` falhou na etapa "EX-1A through EX-3C"; os logs exigem autenticação no GitHub e a API pública só expõe "exit code 1". Reprodução local da cadeia completa com o mesmo banco/role restrita da CI (`studyai_mm2e_ci`/`studyai_mm2e_app`): **62 aprovados e 2 falhas** em `ex2a-applications-e2e` (trava em "Preparando seu espaço de estudos…") e `ex2b-attempts-e2e` (timeout de 5 s; passa isolado). A falha de `ex2a` ocorre igualmente em `c289ca6` (verificado em worktree temporário), portanto é local/ambiental e não regressão; os 7 testes da EX-3C e os 10 da Onda 5 passaram dentro da cadeia. A causa exata da falha remota **não foi comprovada**. Para torná-la visível sem login, a etapa passou a usar `--reporter=list,github` (os testes que falharem viram anotações públicas).
- O sandbox usa `worker_threads` + `node:vm` com proteções em camadas, **não** um isolamento por processo/contêiner do sistema operacional. É adequado para ferramentas declarativas de texto e **não** deve ser usado para código de origem hostil sem uma camada adicional (processo separado com limites do SO) antes de qualquer abertura pública.
- O servidor não executa o código das extensões fora do sandbox, mas a mensagem de erro de uma ferramenta (≤ 300 caracteres) pode refletir texto do usuário e vai para o campo `reason` da trilha (truncado a 120 caracteres).
- A verificação de assinatura depende das chaves configuradas no ambiente; sem chave configurada, qualquer pacote assinado fica `invalid` (falha fechada).

## 6. Próximos módulos (roadmap §7.1)
Concluída a `Onda 5`, a ordem canônica segue com os **módulos futuros aprovados** (§7.6: `GAME-1`, `GAME-2`, `GAME-3`, `SIM-1`, `SIM-2`, `MEDIA-1`, `IA-2`, `STUDIO-1`, `STUDIO-2`, `KNOW-1`, `CREATOR-1`), cada um **somente com autorização individual**, e `MON-1` como trilha independente que depende de autorização específica. Nada disso foi iniciado. Campus Virtual, Rede Social Acadêmica, Marketplace e Study Podcast seguem fora do roadmap.
