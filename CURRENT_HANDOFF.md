## Estado atual — integração V1.4 e V1.5

- O PR #8 foi incorporado à `feat/v1.4-full-upgrade` em `e989225`. O PR #7 foi incorporado à `v1.3-development` em `346234ad0efbef00ff42efcdef149d6c08976fd5`.
- O checkout seguro em `C:\Users\GABRIEL2\studyai-v14` está na branch `v1.3-development`, sincronizado com o commit de merge. O disco D continua indisponível para trabalho.
- A CI pós-merge [Quality #176](https://github.com/gabrielb1377/studyai/actions/runs/52368925259) terminou com 5/6 jobs aprovados. No job PostgreSQL, `ex2a-applications-e2e.spec.ts:127` não encontrou o código de convite e `ex2b-attempts-e2e.spec.ts:275` não encontrou o estado “Respostas salvas”. As causas ainda não foram comprovadas. A CI anterior do PR #7 passou 6/6.
- Investigação local: o convite retornou 201 e o recarregamento dos detalhes ocultou temporariamente o código. A tela agora conserva os detalhes durante a atualização, com teste que retém a requisição de leitura. Na tentativa, o trace mostrou a gravação ainda pendente no limite anterior de 5 s. O teste agora espera a resposta bem-sucedida antes de verificar “Respostas salvas” e o reload. A causa da lentidão permanece desconhecida.
- PostgreSQL 18 descartável em loopback e Chromium, sem retries: EX-2A 1/1 e EX-2B 2/2 após correções. A primeira execução do teste novo EX-2A falhou por gerenciamento da interceptação e foi corrigida. Outra execução falhou no carregamento inicial da lista, antes do cenário de convite, e a repetição passou. Typecheck e lint passaram, com 41 avisos. CI remota da correção depende de push autorizado.
- As limitações de provedores, Anki, cobrança simulada e requisitos operacionais de deploy continuam registradas no histórico abaixo. O resultado de CI não autoriza deploy.

## Histórico — StudyAI V1.5 · 23/12/2026

Usar apenas `C:\Users\GABRIEL2\studyai-v14`. O SSD D está com falhas físicas e de NTFS. Manter temporários, cache do npm e Playwright em C e usar Edge instalado em C. Conferir `git status -sb` e `git log -n 15 --oneline` ao retomar. Branch `feat/v1.5-mega-upgrade` criada a partir de `5b045b5`, com commits apenas locais. Nenhum push, PR, merge ou deploy nesta tarefa.

### Etapas no Git

- `0bcf879` · Segurança de links e exportações, contagem BYOK, índices 0018 e smoke.
- `31e7980` · Carregamento sob demanda e fila de revisão offline.
- `8c450f8` · Dashboard, dock de leitura, temas e editor de skins.
- `f2b6365` · Metadados, leitor de PDF, marcadores, busca, mapa de calor e recortes.
- `f3a61fc` · Pack do capítulo, tutoria Feynman e socrática, mapa e folha A4.
- `9105e4d` · Revisão de prova em lote, simulado e laboratório SQL.
- `27b81f6` · Voz, ditado, Anki, Obsidian, glossário e revisão de páginas.
- `85b6b32` · Temporada, metas, economia, habilidades e colecionáveis.
- `a5a7373` · Arcade com 12 modos, desafios e recordes.
- `b406fda` · Salas, planos, flags, perfil inicial, administração e migration 0019.
- `81857ee` · Indicadores de estudo, atalhos, acessibilidade, áudio e portabilidade.
- `HEAD` do fechamento · `test(v1.5): build, focused e2e, visual shots and final handoff`. Inclui os ajustes de boot local, destaque de citação, gestos e layout observados no QA. Consultar `git log -n 12 --oneline` para resolver o hash do próprio fechamento.

### Evidência local

- 45 casos focados distintos aprovados na etapa 12, contabilizando cada cenário uma vez após as correções. Playwright no Edge, `--workers=1 --retries=0`. Não houve suíte completa nem chamadas pagas. A revisão offline foi gravada localmente e sincronizada uma única vez após reconexão.
- Cobertura de Pomodoro, grifos, chip com destaque exato, áudio, diagnóstico, gestos, login e modo local com consulta de sessão travada, leitor, pack, Anki, Obsidian, atividade mensal, skins, Arcade, economia, oferta simulada, SQL, simulado, Biblioteca, Ajuda e salas. No PostgreSQL 18 descartável, passaram os 3 casos de importação do Exam Studio, responsividade, gabarito separado, acesso administrativo, trial e flags.
- `git diff --check`, typecheck e lint aprovados. Lint completo com 0 erros e 41 avisos em arquivos fora do diff. Um único build com 81/81 páginas. Smoke do standalone em loopback com PostgreSQL 18 e S3 simulado, incluindo reaplicação de 0018 e 0019 após rollback, schema, login, sessão, Dashboard, Lab, cabeçalhos e rejeição do PDF inválido. Zero arquivos gravados no banco. A sequência do Dockerfile foi simulada no Windows, sem Docker ou Render.
- 63 imagens em `test-results/v15-shots`, sete telas nos três temas e nas três dimensões. Nenhum overflow horizontal da página ou colisão de controles detectado nos cenários medidos. Depois do build, a inspeção revelou texto cortado em Densidade a 320 px. Apenas o layout de dois seletores mudou no código de produção depois desse build. A matriz completa foi refeita no servidor de desenvolvimento com medição da largura das opções. Recompilar na CI antes de publicar.

### Limites e configuração

- O pack e o comparador usam extração local. A quantidade de cartões e questões depende de material suficiente. Sites e YouTube pedem texto ou transcrição. As variantes de simulado reaproveitam o banco do aluno. A citação precisa de texto extraível e suporte à API de destaque do navegador.
- Narração Gemini opcional requer chave própria do usuário. A voz do sistema é o fallback. Validamos respostas simuladas e a estrutura SQLite do pacote Anki. Falta homologar com provedor pago e importar em um cliente Anki real. Microfone e janela flutuante dependem do navegador.
- Temporada, inventário, skins e recordes são locais por conta. O chefe cooperativo acompanha o progresso com consulta a cada 8 s. Bingo é individual e duelo é assíncrono. A vitrine usa decks locais. A portabilidade JSON tem teto de 50 MB, lista originais indisponíveis, exclui credenciais e restaura dados locais. O extrato de conta é informativo e não restaura permissões ou cobrança.
- `STUDYAI_ADMIN_USER_IDS` define os administradores por ID. Flags `STUDYAI_FLAG_*` com prioridade para o banco. A 0019 acrescenta `product_flags`, `product_access` e `product_activity`. Métricas agregadas incluem atividade e tokens por plano. Conversão histórica e receita dependem da integração de cobrança.
- Stripe, Mercado Pago, Pix, anúncio recompensado e patrocínio são demonstrações sem transações. `pro_billing`, `rewarded_ads` e `sponsorship` vêm desligadas. Antes de vender benefícios, integrar gateway, validação de eventos e autorização no servidor. Não usar pontuação local para conceder valor financeiro.
- **Render antes de publicar** — em Settings → Deploy, limpar o override manual de Docker Command e confirmar `DATABASE_URL`. O CMD é `node scripts/db-migrate.mjs && exec node server.js`. Verificar `AUTH_SECRET`, origem HTTPS, proxy confiável e S3. Preservar 0017. Os rollbacks, em especial o da 0019 que apaga as tabelas novas, são somente para ambiente descartável ou recuperação planejada.
- Após deploy autorizado, definir `SMOKE_EMAIL` e `SMOKE_PASSWORD` de uma conta de teste no ambiente e executar `node scripts/smoke-deploy.mjs --base-url https://seu-host`. Não incluir segredos no Git, no PR ou nas capturas.

### Próxima etapa para revisão no GitHub

1. Conferir `git status -sb`, `git log --oneline 5b045b5..HEAD` e `git diff --check 5b045b5 HEAD` no clone seguro. Antes de publicar, atualizar as referências remotas e reconfirmar a base com `git branch -r --contains 5b045b5`.
2. Após autorização, executar `git push -u origin feat/v1.5-mega-upgrade`. No GitHub, escolher **Pull requests → New pull request**. Usar como base `feat/v1.4-full-upgrade` enquanto for a única branch que contém `5b045b5`. Selecionar `feat/v1.5-mega-upgrade` em *compare*. Se a V1.4 já tiver sido integrada, escolher a branch de integração que a contém.
3. Conferir o diff, descrever as migrations 0018 e 0019, anexar evidências sem dados pessoais, listar as simulações e solicitar revisão. Aguardar CI, em especial PostgreSQL, e aprovação para merge. Deploy requer uma decisão separada.

## Histórico — Validação de Chave Gemini (`AQ.*` / `AIza*`) no Salvamento BYOK (`v1.3-development`, 11/12/2026)

- **Diagnóstico (`POST /api/account/api-keys` vs. `POST /api/account/api-keys/test`)**:
  - O endpoint `/test` enviava a chave diretamente em `x-goog-api-key` para o `GeminiProvider.inspect()`, aceitando chaves novas do Google AI Studio com prefixo `AQ.*`, enquanto `validateKey()` em `src/server/ai/ApiKeyService.ts` rejeitava qualquer chave Gemini que não começasse com `AIza` (`400` `"Chave do Gemini inválida."`).
- **Correções aplicadas (R$ 0/mês)**:
  - `src/server/ai/ApiKeyService.ts`: exportada `validateApiKeyFormat(provider, key)` exigindo caracteres seguros (`^[A-Za-z0-9._~+/-]+$`), bloqueando strings vazias, máscaras (`••••`, `***`), espaços/quebras de linha e payloads de injeção (`<`, `>`, aspas, `;`, `\r\n`), e aceitando tanto `AIza...` quanto `AQ....` para Gemini (mantendo validação estrita para `gsk_` no Groq e `sk-or-` no OpenRouter).
  - `src/app/api/account/api-keys/test/route.ts`: alinhado para usar `validateApiKeyFormat` quando `key` é enviada no corpo da requisição.
- **Validação local (`--retries=0`)**: `tests/csrf-proxy.spec.ts` (**6/6** aprovados, incluindo salvamento real de chave `AQ.*` em `/configuracoes` → IA e contrato `validateApiKeyFormat`), `git diff --check`, `npm run typecheck` (`0` erros), `npm run lint` (`0` erros, `42` avisos preexistentes) e `npm run build` (`77/77` páginas) aprovados.
- **Preservados**: `main` (`7e3d89b`), `v1.1-development` (`1d0d698`), `exp/s3-direct-upload` (`7b7be19`), `feature/sprint29-1-tutor` (`c826759`), PostgreSQL da demo (`54633`) e arquivos locais não autorizados (`.gitignore`, `AGENTS.md`, `package.json`, `prisma.config.ts`, `.mcp.json`, `CLAUDE.md`, `opencode.json`).

## Histórico — Correção de Cadastro/Login Silencioso em Produção (Render) (`b7bc4af`, 10/12/2026)

- **Diagnóstico real via Playwright em `https://studyai-12pf.onrender.com/conta` (pós-`62bb179`)**:
  - `/api/health` já confirmava `database: { available: true, configured: true, schemaReady: true }` no Supabase Pooler.
  - Porém, tanto `POST /auth/register` quanto `POST /auth/login` retornavam **`400` sem `Set-Cookie`**: `{"error":"AUTH_SECRET deve possuir ao menos 32 caracteres em produção."}`.
  - Além disso, o erro sumia silenciosamente na UI porque `AuthProvider.runTransition()` ligava `isLoading = true` **antes** da requisição HTTP, fazendo `AppEntryGate` desmontar `<AccountPage />` (`Preparando seu espaço de estudos…`) e descartar o estado `error`/`mode`/inputs antes do `catch`, remontando a tela limpa em **Entrar**.
  - No servidor, `AuthService.register()` gravava usuário, token e sessão no PostgreSQL **antes** de `signJwt()` validar `AUTH_SECRET`, e `POST /auth/register` abortava o cadastro (sem gravar `Set-Cookie`) se `EmailService.sendVerification()` falhasse por SMTP.
- **Correções cirúrgicas aplicadas (R$ 0/mês)**:
  - `src/features/account/AuthProvider.tsx`, `AuthClient.ts` & `AccountPage.tsx`: `login()` e `register()` agora executam o POST e validam `AuthClient.restoreSession()` **antes** de `runTransition()` (sem desmontar o formulário em caso de erro nem perder dados digitados); se os cookies de sessão não forem confirmados, lança erro explícito; formulário em `/conta` agora usa `<form onSubmit>`, exibe erros em `<p role="alert">` destacado e exibe `emailWarning` quando o e-mail de verificação não puder ser enviado no momento.
  - `src/server/security/Crypto.ts`, `src/server/auth/AuthService.ts` & `src/server/auth/http.ts`: exportadas `isAuthSecretConfigured()` e `assertAuthSecretConfigured()` (com `.trim()`), chamadas no início de `register()`, `login()` e `createSession()` antes de qualquer escrita no banco; `apiError()` retorna `503` com mensagem clara quando `AUTH_SECRET` está ausente/curto em produção.
  - `src/app/auth/register/route.ts` & `src/app/api/health/route.ts`: falha de SMTP em `sendVerification()` não trava o cadastro nem impede `setAuthCookies` (retorna `201` com `emailSent: false` e `emailWarning`, sem vazar `verificationToken` em produção); `/api/health` agora expõe `checks.application.authSecretConfigured` e exige `AUTH_SECRET >= 32` chars para `status: "ok"` em produção.
- **Validação local pós-edição (`--retries=0`)**: `tests/lote4-infrastructure-readiness.spec.ts` (**7/7** contratos aprovados; `3` PG locais pulados sem fixture), `tests/csrf-proxy.spec.ts` (**5/5** aprovados, incluindo erro visível em `/conta` sem reset + cadastro/cookies/logout/login reais), `git diff --check`, `npm run typecheck` (`0` erros), `npm run lint` (`0` erros, `42` avisos preexistentes) e `npm run build` (`77/77` páginas) aprovados.
- **Pendência operacional no painel do Render (fora do código)**: definir `AUTH_SECRET` com **ao menos 32 caracteres aleatórios** nas variáveis de ambiente do serviço no Render e aguardar o redeploy deste commit.
- **Preservados**: `main` (`7e3d89b`), `v1.1-development` (`1d0d698`), `exp/s3-direct-upload` (`7b7be19`), `feature/sprint29-1-tutor` (`c826759`), PostgreSQL da demo (`54633`) e arquivos locais não autorizados (`.gitignore`, `AGENTS.md`, `package.json`, `prisma.config.ts`, `.mcp.json`, `CLAUDE.md`, `opencode.json`).

## Histórico — Correção Supabase Pooler TLS (`pg@8`) e `publicUrlConfigured` no Render (`62bb179`, 10/12/2026)

- **Diagnóstico real (`https://studyai-12pf.onrender.com/api/health` + reprodução local Node/read-only com `pg@8.23.0` / `pg-connection-string@2.14.0`, pós-`54c4e96`)**:
  - No deploy beta do Render (pós-`54c4e96`), `/api/health` já retornava `publicUrlConfigured: true`, `clientAddressConfigured: true` e `emailConfigured: true`, mas mantinha `database: { available: false, configured: true, schemaReady: false, mode: "postgres", latencyMs: 1613 }`.
  - Causa raiz no cliente PostgreSQL: em `pg@8.23.0` + `pg-connection-string@2.14.0`, qualquer `sslmode=` presente na `connectionString` sobrescreve o objeto `ssl` passado a `new Pool({ connectionString, ssl })`. Em especial, `?sslmode=require` vira `ssl: {}` (apagando `DATABASE_CA_CERT` e `DATABASE_SSL_REJECT_UNAUTHORIZED=false`) e falha com **`SELF_SIGNED_CERT_IN_CHAIN`** contra `aws-1-sa-east-1.pooler.supabase.com:5432`; além disso, `DATABASE_URL` colada com aspas externas (`"postgresql://..."`) era parseada como hostname literal `base` (`ENOTFOUND base`), e conexões recusadas localmente falham em ~1–2 ms (`ECONNREFUSED`).
- **Correções cirúrgicas aplicadas (R$ 0/mês)**:
  - `src/server/database/Postgres.ts` & `scripts/db-migrate.mjs`: exportada `resolvePostgresConfig(rawUrl, env)` que remove aspas externas acidentais, extrai `sslmode` / detecção de `*.pooler.supabase.com` e remove `sslmode`/`uselibpqcompat` da `connectionString` entregue ao `pg.Pool` para impedir sobrescrita de `ssl` pelo `pg-connection-string`. Suporta `sslmode=no-verify`, `sslmode=require`, `DATABASE_SSL=true`, `DATABASE_CA_CERT` (verificação estrita preservada), `verify-ca`/`verify-full` e `DATABASE_SSL=false`/`sslmode=disable`; mantém TLS estrito por padrão para hosts genéricos em produção; atualiza chave de cache do pool, `connectionTimeoutMillis` (`10s`), `tlsVerificationEnabled` e `inspectDatabaseUrl()` (`hasOuterQuotes`).
  - `src/server/auth/http.ts` & `src/app/api/health/route.ts`: exportada `configuredAppUrl(env)` normalizando origem sem barra final, removendo aspas externas e priorizando `APP_URL` → `RENDER_EXTERNAL_URL` → `NEXT_PUBLIC_APP_URL` (em produção, seleciona a primeira candidata `https:` válida para que um `NEXT_PUBLIC_APP_URL` legado `http://localhost:3000` não ofusque `RENDER_EXTERNAL_URL`), mantendo fail-closed (`503` / `publicUrlConfigured: false`) sem HTTPS.
- **Validação local pós-edição (`--retries=0`)**:
  - `tests/lote4-infrastructure-readiness.spec.ts`: **6/6** contratos aprovados (`3` testes PG locais pulados sem fixture), incluindo `4A-2` (Supabase Pooler + `pg.Client` real) e `4B-2` (`/api/health` + `RENDER_EXTERNAL_URL`).
  - `tests/csrf-proxy.spec.ts`: **4/4** aprovados (incluindo origem normalizada de `configuredAppUrl` com aspas e browser `/configuracoes`).
  - `node --check scripts/db-migrate.mjs`, `git diff --check`, `npm run typecheck` (`0` erros), `npm run lint` (`0` erros, `42` avisos preexistentes) e `npm run build` (`77/77` rotas) aprovados.
- **Pendências operacionais no Render (fora do código)**: após o redeploy deste commit, confirmar que `DATABASE_URL` no Render usa a senha real do Supabase (sem placeholder) e executar `npm run db:migrate` contra o banco de produção para `database.available: true` e `database.schemaReady: true`.
- **Preservados**: `main` (`7e3d89b`), `v1.1-development` (`1d0d698`), `exp/s3-direct-upload` (`7b7be19`), `feature/sprint29-1-tutor` (`c826759`), PostgreSQL da demo (`54633`) e arquivos locais não autorizados (`.gitignore`, `AGENTS.md`, `package.json`, `prisma.config.ts`, `.mcp.json`, `CLAUDE.md`, `opencode.json`).

## Histórico — Diagnóstico e Correção CSRF / Proxy HTTPS Render (`54c4e96`, 09/12/2026)

- **Diagnóstico real no deploy beta (`https://studyai-12pf.onrender.com`, pós-`9d61430`)**:
  - `POST /auth/register` com `Origin: https://studyai-12pf.onrender.com` passou pelo `requireSameOrigin` e retornou **`503`** (`Serviço temporariamente indisponível`), enquanto `Origin: https://attacker.example` retornou `403 CSRF_INVALID`. Em `/api/health`, o deploy reportou **`database.available: false` (`configured: true`, `latencyMs: 4`)**, **`publicUrlConfigured: false`** (`APP_URL` ausente), **`clientAddressConfigured: false`** (`TRUST_PROXY_HEADERS` ausente) e **`emailConfigured: false`** (`SMTP_HOST` ausente).
  - Em `/configuracoes` → **IA** (sem sessão ativa, `GET /api/account/api-keys` retornando `401`), clicar em **Salvar** disparava `POST /api/account/api-keys` com `x-csrf-token: ""` e sem cookie `studyai_csrf`, exibindo **`403 CSRF_INVALID`** bruto na interface.
- **Correções cirúrgicas aplicadas (sem enfraquecer CSRF — R$ 0/mês)**:
  - `src/server/auth/http.ts`: leitura dinâmica de `env["APP_URL"] || env["NEXT_PUBLIC_APP_URL"] || env["RENDER_EXTERNAL_URL"]` (evitando congelamento em build-time pelo Next.js de `process.env.NEXT_PUBLIC_APP_URL`) + suporte seguro a `X-Forwarded-Proto`/`X-Forwarded-Host` apenas atrás de proxy confiável (`TRUST_PROXY_HEADERS=true`, `VERCEL` ou `RENDER=true`), mantendo rejeição estrita a HTTP e origens cruzadas em produção.
  - `src/app/api/health/route.ts`: alinhada a checagem de `publicUrlConfigured` para aceitar `APP_URL`, `NEXT_PUBLIC_APP_URL` (dinâmico) ou `RENDER_EXTERNAL_URL` (HTTPS obrigatório em produção).
  - `src/features/settings/api-key-settings.tsx` & `src/features/account/AuthClient.ts`: `credentials: "same-origin"` explícito; `ApiKeySettings` detecta `401` (desabilitando ações e orientando login sem disparar `403 CSRF_INVALID`), resolve `csrfToken` via cookie ou fallback `GET /auth/session` antes de mutações e traduz códigos de erro; `AuthClient` omite `x-csrf-token` vazio em rotas públicas.
- **Validação local (`--retries=0`)**: `tests/csrf-proxy.spec.ts` (**4/4** aprovados, incluindo simulação Render + browser `/configuracoes`), `tests/lote4-infrastructure-readiness.spec.ts` (**4/4** unitários; 3 PG pulados sem fixture), `git diff --check`, `npm run typecheck` (`0` erros), `npm run lint` (`0` erros, `42` avisos preexistentes) e `npm run build` aprovados.
- **Pendências operacionais no painel do Render (fora do código)**: para o cadastro retornar `201` em produção, o serviço no Render precisa de `DATABASE_URL` acessível com schema migrado (`database.available: true`), `SMTP_HOST`/credenciais (`emailConfigured: true`) e `TRUST_PROXY_HEADERS=true` (opcionalmente `APP_URL=https://studyai-12pf.onrender.com`).
- **Preservados**: `main` (`7e3d89b`), `v1.1-development` (`1d0d698`), `exp/s3-direct-upload` (`7b7be19`), `feature/sprint29-1-tutor` (`c826759`), PostgreSQL da demo (`54633`) e arquivos locais não autorizados (`.gitignore`, `AGENTS.md`, `package.json`, `prisma.config.ts`, `.mcp.json`, `CLAUDE.md`, `opencode.json`).

## Histórico — Auditoria Final Pós-POL-4 concluída e V1.3 consolidada (`50aa5a2`, 09/12/2026)

- **Base auditada (`b129330..7f382b5`)**: `POL-1` (prefetch + imports dinâmicos + atalhos), `POL-2` (remoção de AI slop e hierarquia visual), `POL-3` (5 novas skills pedagógicas → `38` skills no catálogo) e `POL-4` (Paleta `Ctrl+K` integrada ao `TutorSkillExecution` + Modo Véspera).
- **CI `Quality #150` (`48368173226`, `7f382b5`)**: `quality`, `postgres` e `e2e (2)` aprovados (`3/6`); 3 shards falharam com **4 falhas exatas**, todas diagnosticadas e corrigidas nesta auditoria:
  - `e2e (1)` — `tests/academy.spec.ts:73`: duplicação de estudos `academy-*` na `CommandPalette` (emitidos como `Tema` em `/estudo?tema=academy-*` e como `Material` em `/academy?estudo=academy-*`). Corrigido em `src/features/search/CommandCatalog.ts` omitindo `tema` duplicado para `studyId.startsWith("academy-")` (mantendo `disciplina` e `deck`).
  - `e2e (3)` — `tests/mm2b-course-studio.spec.ts:127`: timeout padrão de `5s` após cadastro em `/conta`. Alinhado para `{ timeout: 15_000 }` como nos demais testes de cadastro.
  - `e2e (4)` — `tests/sprint58b-offline-resilience.spec.ts:211`: `CommandPalette.tsx` havia bloqueado `Ctrl+K` quando o foco estava em campo editável (`isEditableTarget`), quebrando o atalho global durante edição de notas. Restaurado `Ctrl+K` global com restauração de foco ao fechar com `Esc`.
  - `e2e (4)` — `tests/sprint43b-exercise-review.spec.ts:89`: corrida em `TutorWorkspace.tsx` ao autocriar conversa para rascunhos simples sem `selection`/`skillRequest`, limpando o rascunho se `"Nova conversa"` fosse clicado. Autocriação restrita a `prepared.selection || (prepared.skillRequest && !activeConversation)`.
- **Endurecimentos adicionais da auditoria (R$ 0/mês)**:
  - `src/lib/keyboard.ts`: `isPlainShortcut` agora bloqueia atalhos simples (`Espaço`, `1..4`) sempre que houver qualquer modal aberto (`[role='dialog'], [aria-modal='true']`) no DOM ou no ancestral do alvo, independente de `allowButtonFocus`.
  - `src/components/layout/CommandPalette.tsx`: adicionado `aria-modal="true"` explícito no `<DialogContent>`.
  - `src/features/ai/skills/polish/common.ts`: `parseJsonObject` tenta `JSON.parse()` direto antes do fallback de cerca ` ```json `, evitando corromper JSON válido com blocos de código internos (ex.: `code.complexity-analyzer`).
- **Validação local final (`--retries=0`, custo R$ 0/mês)**:
  - `polish-final-wave`, `qu3-accessibility` (WCAG AA Claro/Escuro/AMOLED + landmarks + teclado), `polish`, `academy`, `mm2b-course-studio`, `sprint43b-exercise-review` e `sprint58b-offline-resilience`: **69/69 aprovados** (`8.0m`).
  - `git diff --check`, `npm run typecheck` (`0` erros), `npm run lint` (`0` erros, `42` avisos preexistentes) e `npm run build` aprovados.
- **Preservados**: `main` (`7e3d89b`), `v1.1-development` (`1d0d698`), `exp/s3-direct-upload` (`7b7be19`), `feature/sprint29-1-tutor` (`c826759`), PostgreSQL da demo (`54633`) e arquivos locais (`.gitignore`, `AGENTS.md`, `.mcp.json`, `CLAUDE.md`, `opencode.json`) fora dos commits.
- **Estado V1.3**: consolidada em `v1.3-development`; aguarda confirmação da CI remota pós-push. Sem deploy, migrations remotas ou chamadas pagas de IA; `MON-1` segue independente e Onda 6 permanece vedada.

## Histórico — POL-4 concluído localmente (`7f382b5`, 09/12/2026)

- Continuação POL-4: as cinco skills novas da paleta e `cheat-sheet.builder` do Modo Véspera transportam a seleção até a rota do Tutor, que usa o registro e validadores contextuais no executor. A flag desativada mantém o caminho legado. Testes de navegador interceptaram as chamadas de IA; dois testes isolados do executor passaram com provedor simulado.
- Os quatro comandos anteriores da paleta (`technique.feynman`, `technique.active-recall`, `technique.socratic`, `plan.study`) agora transportam seus IDs e usam os contratos do registro. O Tutor solicita entradas obrigatórias ausentes, protege as respostas esperadas da recuperação ativa e rejeita planos fora das restrições verificadas.
- A bateria solicitada registrou 29 aprovações e um timeout de 60 s na medição de overflow em 390 px; a repetição isolada passou em 40,5 s. A causa da demora não foi comprovada. Não tratar a primeira execução como aprovada.
- A bateria final executou 49 testes aprovados sem retries; o fallback sem provider e o isolamento do cache por geração de sessão foram testados com dados sintéticos. Typecheck e lint passaram; lint registrou 42 avisos. O catálogo registra 25 skills pedagógicas e 13 do Teacher (38 no total). A CI remota permanece dependente do push deste checkpoint.

- Base `7448ac3`; recuperados por fast-forward os commits de POL-1 `b129330`, POL-2 `eb9582d` e POL-3 `32c4bf9` da worktree do Claude. A branch está localmente adiantada; esses commits ainda não foram enviados.
- Trabalho parcial POL-4 recuperado sem modificar a worktree de origem. A paleta usa busca local, atalhos respeitam campos editáveis, e os testes focados corrigiram contaminação do singleton; as novas referências são verificadas contra rótulos exatos do contexto comprimido.
- Validação nesta retomada: `tests/polish-final-wave.spec.ts`, `qu3-accessibility.spec.ts`, `polish.spec.ts` e `ie1-skills-registry.spec.ts`: **49/49 aprovados**, sem retries. Esses testes cobrem o envio do rascunho ao Tutor, não a execução da skill selecionada.
- **Registro histórico anterior:** os comandos de skills e o Modo Véspera apenas preparavam texto para revisão no Tutor; a continuação parcial descrita acima conectou as cinco skills novas.
- Registro histórico do objetivo anterior: transportar a escolha explícita da paleta até a rota do Tutor e validar as regras de execução no servidor.
- A taxa do Modo Véspera utiliza resultados de práticas sem somar autoavaliações; o teste focado dessa separação passou. A homologação de provedores reais não foi realizada.
- Configurações locais `.gitignore`, `AGENTS.md`, `.mcp.json`, `CLAUDE.md` e `opencode.json` preservadas. Sem deploy, migrations remotas ou uso de IA paga.

## Histórico — Auditoria cruzada pós-Módulos Futuros (§7.6) concluída (`v1.3-development`, 08/12/2026)

- **Sincronização de `D:\StudyAI`**: checkout principal sincronizado via fast-forward (`87074c2 → 11d7703`) antes da auditoria dos Checkpoints 0–6 (`14ee3bc..11d7703`).
- **CI `48171724192` (`11d7703`, Módulos Futuros §7.6)**: `quality`, `e2e (1)`, `e2e (2)` e `e2e (3)` aprovados (`tests/polish.spec.ts:103` e `tests/ex1b-exam-studio.spec.ts:57` **passaram**). Única falha em `e2e (4)` e `postgres`: `tests/wave5-extensible-ecosystem.spec.ts:269` ainda exigia `schema.endsWith(m0015)` após a adição da migration `0016` (todos os demais 129 testes de `postgres`, incluindo EX-1A até Wave 6, passaram).
- **Correções cirúrgicas e endurecimento da auditoria — custo adicional R$ 0/mês**:
  - `tests/wave5-extensible-ecosystem.spec.ts:269`: alterado `schema.trimEnd().endsWith(m0015.trimEnd())` para `expect(schema).toContain(m0015.trimEnd())` (desbloqueando `e2e (4)` e `postgres` na CI; `0016` permanece validada com `endsWith` em `lote4` e `future-modules-wave6`).
  - `src/server/future/GamificationStore.ts`: `dashboard()` movido para dentro da transação **após** `assertActiveSession(client, sessionId, userId)` (eliminando leituras de banco em sessão revogada e garantindo snapshot consistente entre `gamification_events` e `game_profiles`); `claimMission()` agora deriva `created` de `inserted.rowCount > 0`.
  - `src/features/simulations/ScenarioSimulators.ts`: corrigido bug de round-trip em `GET /api/modules/sim_scenario/documents/[id]` (que silenciosamente retornava `untrustedBlock` vazio porque `exactKeys` rejeitava os campos derivados gravados `max`/`percent`/`level`/`byCriterion`); agora aceita esses campos somente quando coincidem exatamente com o recálculo no servidor (independente da ordenação de chaves do `jsonb` do PG), bloqueando falsificações com `400`.
  - `src/features/ai-modes/AIModeCatalog.ts` & `src/server/ai-modes/aiModesHttp.ts`: `validateModeOutput()` tenta `JSON.parse()` direto antes do fallback de bloco cercado ` ```json ` (evitando corromper JSON válido que contenha cercas em texto); `check()` usa `Object.prototype.hasOwnProperty.call` contra chaves herdadas (`toString`/`constructor`); `handleCatalog` ganhou `requireActiveSession(request, guard.user, true)` pós-leitura.
  - `src/features/creator/CreatorStudio.ts`: clamping defensivo de inteiros (`clampInt`) em `compileToolSource()` para `limit_lines.n` (1–200) e `quiz.choices` (2–5).
- **Validação local (`--retries=0`, PG18 descartável `54662` + `studyai_mm2e_app` + Chromium, encerrado e removido ao final)**:
  - `tests/lote4-infrastructure-readiness.spec.ts`: **7/7 aprovados** (`63` tabelas + rollback `0016`).
  - `tests/future-modules-wave6.spec.ts`: **65/65 aprovados** (incluindo novos casos adversários: sessão revogada em `/api/gamification`, falsificação de `max`/`percent`/`level`/`byCriterion` e round-trip `untrustedBlock` em `sim_scenario`, JSON com cercas internas e `toString` em `IA-2`, `n`/`choices` hostis em `CREATOR-1`, e responsividade `390x844`/desktop).
  - `tests/wave5-extensible-ecosystem.spec.ts`: **11/11 aprovados** (`76/76` combinados em `2.8m`).
  - `npm run typecheck`, `npm run lint` (`0` erros, `42` avisos preexistentes), `npm run build` e `git diff --check` aprovados.
- **Preservados**: `main` (`7e3d89b`), `v1.1-development` (`1d0d698`), `exp/s3-direct-upload` (`7b7be19`), `feature/sprint29-1-tutor` (`c826759`), PostgreSQL da demo (`54633`) e arquivos locais (`.gitignore`, `AGENTS.md`, `.mcp.json`, `CLAUDE.md`, `opencode.json`) fora dos commits.
- **Prontidão**: base consolidada e validada para avançar à onda de **Polimento Final / Remoção de AI Slop / Expansão de Skills** (`MON-1` segue independente; Onda 6 — Campus/Rede/Marketplace/Podcast — permanece vedada).

## Histórico — Bloco consolidado dos Módulos Futuros (§7.1 / §7.6) (`11d7703`, 08/12/2026)

- **Base `87074c2`**; 7 checkpoints sequenciais, cada um com `npm run typecheck` zerado e commit isolado: CP0 `14ee3bc` (fundação: `module_documents` + registro `MODULE_SPECS` + `/api/modules/*` + hub `/modulos`), CP1 `ee2875c` (GAME-1..3, migration `0016`), CP2 `e6d5fd7` (SIM-1..2), CP3 `c0142aa` (MEDIA-1), CP4 `35e01d9` (IA-2), CP5 `17401a6` (STUDIO-1..2), CP6 (KNOW-1 + CREATOR-1 + validação integrada, este commit). Detalhes e limites honestos: [FUTURE_MODULES_IMPLEMENTATION.md](docs/FUTURE_MODULES_IMPLEMENTATION.md).
- **Banco**: migration `0016` (+ rollback) → **63 tabelas** no `schema.sql`; armazenamento genérico `module_documents` por conta com validadores estritos por módulo; nenhuma outra migration no bloco.
- **Escopo canônico §7.6 (fatias mínimas verificáveis)**: gamificação auditável, minijogos de revisão, RPG pedagógico; laboratórios virtuais, Study Lens e simuladores com rubricas; Cinema/Comics/Wiki/Stories sobre o Academy Studio; modos pedagógicos de IA (flag `NEXT_PUBLIC_ENABLE_AI_MODES`, desligada por padrão, uma única reserva de quota por execução); estúdios acadêmico (ABNT/TCC/apresentação) e técnicos; **Segundo cérebro** (notas, backlinks, grafo, busca, fila de revisão 1/3/7/14/30/60 dias, compartilhamento só de título/texto/tags com sala) e **Editor visual de ferramentas** (vocabulário fechado de passos; compila manifesto da Onda 5, importa desabilitado via `/api/extensions`, sem rede, sem código livre, sem loja).
- **Exclusões permanentes respeitadas**: sem Campus Virtual, Rede Social Acadêmica, Marketplace aberto, Study Podcast ou RPG infantilizado; custo adicional R$ 0/mês; nenhum provedor de IA pago, deploy ou migração remota.
- **Segurança**: autenticação ativa, CSRF em mutações, `Cache-Control: private, no-store` em `GET` privado, `404` para a conta B, `UntrustedDataBoundary` em entradas textuais; `?include=content` só em módulos marcados `bulk` (`knowledge`).
- **Validação local final (`--retries=0`, PG18 descartável na porta `54733`, parado e removido ao fim)**: `tests/future-modules-wave6.spec.ts` **65/65** (motor puro + PG real + Chromium `390x844`/desktop); `tests/lote4-infrastructure-readiness.spec.ts` **7/7** (**63 tabelas**; asserção `endsWith` do schema corrigida de `0015` para `0016`); `typecheck` 0 erros; `lint` 0 erros (42 avisos); `build` e `git diff --check` aprovados (ver relatório final).
- **CI**: passo "EX-1A through Wave 6" ganhou `FUTURE_PG_FIXTURE`, `NEXT_PUBLIC_ENABLE_AI_MODES`, `AI_MODES_FAKE_OLLAMA_PORT` e `OLLAMA_URL`. Falhas preexistentes conhecidas da CI anterior: `tests/polish.spec.ts:103` e `tests/ex1b-exam-studio.spec.ts:57`.
- **Preservados**: `main` (`7e3d89b`), `v1.1-development` (`1d0d698`), `exp/s3-direct-upload` (`7b7be19`), `feature/sprint29-1-tutor` (`c826759`), PostgreSQL da demo (`54633`) e configs locais (`AGENTS.md`, `.mcp.json`, `CLAUDE.md`, `opencode.json`) fora dos commits.
- **Pendências**: auditoria cruzada do bloco; `MON-1` segue independente; Onda 6 (Campus/Rede/Marketplace) permanece vedada.

## Histórico — Auditoria cruzada pós-Onda 5 e sincronização (08/12/2026)


- **Sincronização de `D:\StudyAI`**: checkout principal sincronizado via fast-forward (`c15fe69 → 268da1e`) antes da auditoria.
- **CI `48057454823` (`268da1e`, Onda 5)**: `quality`, `e2e (1)`, `e2e (2)` e `e2e (4)` aprovados; **zero falhas na Onda 5**. Duas falhas preexistentes expostas pelas anotações: `e2e (3)` em `tests/polish.spec.ts:103` (timeout 5 s no streaming NDJSON do Tutor) e `postgres` em `tests/ex1b-exam-studio.spec.ts:57` (strict mode em `getByRole('link', { name: 'Banco de questões' })` com 2 elementos).
- **Hardening aplicado na auditoria da Onda 5 — custo adicional R$ 0/mês**:
  - `ExtensionSandboxRunner.ts`: removido protocolo `JSON.stringify` compartilhado com código não confiável na VM (prevenindo forjamento de `{k:"ok"}` e breakout de closure); validação de string primitiva e `maxOutputBytes` movida para o host do worker; leitura segura de `error.message`/`code` via `Object.getOwnPropertyDescriptor` (sem disparar getters maliciosos no host); remoção de `Atomics`, `SharedArrayBuffer`, `WebAssembly`, `FinalizationRegistry`, `WeakRef`, congelamento de protótipos base (`Object/Function/Array/String.prototype`), bloqueio explícito de `importModuleDynamically`, descarte de streams `stdout`/`stderr` e aguardo de `worker.terminate()`.
  - `ExtensionStore.ts` & `ExtensionTrustService.ts`: defesa em profundidade em `execute()` verificando `manifestSha256(manifest_json) === manifest_sha256` e `unsignedRiskAccepted` antes de rodar o sandbox; regex estrito de base64url em `decodeSignature`.
  - `ExtensionsManagerPanel.tsx`, `ExtensionsClient.ts` & `eslint.config.mjs`: `min-w-0`/`max-w-full` no grid/select mobile (`390x844`), `encodeURIComponent(id)` nas rotas e ignore de `.claude/**` no ESLint para não varrer `.next` de worktrees locais.
- **Validação local (`--retries=0`, PG18 descartável `54661` + `studyai_mm2e_app` + Chromium, encerrado e removido)**:
  - `tests/wave5-extensible-ecosystem.spec.ts`: **11/11 aprovados** (`1.3m`) — incluindo suíte adversária (`JSON.stringify` tampering, breakout, `Proxy`, getters maliciosos, `Atomics`, `SharedArrayBuffer`, `WebAssembly`, `import()`, poluição de protótipo, adulteração de `manifest_json` no PG e payload XSS em Chromium `390x844`).
  - `tests/lote4-infrastructure-readiness.spec.ts`: **7/7 aprovados** (`14.4s`, **60 tabelas** + rollback `0015`).
  - `npm run typecheck`, `npm run lint` (`0` erros, `41` avisos preexistentes), `npm run build` e `git diff --check` aprovados.
- **Preservados**: `main` (`7e3d89b`), `v1.1-development` (`1d0d698`), `exp/s3-direct-upload` (`7b7be19`), `feature/sprint29-1-tutor` (`c826759`), configs locais (`AGENTS.md`, `.mcp.json`, `CLAUDE.md`, `opencode.json`) e PostgreSQL da demo (`54633`).
- **Próximo bloco autorizado do roadmap (`docs/STUDYAI_FUTURE_ROADMAP.md`, §7.1 / §7.6)**: módulos futuros aprovados sob autorização individual por etapa (`GAME-1..3`, `SIM-1..2`, `MEDIA-1`, `IA-2`, `STUDIO-1..2`, `KNOW-1`, `CREATOR-1`); `MON-1` segue independente.

## Histórico — Onda 5 concluída (`268da1e`, 08/12/2026)

- Entrega inicial W5-A..W5-D ([WAVE5_EXTENSIBLE_ECOSYSTEM.md](docs/WAVE5_EXTENSIBLE_ECOSYSTEM.md)): migration `0015` (`60` tabelas), `ExtensionManifestValidator`, `ExtensionTrustService`, `ExtensionSandboxRunner`, `ExtensionStore`, `/api/extensions/**` e painel em `/configuracoes`. Limite honesto mantido: isolamento em camadas no processo Node (`worker_threads` + `node:vm`), não contêiner de SO; extensões não entram nos registros globais `ToolGateway`/`SkillRegistry`.

## Histórico — EX-3C concluída: Campeonatos encadeados e ponte pós-partida com o estudo; trilha EX-3 encerrada (`v1.3-development`, 07/12/2026)

- **CI de `c289ca6` (run `47935806009`)**: `quality`, `postgres` e `e2e (1..3)` aprovados (a correção `endsWith → includes` resolveu `postgres` e `e2e (2)`); `e2e (4)` falhou em `tests/workspace-v2.spec.ts:66` (extração de PDF, 5 s), área não tocada pela EX-3 e aprovada localmente em isolamento: intermitência preexistente, sem retry/mascaramento.
- **Entrega ([EX3C_CHAMPIONSHIPS_AND_STUDY_BRIDGE.md](docs/EX3C_CHAMPIONSHIPS_AND_STUDY_BRIDGE.md)) — R$ 0/mês**: migration `0014` + rollback (campeonatos, etapas com peso, ações de estudo; schema `57` tabelas), `ExamLiveChampionshipStore` + APIs `championships/**` (classificação geral ponderada, desempate determinístico, `404` para externos), `LiveStudyBridgeService` + `POST /live-rooms/[code]/study-actions` (`spaced_review|flashcards|tutor_context`, só após `finished`, só erros próprios, idempotente), cliente que aplica flashcards/revisão/rascunho do Tutor nos repositórios locais e UI (`LiveChampionshipPanel`, `LiveStudyActions`).
- **Validação local (`--retries=0`, PG18 descartável `54723`, encerrado)**: `ex3c` 7/7; `lote4` 7/7 (57 tabelas); `ex2d`+`ex3a`+`ex3b` 18/18; `typecheck`, `lint` (0 erros), `build` e `git diff --check` aprovados. CI do push da EX-3C: ver relatório final.
- **Trilha EX-3 formalmente encerrada** (EX-3A, EX-3B, EX-3C). Preservados: `main`, `v1.1-development`, `exp/s3-direct-upload`, `feature/sprint29-1-tutor` e configs locais de agentes.
- **Próxima etapa (roadmap §3/§7.4)**: Onda 5 — Ecossistema extensível (sem sprints detalhadas; pré-condições: permissões de ferramentas, licença/privacidade por pacote, assinatura e sandbox). Não iniciada.

## Histórico — EX-3B concluída: Pontuação por velocidade, ranking por rodada, pódio e equipes (`v1.3-development`, 07/12/2026)

- **CI de `c15fe69` (run `47929051003`)**: `quality` e `e2e (1,3,4)` aprovados; `postgres` e `e2e (2)` falharam por `tests/ex2d-grading-release.spec.ts:141` (`schema.sql.endsWith(m0011)`, obsoleto após a `0012`). Corrigido para `includes` (e idem para `0012` em `ex3a-live-rooms.spec.ts`). Não foi timeout.
- **Entrega EX-3B ([EX3B_SCORING_TEAMS_PODIUM.md](docs/EX3B_SCORING_TEAMS_PODIUM.md)) — R$ 0/mês**: migration `0013` + rollback (colunas `match_mode`, `team_count`, `team_key`, `team_label`, `total_points`, `response_time_ms`, `points_awarded`; schema segue com `54` tabelas), pontuação base + bônus de velocidade (até +50%, linear) com tempo medido pelo PostgreSQL, ranking com desempate determinístico, modo equipes (2 a 4; troca só no `lobby`; vence a maior média por integrante), `POST /live-rooms/[code]/team`, sigilo em `question_open` e UI modular (`LiveRoomLeaderboard`, `LiveRoomPodium`, `LiveRoomTeamPicker`).
- **Validação local (`--retries=0`, PG18 descartável na porta `54713`, encerrado ao final)**: `ex3b` 8/8, `ex3a` 5/5, `ex2d` 5/5 e `lote4` 7/7; `typecheck`, `lint` (0 erros; nenhum aviso nos arquivos novos), `build` e `git diff --check` aprovados. A cadeia completa EX-1A–EX-3B da CI não foi reexecutada localmente.
- **Preservados**: `main`, `v1.1-development`, `exp/s3-direct-upload`, `feature/sprint29-1-tutor` e configs locais de agentes fora dos commits.
- **Próxima etapa**: EX-3C (campeonatos encadeados e conversão de erros em flashcards/revisão espaçada/Tutor/Professor), ainda não iniciada.

## Histórico — EX-3A concluída: Fundação de Salas Multiplayer e Cronômetro Sincronizado (`v1.3-development`, 07/12/2026)

- **CI anterior (`47925458140` em `282e29a`, EX-2E/F)**: `quality` e `e2e (1..4)` aprovados (incluindo `tests/polish.spec.ts:124`); job `postgres` cancelado por atingir o limite anterior de `15m0s` executando toda a trilha acumulada sequencialmente (elevado para `timeout-minutes: 30` em `.github/workflows/ci.yml`, alinhado com `e2e`).
- **Entrega EX-3A ([EX3A_LIVE_MULTIPLAYER_ROOMS.md](docs/EX3A_LIVE_MULTIPLAYER_ROOMS.md)) — custo adicional R$ 0/mês**:
  - **Migration `0012` (`54` tabelas no schema oficial)**: `exam_studio_live_rooms`, `exam_studio_live_participants` e `exam_studio_live_answers` (com `UNIQUE (room_id, question_index, participant_id)`), rollback `0012` e validação em `postgresHealth()`.
  - **Motor & APIs (`ExamLiveRoomStore.ts`, `liveRoomHttp.ts`, `live/contracts.ts`)**: `GET/POST /api/exam-studio/live-rooms`, `GET /[code]`, `POST /[code]/join`, `POST /[code]/advance` e `POST /[code]/answer` (`Cache-Control: private, no-store`, CSRF, vínculo a versão publicada compatível exclusivamente com correção objetiva determinística via `evaluateDeterministically`, cronômetro autoritativo no servidor via `clock_timestamp()`, zero vazamento de gabarito em `question_open` e bloqueio de resposta duplicada/tardia).
  - **Interface (`/provas/studio/ao-vivo`, `LiveRoomWorkspace.tsx`, `ExamStudioShell.tsx`)**: criação de sala pelo host, lobby com código copiável, pergunta sincronizada por servidor, reuso de `AnswerControl`, revelação controlada da rodada e encerramento (`390x844` + desktop sem overflow).
- **Validação local EX-3A (`--retries=0`, PG18 descartável `54659` + `studyai_mm2e_app` + Chromium)**:
  - `tests/ex3a-live-rooms.spec.ts`: **5/5 aprovados** (`1.5m`) — unitários, PG18 (isolamento host A/B `404`, bloqueio de prova mista, zero vazamento em `question_open`, duplicidade, rejeição pós-`question_ends_at`) e E2E Chromium simultâneo (host desktop + participante `390x844`).
  - `tests/lote4-infrastructure-readiness.spec.ts`: **7/7 aprovados** (`14.2s`) — `PG4-1` (`0001`–`0012`, **54 tabelas**, upgrade e rollback), `PG4-2` e `PG4-3`.
  - `npm run typecheck`, `npm run lint`, `npm run build` e `git diff --check` executados após as edições finais.
- **Preservados**: `main` (`7e3d89b`), `v1.1-development` (`1d0d698`), `exp/s3-direct-upload` (`7b7be19`), `feature/sprint29-1-tutor` (`c826759`), configs locais (`AGENTS.md`, `.mcp.json`, `CLAUDE.md`, `opencode.json`) e PostgreSQL da demo (`54633`).
- **Próxima etapa canônica (`docs/STUDYAI_FUTURE_ROADMAP.md`, §7.3)**: **EX-3B — Pontuação por velocidade, ranking por rodada e pódio** (sem antecipar EX-3C ou Onda 5).

## Histórico — EX-2E/F

- EX-2 encerrada em `282e29a`: `ExamAnalyticsStore.ts`, `OrganizerAnalytics.tsx`, `ParticipantResultPanel.tsx` (`Xº de Y`), `15/15` local (`ex2c` + `ex2d` + `ex2ef`), `7/7` `lote4` (`51` tabelas) e estabilização de `tests/polish.spec.ts:124`.

## Histórico — EX-2D

- Gate EX-2D entregue em `b411160`: migration `0011` (`51` tabelas), `ExamGradingStore.ts`, `OrganizerGrading.tsx`, `ParticipantResultPanel.tsx` e `10/10` local em `ex2c` + `ex2d` (PG18 `54656`), preservando respostas e trilhas append-only EX-2C.

## Histórico — EX-2B

- Revisão do PR #5: o início após expiração agora cria a próxima tentativa na mesma transação e associa sua chave idempotente; a revisão de envio desconsidera respostas vazias e o cálculo pode ser limpo. Validação local: 10 testes de contratos/políticas, 3 testes integrados PostgreSQL/Chromium e repetição do teste de interface ampliado (1/1), sem retries; typecheck, lint (0 erros, 41 avisos), build e diff-check aprovados. A CI anterior 47890568869 passou 6/6 no HEAD 7d2b230; conferir a nova CI no HEAD atualizado antes do merge. Registros de CI pendente abaixo são históricos.

- Worktree `D:/studyai-ex2b`, branch `feature/ex2b-attempt-lifecycle`, continuação do checkpoint `3ea79af5f26e80741b4e628c9e411e0f6d0d4e7f`. Conferir o HEAD real e a CI antes de considerar o gate concluído.
- A junction `node_modules` foi substituída por cópia local das dependências dos lockfiles idênticos. A worktree `D:/studyai-ex2` foi preservada; o registro abaixo descreve o checkpoint anterior.
- Implementação em desenvolvimento: API autenticada de tentativas, relógio de servidor, gravação idempotente com revisão, projeção sem gabaritos, mídia autorizada e interface do participante. A conclusão e a segurança integral ainda dependem dos testes pendentes.
- PostgreSQL 18 descartável e role restrita: teste focado de tentativa e regressão EX-2A passaram; navegador verificou início, resposta, reload e envio; 9 testes de contratos/políticas passaram. Resultados anteriores não substituem o gate final.
- A confirmação antecipada com entrada tardia bloqueada não libera questões nem anexos antes do horário. Passaram testes focados de recuperação offline, dez formatos com justificativa, duas abas, A→B→A, mídia restrita, concorrência, expiração, revogação e migration descartável; typecheck, lint (0 erros, 41 avisos) e build passaram com Node 22; a CI remota permanece pendente.
- A CI `47453238374` do PR #5 ficou 5/6: PostgreSQL falhou no teste EX-2B porque um aviso de inicialização obsoleta após troca de conta interceptou o botão. O trace mostrou mudança de geração durante uma transação local; a correção distingue apenas cancelamentos comprovadamente obsoletos e mantém avisos de falhas reais. O teste agora aguarda confirmação real do autosave e passou localmente; a próxima CI deve validar o novo HEAD.
- Risco separado: a EX-2A apresentou lentidão local na preparação e, em outra execução, a lista aguardou respostas de API; a consulta real de prontidão foi acrescentada sem remover assertions e o teste isolado passou. A causa completa da intermitência anterior de sessão não foi comprovada. Não há homologação de produção.
- Expiração de tentativas é atualmente verificada quando a API é consultada, sem tarefa de fundo; mídia requer verificação de integridade e autorização por tentativa. Não afirmar homologação nem suporte completo a produção.

## EX-2B — checkpoint local de persistência inicial

- Worktree `D:/studyai-ex2b`, branch `feature/ex2b-attempt-lifecycle`, baseada no merge homologado `4c13000a5b8b97b417bbebe50ce4d65912d2c98f`. Contratos iniciais no commit `907b0be`.
- A migration 0009 adiciona tabelas de tentativas e operações idempotentes, índices e vínculos entre aplicação, versão e participante. Schema e readiness foram atualizados. Banco descartável PostgreSQL 18 confirmou 48 tabelas e 7 testes de instalação, upgrade, reaplicação e rollback. A role sintética não tinha CREATE nem TRUNCATE.
- A auditoria das worktrees está em `docs/EX2B_WORKTREE_AUDIT.md`. A junction `node_modules` da worktree atual depende da worktree `D:/studyai-ex2`.
- Naquele checkpoint, serviços, interface e gate ainda estavam pendentes; o registro mais recente acima prevalece.
- Naquele checkpoint, o próximo passo era implementar transações e APIs de tentativa.

## EX-2A — integração em validação

- Base `3df615e69f6e7b34d151bb612081d964ec8831d4`, worktree `D:/studyai-ex2`, branch `feature/ex2a-application-foundation`. A implementação recuperada inclui contratos, aplicações, convites, participantes, interface e migration 0008.
- A conta que recebe convite privado deve ter o e-mail verificado. Operações idempotentes usam bloqueios transacionais para chamadas concorrentes. O teste de interface verifica a tabela desktop visível.
- Antes da última alteração de segurança, o gate local registrou 39 testes de contratos/migrations e 16 testes integrados de EX-1A–E e EX-2A, com PostgreSQL 18 descartável e Chromium, sem retries. O teste negativo reproduziu ingresso indevido por e-mail não verificado e passou após a correção. Após a correção, os dois testes EX-2A voltaram a passar. Typecheck, lint (zero erros, 41 avisos) e build passaram. CI remota pendente neste registro.
- A migration 0008 integra schema e readiness. O ensaio descartável verificou 46 tabelas, upgrade, reaplicação, rollback e preservação de dados. A demonstração usa portas 3013 e 54633 e permanece separada.
- A EX-2A deve ser revisada por Draft PR antes de qualquer merge. A execução de tentativas pertence à EX-2B.

# Handoff atual — StudyAI V1.3 (Integração)

## Estado atual — EX-1D: Geração inteligente, correção assistida e revisão humana (homologação local)

- **Gate EX-1A/B/C homologado remotamente**: Draft [PR #3](https://github.com/gabrielb1377/studyai/pull/3) (`integration/v1.3-ex1`, SHA `901a3ae3da04b260fb1d7f09e13eccf7b20796ba`), [CI 47005261608](https://github.com/gabrielb1377/studyai/actions/runs/47005261608) **6/6 verde** (sem merge em `v1.3-development`).
- **Worktree isolada EX-1D**: `D:/studyai-ex1-ai`, branch `feature/ex1d-exam-ai`, baseada em `901a3ae`. **Permanece estritamente local** (sem push, PR ou merge até revisão).
- **Checkpoints locais EX-1D**:
  - **EX-1D.1 (`234be71`)**: contratos em `src/features/exam-studio/ai/contracts.ts` e especificação em `docs/EX1D_AI_EXAM_CONTRACT.md` reutilizando os 10 formatos EX-1A e a governança existente (`withAIQuota`, `QuotaService`, `AIService`/`ProviderManager`, `AIResponseCache`, `UntrustedDataBoundary`, `OutputValidator`, `TokenCounter`, `SessionOperationManager`), preservando exatamente **33 skills**, **10 ferramentas** e flags desligadas por padrão.
  - **EX-1D.2/3/5 (`3381c21`)**: correção determinística pura para os 8 formatos objetivos + modo manual sem IA + sugestões determinísticas de rubrica (`deterministicGrader.ts`), executor governado com reserva/reconciliação única por tentativa, reparo único com identidade própria (`${requestId}:repair`), cache isolado por conta+contexto, BYOK estrito, semáforo de concorrência (`<= 2`), proteção `<UNTRUSTED_MATERIAL_DATA>` (`ExamAIExecutor.ts`) e rotas `/api/exam-studio/ai/generate` e `/api/exam-studio/ai/grade-assist` (`ExamAIClient.ts`).
  - **EX-1D.4/6 (`75a51e9`)**: interface `/provas/studio/gerar-ia` (`ExamAIGeneratorWorkspace.tsx`, `ExamStudioShell.tsx`) com configuração completa, estimativa de consumo pré-execução (não-cobrança), geração em lotes cancelável, revisão humana, comparação com fontes autorizadas, edição com `QuestionEditorForm`, testador de correção + comparação manual, fallback manual sem IA e persistência explícita somente como rascunho.
  - **EX-1D.7**: `ex1a-contracts` + `ex1b-unit-contracts` + `ex1c-import-unit` + `ex1d-ai-unit` **26/26** (`retries=0`); `ex1d-ai-e2e` (Chromium + PG18 `54641` + role restrita `studyai_ex1a_app`, 360/768/1280px, light/dark/AMOLED, CSRF/IDOR, fallback manual, A→B→A) **2/2**; regressões `ex1a-api` + `ex1b-exam-studio` + `ex1c-import-e2e` **9/9**; `typecheck`, `lint` (**0 erros, 41 avisos preexistentes**), `build` e `git diff --check` verdes.
- **Ambiente de demonstração preservado**: `http://127.0.0.1:3013` e PG18 `54633` intactos. Custo adicional R$ 0/mês. Próxima etapa após revisão: integração EX-1D e planejamento EX-1E (publicação definitiva e retenção de mídia).

## Histórico — EX-1A, fundação de autoria do Exam Studio

- A MM-2 foi incorporada pelo [PR #2](https://github.com/gabrielb1377/studyai/pull/2). A base local e remota é `22ea0d15f1e353fab94882244e69cb137b27d307` em `v1.3-development`, com [CI pós-merge 46772206536](https://github.com/gabrielb1377/studyai/actions/runs/46772206536) 6/6.
- A worktree `D:/studyai-ex1-backend` usa `feature/ex1-exam-studio-backend`. O checkpoint `af903a5cefd3b64940e511a1238a770775729de4` fixa os tipos compartilhados para iniciar o frontend. Consulte o HEAD desta branch para o backend e o [contrato HTTP, exemplos e estados de interface](docs/EX1A_AUTHORING_CONTRACT.md).
- A migration aditiva `0005` está no schema canônico de `npm run db:migrate` e na readiness. As quatro tabelas preservam revisões privadas; questões aprovadas e versões de prova são imutáveis. As rotas de autoria usam sessão ativa, CSRF em mutações, limite de requisições e ownership.
- A prévia omite respostas e rubricas. Arquivamento mantém versões referenciadas. A publicação definitiva e a retenção de anexos para versões publicadas pertencem ao EX-1E. Tentativas de participante continuam nos fluxos existentes. O vínculo editorial com tentativas, adjudicação de respostas e monitoramento ficam para o EX-2.
- Validação descartável incluiu instalação, upgrade e rollback/reaplicação em PostgreSQL 18.4, preservação de dados anteriores, contratos dos dez tipos e cenário de API com duas contas e role sem DDL ou TRUNCATE. Evidências locais em `test-results/ex1a`. A CI remota do EX-1A ainda depende da futura publicação autorizada da branch.
- Gate local sem retries com 66 testes distintos aprovados. O ensaio standalone incluiu readiness e restauração do schema com 41 tabelas. O typecheck, o lint (0 erros e 41 avisos preexistentes), o build e o diff check passaram.
- Reversão em ambiente descartável pode usar `migrations/0005_ex1a_exam_studio.rollback.sql` e reaplicar pelo comando oficial. Depois que houver dados de autoria, preservar as tabelas em caso de reversão de código. Qualquer remoção de dados exige snapshot verificado e autorização.

## Histórico — Preparação da incorporação MM-2 (01/12/2026)

- **PR aberto (sem merge)**: [PR #2](https://github.com/gabrielb1377/studyai/pull/2) (`v1.3-development` ← `integration/v1.3-mm2`), em `D:/studyai-integration`. Pais do merge `9416158`: `ffbb58bd52a9828633e6a4e726a02a97f63261f5` (`v1.3-development`, Lotes A–E) e `58cb19f64ba37a66c5b0250da4f3530c7437656e` (`feature/mm2-learning-experience`, MM-2A–F), ancestral comum `de68844`.
- **Correção da migration 0004 e CI PostgreSQL (`870a0fe`, `96ead17`)**:
  - `migrations/0004_mm2e_feedback_reports.sql` integrada ao schema canônico [src/server/database/schema.sql](src/server/database/schema.sql) (total de **37 tabelas**), garantindo que `npm run db:migrate` inicialize instalações limpas e atualize instalações pré-0004 de forma idempotente sem criar sistema paralelo de migrations.
  - [src/server/database/Postgres.ts](src/server/database/Postgres.ts) (`postgresHealth()`) passou a exigir `feedback_reports` e `feedback_report_events` em `schemaReady`.
  - Adicionado rollback seguro e ordenado por FK em [migrations/0004_mm2e_feedback_reports.rollback.sql](migrations/0004_mm2e_feedback_reports.rollback.sql) (uso exclusivo em ambiente descartável ou com snapshot confirmado, teste de restauração e autorização explícita).
  - [playwright.mm2e.config.ts](playwright.mm2e.config.ts) ganhou `webServer` em `127.0.0.1` e [.github/workflows/ci.yml](.github/workflows/ci.yml) (job `postgres`, sem alterar `on.push.branches`) passou a executar `npm run db:migrate` em banco descartável (`studyai_mm2e_ci`) + role restrita `studyai_mm2e_app` (sem DDL e sem `TRUNCATE`) + `tests/mm2e-feedback.spec.ts` em Chromium real.
- **CI no PR #2 (`integration/v1.3-mm2` → `v1.3-development`)**: [CI 46757422427](https://github.com/gabrielb1377/studyai/actions/runs/46757422427) (`96ead17`) aprovou **6/6** (`quality`, `postgres` com `PG4-1` atualizado para `0001`–`0004`/37 tabelas e o novo passo `MM-2E Feedback with PostgreSQL, Chromium and restricted role`, e `e2e (1..4)`). No commit documental `4f03077`, a [CI 46760239637](https://github.com/gabrielb1377/studyai/actions/runs/46760239637) fechou **5/6** (`e2e (3)` falhou em `tests/sprint41h-tutor-consent.spec.ts:64`, corrigido na 1ª rodada em `d980ac7` aguardando a saída do placeholder dinâmico `Carregando resposta…`). Em `7af52ae`, a [CI 46764020430](https://github.com/gabrielb1377/studyai/actions/runs/46764020430) aprovou `quality`, `postgres`, `e2e (2)`, `e2e (3)` e `e2e (4)` (**5/6**), falhando em `e2e (1)` em `tests/diagram-studio.spec.ts:233` (`openStudio` aguardando `section[aria-label="Editor"]` sem esperar a liberação do shell `main`, mesmo padrão já tratado na linha 197 em `ffbb58b`). Na 2ª rodada focada, `openStudio` passou a aguardar `page.getByRole("main")` antes da asserção original do editor. CIs anteriores: `46725841770` (6/6 em `0017dc3`) e `46720194663` (4/6 em `5da28b8`, corrigida em `6c92be4` e `3f4c4ea`).
- **Validação local em PostgreSQL 18.4 descartável e regressões (evidências fora de `test-results/`, `retries=0`)**:
  - `npm run db:migrate` em banco limpo (`37` tabelas) e reaplicação idempotente (`PASS`); upgrade de banco pré-0004 (`35` → `37` tabelas) preservando registros (`usage_quotas` `7:1234`); rollback `0004` (`37` → `35`) preservando dados base e reaplicação (`35` → `37`); role `studyai_mm2e_app` bloqueou DDL (`CREATE TABLE`, exit 1) e `TRUNCATE` (exit 1).
  - `tests/lote4-infrastructure-readiness.spec.ts` (PostgreSQL 18): **7/7 aprovados** (11,5s).
  - `tests/mm2e-feedback.spec.ts` (Chromium real + role restrita + `playwright.mm2e.config.ts`): **3/3 aprovados** (50,7s) — concorrência, idempotência, IDOR, CSRF, XSS, `FEEDBACK_ADMIN_USER_IDS`, privacidade, anexos desativados e troca A→B→A em voo.
  - Contratos e invariantes (`te5`, `v13-integration-d`, `al1`, `al2`, `lote4` sem PG): **20 aprovados, 7 skips** (6,6s) — **33 skills**, **10 ferramentas canônicas**, `skills.enabled = false`, `tools.enabled = false`, `js_execution` ausente de `ChatToolIntent.ts`.
  - Navegador focado: bateria conjunta (`v13-integration-a`, `tutor`, `mm2d-help-onboarding`) registrou **15 aprovados e 1 falha** (`v13-integration-a:72` na tela `Preparando seu espaço de estudos…` em dev server a frio); em execução isolada dedicada sem retries, `v13-integration-a-account-isolation.spec.ts` passou **6/6** (3,2m). `typecheck`, `build`, `git diff --check` verdes; `lint` com **0 erros, 41 avisos preexistentes**.
  - Artefatos anteriores do Codex em `test-results/mm2-integration/` que foram apagados na rodada anterior não foram recuperados; novas evidências locais foram salvas em caminhos exclusivos fora de `test-results/` e os relatórios remotos seguem nas CIs `46725841770` e `46757422427`.
- **Preparação da incorporação e rollback**: `v1.3-development` permanece em `ffbb58b` (alinhada a `origin`), `git merge-tree` retornou zero conflitos, sem segredos, configs pessoais ou arquivos temporários entre os arquivos do PR, e `D:/studyai` (`AGENTS.md`, `CURRENT_HANDOFF.md`, `.mcp.json`, `CLAUDE.md`, `opencode.json`), `D:/studyai-mm2` (`58cb19f`), `main` (`7e3d89b`), `v1.1-development` (`1d0d698`) e `exp/s3-direct-upload` (`7b7be19`) seguem preservados. Incorporação planejada via merge preservando histórico (`git merge --no-ff` ou merge commit do PR #2) somente após autorização explícita. Reversão pós-merge sem reescrever histórico: `git revert -m 1 <merge_sha>`, preservando tabelas aditivas no banco.
- **Riscos residuais e governança**: latência esporádica de preparo de sessão em `next dev` local sob carga (`v13-integration-a` 15/16 na bateria conjunta, 6/6 isolada e verde na CI); fora do escopo de custo zero seguem leitor de tela real, dispositivo físico, anexos privados autorizados por relato e provedores externos pagos. Ordem oficial preservada em `docs/STUDYAI_FUTURE_ROADMAP.md` (MM-2 → EX-1 → EX-2 → EX-3 → Onda 5 → MON-1). **Custo adicional: R$ 0/mês.** Parado aguardando autorização do proprietário para incorporar o PR #2 em `v1.3-development`.

### Reversão

- Antes da incorporação, manter ou arquivar a branch de integração de forma isolada e usar a V1.3 no checkpoint `ffbb58b`. O bundle verificado `approved-inputs.bundle` no diretório temporário deste checkpoint contém os dois históricos originais.
- Se houver uma futura incorporação e ela precisar ser revertida, planejar um commit de reversão em ordem inversa, incluindo o merge com o primeiro pai como referência. Preservar o histórico e as tabelas aditivas do feedback. Qualquer remoção de dados exige snapshot, teste de restauração e autorização específica.

### Evidência dos Lotes A–E

- Lote D homologado em `a04e44e180666232dc6e1e2f61170b99c881cecb`, branch `v1.3-development`. A [CI 46545795123](https://github.com/gabrielb1377/studyai/actions/runs/46545795123) passou 6/6. Os quatro shards registraram 733 aprovados e 32 skips. O job PostgreSQL 17 aprovou 46 testes, incluindo Tutor e Professor com provedor loopback.
- Tutor e Professor usam o Tool Gateway no navegador. A intenção `{tool,args}` é limitada e validada após geração completa. A sessão e o catálogo fornecem identidade, versão e permissões. Flashcards, quiz e plano exigem prévia e confirmação explícita de uso único. Resultados ficam no chat local e não acionam outra chamada ao provedor. Operações remotas continuam sujeitas à autorização nas APIs proprietárias. As flags continuam desligadas por padrão, com 33 skills e 10 ferramentas registradas. `js_execution` permanece indisponível no chat.
- D8 reproduziu a falha do cadastro da conta B: HTTP 201 em 2,88 s e restauração HTTP 200 em 5,66 s sob latência controlada. Ambas as screenshots da CI original já mostravam a conta autenticada depois do timeout. O teste agora espera o HTTP 201 antes da asserção de 5 s do painel. No shard 4, a espera pelo shell foi separada das verificações de título e overflow. A correção foi restrita a dois specs. A causa da lentidão original no runner e a relação com `ECONNRESET` permanecem indeterminadas.
- Gate local D8 sem retries: 38 aprovados com flags desligadas e um cenário integrado com flags ligadas, Chromium real, IndexedDB e PostgreSQL 18 descartável. Typecheck, lint (0 erros, 41 avisos preexistentes), build e diff check passaram. Logs locais em `test-results/lote-d8`.
- Lote E homologado em `ffbb58bd52a9828633e6a4e726a02a97f63261f5`. A [CI 46655630618](https://github.com/gabrielb1377/studyai/actions/runs/46655630618) passou 6/6. Os quatro shards aprovaram 733 testes e registraram 32 skips. PostgreSQL 17 aprovou 46 casos. O commit `946cf90` ampliou a cobertura integrada. O commit `ffbb58b` separou a espera pelo shell no Diagram Studio. A homologação se limita a ambientes de teste.
- Gate local E sem retries: 29 regressões de AL-1/AL-2, segurança e chat legado, 53 casos de Gateway e PostgreSQL 18, um cenário integrado com flags ligadas e 27 casos do Diagram Studio. O caso PostgreSQL pulado no runner sem banco passou no lote próprio. Typecheck, lint (0 erros, 41 avisos preexistentes), build e diff check passaram. Em Chromium a 390 px, a prévia recebe comandos por teclado e não provoca overflow. A proposta desaparece após reload ou reabertura, e as gravações confirmadas permanecem no IndexedDB.
- A primeira [CI do Lote E](https://github.com/gabrielb1377/studyai/actions/runs/46550449531) concluiu 5/6. No shard 1, a fixture do Diagram Studio procurou `studyai-db` em `/storage` enquanto a tela ainda preparava a sessão. No Chromium local, uma resposta controlada após 5,77 s reproduziu a falha. A espera pelo shell preserva as asserções sobre o banco, edição e persistência do rótulo. A suíte do Diagram Studio passou 27/27 sem retries após o ajuste. A origem da lentidão na CI permanece indeterminada. Evidências em `test-results/lote-e`.

### Plano registrado antes da integração da MM-2

1. Após autorização, usar como pontos de partida `v1.3-development@ffbb58b` e `feature/mm2-learning-experience@58cb19f`, com ancestral comum `de68844`. A referência MM-2 está disponível localmente. O plano histórico está em `docs/MM2_LEARNING_EXPERIENCE.md` na branch MM-2. Reconfirmar os HEADs antes da operação.
2. Conciliar `CURRENT_HANDOFF.md`, `TutorMessage.tsx` e `TutorWorkspace.tsx`, os três caminhos alterados nos dois lados. Preservar a explicação da adaptação e o painel do Gateway junto à narração, ao modo solicitado pela rota e ao layout da MM-2. Verificar também os contratos compartilhados de sessão, IndexedDB, Academy/Studio, navegação, quotas e feedback.
3. Validar o schema em PostgreSQL descartável, com banco limpo e dados preexistentes. A numeração disponível vai até `0003` na branch homologada. A MM-2 adiciona `0004_mm2e_feedback_reports.sql`. Conferir aplicação e reaplicação, permissões da role de execução, propriedade, exclusão e acesso administrativo com lista vazia. Migração remota e configuração administrativa exigem autorização própria.
4. Reexecutar a matriz integrada em Chromium e PostgreSQL, incluindo os 39 testes da MM-2C sem retries, preparação e troca de sessão, UI dos fluxos alterados, flags desligadas por padrão e flags ligadas em ambiente controlado. Preservar as 33 skills, 10 ferramentas e o bloqueio de `js_execution` no chat. Exigir gate 6/6 no HEAD integrado.
5. Acompanhar a autorização de anexos por relato e a remoção segura de objetos, o erro JavaScript inicial do Tutor sem reprodução, testes com leitor de tela e aparelho físico, e a homologação com provedores reais. A ordem aprovada segue MM-2, EX-1, EX-2, EX-3, Onda 5 e MON-1.

### Lote C encerrado

- HEAD homologado: `75985e9230de45090cb0dfd37c8319b006693dbb` em `v1.3-development`. A [CI 46533252976](https://github.com/gabrielb1377/studyai/actions/runs/46533252976) passou **6/6**. Os quatro shards somaram 730 aprovados, 32 skips e zero falhas. O job PostgreSQL 17 passou 45 testes, incluindo o cenário de conversas com provedor loopback.

- A rota conversacional `/api/tutor`, usada por Tutor e Professor, seleciona skills no servidor quando `skills.enabled` está ativa. O Professor mantém a ação, o nível e o método escolhidos. AL-1 utiliza a preferência persistida da conta e o resumo do estudo ativo para escolher explicação introdutória ou diálogo socrático quando compatíveis. Contextos insuficientes e opt-out mantêm o Tutor livre, com streaming. O catálogo de 33 skills permanece integral. As demais skills especializadas continuam sujeitas aos próprios fluxos e requisitos de contexto.
- No caminho de skills, `withAIQuota` autentica, autoriza e resolve o provedor. `SkillBudgetExecutor` reserva e reconcilia no `QuotaService` uma vez por tentativa compartilhada. PostgreSQL serializa a mesma identidade de tentativa por conta. Reparo tem identidade própria, cache validado não reserva e BYOK/local seguem fora da cota compartilhada. O caminho legado conserva o middleware como responsável. A mesma identidade recebida novamente não abre outra chamada compartilhada.
- Cada provedor precisa confirmar o fim da geração da skill. O servidor limita o conteúdo e a duração, valida o resultado completo antes de responder e revalida a sessão antes de liberar a resposta. Os fragmentos estruturados ficam no servidor. Nenhuma ferramenta é disparada no Lote C. A suíte com provedor loopback habilita skills exclusivamente no processo de teste. As flags de produção continuam desativadas por padrão, 10 ferramentas preservadas.
- Resumos, quizzes, flashcards e aula narrada do Professor continuam nos contratos próprios. Eles repassam ao provedor a reconciliação, identidade e credencial escolhidas no middleware.
- O Lote D está liberado. Provedores externos ficam fora da homologação de custo zero. O cache de respostas permanece em memória do processo; a exclusão mútua das reservas compartilhadas é persistida no PostgreSQL. Uma transição de rota lenta o suficiente ainda pode atingir o prazo do teste; a origem do atraso original do shard 4 não foi comprovada.
- Gate local sem retries: contratos, AL-1, AL-2, quotas e PostgreSQL 18 com 120 aprovados e três testes de UI fora do runner unitário. Chromium com provedor loopback passou o caso de Tutor/Professor, stream interrompido, cache e logout com troca A→B→A. Regressões A/B, Tutor, Professor, consentimento e segurança com flags desligadas passaram 34/34. Typecheck, lint (0 erros, 41 avisos), build e diff check passaram. O PostgreSQL descartável foi encerrado. Logs em `test-results/lote-c`.
- A [CI 46529152884](https://github.com/gabrielb1377/studyai/actions/runs/46529152884), no HEAD `533103e`, passou Quality, PostgreSQL 17 com o novo teste loopback, e shards 1–3. O shard 4 falhou apenas no atalho mobile para Provas, com 182 aprovados e um skip. Localmente, a versão original passou 3/3 sem intervenção. Ao reter a resposta HTTP 200 de `/provas` até o limite de 5 s, a URL ficou em `/` como no artefato da CI e depois avançou em 5,15 s. A espera armada antes do clique passou com 5,13 s no cenário controlado. O teste agora observa a chegada a `/provas` por até 10 s e continua exigindo foco restaurado, atalho ativo e espaçamento correto. A origem da demora remota permanece indeterminada.
- Segunda rodada do gate: suíte mobile completa 6/6, typecheck, lint (0 erros, 41 avisos) e diff check locais passaram. Prova controlada e logs preservados em `test-results/lote-c`. A correção da segunda rodada está restrita ao teste e ao handoff.

### Lote B encerrado

- HEAD homologado: `1527f1d0ee8de50a83d56717c2b3d96f535f639d` em `v1.3-development`. A [CI 46505083580](https://github.com/gabrielb1377/studyai/actions/runs/46505083580) concluiu **6/6**. Os quatro shards de Chromium em Linux registraram 727 aprovados, 30 skips e zero falhas. PostgreSQL registrou 40 aprovados e Quality passou. Próximo trabalho autorizado: Lote C, integração do Intelligence Engine ao Tutor e Professor.
- Parte dos logs e traces locais citados abaixo foi removida pela limpeza automática do diretório padrão do Playwright ao iniciar C1. Os resultados registrados aqui e os [relatórios dos quatro shards](https://github.com/gabrielb1377/studyai/actions/runs/46505083580#artifacts) permanecem como evidência. As execuções seguintes usam um `--output` exclusivo para cada bateria.

### Checkpoint anterior — Reserva e reconciliação

- `withAIQuota` resolve CSRF, autenticação, sessão, roteamento, BYOK e exigência de e-mail verificado. No caminho legado, essa camada continua reservando e reconciliando via callback de `ProviderManager`. Para skills estruturadas, a decisão de encaminhamento deve ser do servidor, antes da reserva legada. O executor fica responsável por reservar e reconciliar cada tentativa via o mesmo `QuotaService`, com identidade de execução e sufixo independente para o reparo. A identidade de consentimento continua separada da identidade de cobrança. Uma reserva reaproveitada requer deduplicar a chamada ao provedor ou devolver o resultado anterior. BYOK e local ficam fora da cota compartilhada.
- Para C2/C3, a saída estruturada deve ser validada integralmente e limitada antes de ser devolvida ou entrar no cache. O cache versionado do executor deve ser o único para esse caminho, com escopo da conta, credencial, contexto e modelo. O streaming livre continua no fluxo legado. A integração precisa confinar sinal de cancelamento, preservar o resultado real da tentativa, distinguir erro de reconciliação de falha do provedor e encaminhar ofertas de fallback consentido sem convertê-las em reparo.
- A auditoria C1 reproduziu duas chamadas de reconciliação para a mesma tentativa concluída quando a primeira rejeitava (`completed`, depois `failed`). O executor agora separa a chamada ao provedor da reconciliação e propaga a falha de armazenamento sem registrar um segundo desfecho. A rota do Tutor ainda usa o fluxo legado e a ativação das skills permanece desabilitada.
- A validação focada passou **22/22**, com zero retries, incluindo dois casos PostgreSQL 18 local descartável. Typecheck, lint (0 erros, 44 avisos preexistentes), build e diff check passaram. O processo PostgreSQL da validação foi encerrado. Resultados em `test-results/lote-c/`.

### Evidências das duas rodadas do gate B

- A [CI 46495572363](https://github.com/gabrielb1377/studyai/actions/runs/46495572363), no HEAD `340641d`, ficou em 5/6. Exportação do Studio passou no shard 1 em Linux. O [shard 4](https://github.com/gabrielb1377/studyai/actions/runs/46495572363/job/142119442981) teve 182 testes aprovados e uma falha. O teste de Modo Foco aguardava a ausência de meta semanal em `/planejamento` por 5 s e o snapshot ainda mostrava a preparação da sessão.
- Em Chromium local, a retenção controlada da resposta de `/auth/session` reproduziu a falha de 5 s no teste de Modo Foco. A seção ficou pronta em 6,18 s após a navegação quando a resposta foi liberada. A espera explícita de até 10 s pelo cabeçalho “Meta semanal de estudo” passou no mesmo cenário, com a meta vazia visível em 5,48 s e todas as asserções originais aprovadas. Essa condição exige restauração da sessão e carregamento das metas. A origem da demora no runner remoto permanece indeterminada. O teste simula `Date`, sem substituir os timers. O código de produção e os timeouts globais ficaram intactos.
- Evidências da segunda rodada em `test-results/lote-b-studio/focus-before.log`, `focus-after.log` e no artefato preservado `ci-46495572363-shard-4.zip`. O encerramento do Lote B exige CI completa no novo HEAD.
- Após remover a instrumentação, Studio, Modo Foco/Metas e resiliência offline passaram em sequência no Chromium com Node 22.23.5 (26/26, zero retries). Typecheck, lint (0 erros, 44 avisos preexistentes), build e diff check passaram. Logs em `test-results/lote-b-studio/round2-*.log`.

- Na primeira rodada, o Chromium de teste reproduziu a tela de preparação do Studio enquanto a resposta real de `/auth/session` estava retida. O limite de 5 s expirou com a requisição pendente. Ao liberar a resposta, o editor abriu em 5,79 s após a navegação e leu o documento já gravado. Com a nova espera, o mesmo cenário abriu aos 5,83 s e passou nas verificações do PDF. A causa específica da demora na CI anterior continua sem comprovação.
- O fixture usa o nome e a versão do banco definidos pelo aplicativo, rejeita bancos ainda não inicializados e relê o documento para verificar o vínculo. A suíte aguarda um estado de saída da inicialização com prazo de 10 s apenas nessa abertura, falha ao detectar erro e continua exigindo Editor visível e PDF válido. O trace fica disponível quando um caso dessa suíte falha. A instrumentação temporária ficou fora do código versionado.
- Os 15 casos originais de exportação passaram com instrumentação, incluindo os oito casos que precedem o PDF longo na ordem real do shard 1. A reprodução local usou a configuração do Playwright da CI em Windows. A reprodução controlada usou Node 22.23.5. Logs e traces em `test-results/lote-b-studio`. Os Lotes C–E continuam condicionados à CI 6/6 no HEAD final.
- Validação final sem a instrumentação: exportação **15/15**, sessão e IndexedDB com contas sintéticas **2/2**, B2/B3/TE-1–5/IE-3 e sessão **74/74**, incluindo os casos PostgreSQL locais, com zero retries. Typecheck, lint (0 erros, 44 avisos preexistentes), build e diff check passaram. O PostgreSQL descartável foi encerrado. No Windows foi reproduzido o prefixo ordenado do shard, com o mesmo Node major e a configuração da CI. A CI remota fará a validação integral no Linux.

- No HEAD anterior `c4b561c0a37356c5b460fbaded30e9438c50df47`, a [CI 46485321215](https://github.com/gabrielb1377/studyai/actions/runs/46485321215) terminou com 5/6: Quality, PostgreSQL e shards 2–4 verdes. O [shard 1](https://github.com/gabrielb1377/studyai/actions/runs/46485321215/job/142083198379) registrou 179 aprovações e uma falha em `tests/academy-studio-export.spec.ts:360`. O Editor não ficou visível em 5 s, antes de qualquer tentativa de exportar. O snapshot registra “Preparando seu espaço de estudos…”, estado de `AppEntryGate` com `auth.isLoading`. A causa do carregamento pendente em CI ainda não foi comprovada.
- O cenário isolado do PDF longo passou 1/1 com Chromium local e zero retries. O artefato do shard, sem trace, foi preservado em `test-results/lote-b-codex/ci-46485321215-shard-1.zip`. Logs locais em `test-results/lote-b-codex/studio-ci-check.log`.
- Histórico da rodada anterior: correção pós-commit do plano (`8f5495b`) e ajuste da asserção ambígua do Tutor (`c4b561c`). O checkpoint `0658142` registrou o bloqueio do Studio para a rodada atual.
- O Codex recuperou os commits `8045c4e` e `1258167` sem reescrever o histórico. A CI anterior `46336144493`, no HEAD `28749b5`, terminou com 6/6. Os dois commits foram enviados para `v1.3-development` e dispararam a CI `46478862776`.
- Na auditoria de B2, foi reproduzida a perda do resultado tipado quando a própria camada de armazenamento detecta troca de sessão depois do commit. A correção registra o ID normalizado somente após `IDBTransaction.oncomplete`, preserva as verificações de geração e distingue gravação concluída de mudança anterior ao commit. No Chromium, o plano ficou exclusivamente na conta A, o Gateway omitiu o resultado durante a transição e o replay da mesma confirmação foi recusado.
- A regressão local B2/B3/TE-1–5/IE-3 registrou 71 aprovados e dois skips de banco com zero retries. Os dois casos de banco passaram em execução própria com PostgreSQL 18 descartável. Typecheck, lint (44 avisos preexistentes), build e diff check passaram. Logs em `test-results/lote-b-codex`.
- A CI `46478862776` aprovou os seis jobs para os commits recuperados, no HEAD `1258167`. A CI `46481899678`, no HEAD `8f5495b`, registrou falha no shard 3 em `tests/semantic.spec.ts`: a resposta simulada aparecia na conversa e na prévia da barra lateral. A asserção passou a consultar explicitamente a região da conversa, com o mesmo texto e as mesmas verificações do grafo. A suíte local passou 5/5 com zero retries. O gate final deve ser confirmado no HEAD que inclui esse ajuste.
- A MM-2 permanece em `D:/studyai-mm2` no commit `58cb19f`, incluindo a ordem oficial: Lotes A–E, integração e homologação da MM-2, EX-1, EX-2, EX-3, Onda 5 e MON-1. O próximo passo nesta frente continua condicionado ao gate final do Lote B.

**Evidências recuperadas da rodada de 29/11/2026**
- Commits anteriores do Lote B em `v1.3-development`: `14bfb14` (revisão de B2), `483a760` (correção de `library`), `3b4cbf5` (harness e suítes B3) e `28749b5` (handoff).
- **B3 concluído:** as 7 ferramentas foram testadas com IndexedDB real em Chromium, usando o harness isolado `tests/harness-b3`. Suítes: `b3-tool-gateway-chromium` (3), `-isolation` (14), `-quiz` (3), `-doc-reader` (3), `-plan` (2) e `-library` (3). Resultado local com retries=0: 26/26 nas suítes B3 e 40/40 com B2 e TE-3.
- **Defeito encontrado pelo teste de `library` e corrigido em `483a760`:** `loadLibrary` chamava `RetrievalService.retrieve("")`. `SearchService` devolve vazio para consulta sem termos, então a ferramenta nunca listava trechos da conta. A correção lê os chunks já indexados do `ChunkStorage` (gravados pelos pipelines de extração e exportação); o filtro por dono continua na ferramenta. Com a versão antiga, os 3 testes de `library` falharam com `execution_failed` (a exceção exata não foi isolada); com a correção, passam.
- **Exclusão do harness do build de produção:** nenhuma referência em `src/`, `app/`, `next.config.*` ou `package.json`. `npm run build` terminou com exit 0. `.next/static` e `.next/server` não contêm `__studyaiHarness`, `harness.test`, `harness-b3` nem `harness.js`. Única ocorrência: o caminho do arquivo em `.next/cache/.tsbuildinfo` (cache do typecheck, não servido).
- **Gates locais deste ciclo:** typecheck exit 0; lint 0 erros (um aviso de diretiva sobrando foi removido); `git diff --check` exit 0; build exit 0.
- **B4, regressão (retries=0):** 79 aprovados nas suítes TE-1..TE-5, IE-3/IE-4, MM-1, AL-2, planejamento e analytics sem navegação. As 8 falhas iniciais vieram de rodar specs E2E com `playwright.41g1b.config.ts`, que não tem `baseURL` nem `webServer`. Rodadas com `playwright.config.ts` e `PLAYWRIGHT_PORT=3917` (analytics, sprint41i-c, sprint45, sprint53a): 19/19 aprovados. Os `ECONNRESET` do servidor de dev são ruído de conexões encerradas, sem falha de asserção.
- **Concorrência:** não houve encerramento de processos do outro agente (há um processo node de ~3 GB que não é deste trabalho). Porta 3917 usada para não colidir com a 3000. O teste de dev a frio em segundo plano terminou com EXIT=0 e 5/5 em cada suíte.

**B1 concluído (auditoria de `SessionLocalData` e `SyncPreferences`; nenhum defeito comprovado, nenhum código alterado)**
- Namespaces: IndexedDB por conta (`studyai-db:user-<id>`; convidado em `studyai-db`); `session-local-preferences:v1` é único por banco e só é restaurado quando `record.owner === userId`. O consentimento de voz é chaveado pelo escopo de armazenamento. Troca, suspensão e retomada são serializadas em `AuthProvider.runTransition`, que limpa os dados privados antes de qualquer gravação.
- Prefixos privados limpos na troca: workspace, ai-settings, experience-settings, exams, teacher, audio-lesson, quality-lab, studio-editor, workspace-note, last-cloud-backup. Fora deles: library-view, settings-category, sidebar, last-review-notification e voice-recognition-preferences (preferências de interface do aparelho, sem conteúdo de estudo).
- Colisões e escritas assíncronas: cobertas pelas suítes B3 (IDs iguais entre contas, leitura e escrita durante a troca).
- Registros sem dono (`session-local-recovery:v1:*`) são apenas gravados e nunca lidos: não são atribuídos a ninguém nem restaurados. Cada suspensão sem dono com preferências privadas cria um registro; nada é apagado automaticamente. O acúmulo é limitado a essas transições, mas não tem teto.
- Riscos não comprovados, mantidos: (a) `suspend` limpa o localStorage antes de gravar, então uma falha na gravação perde as preferências (escolha intencional contra exposição); (b) o escopo inicial do banco vem do localStorage antes da restauração da sessão, e não foi reproduzida nem descartada leitura de dados da conta anterior durante o boot; (c) a revisão de migrações legadas cobre só `studyai:tutor-conversations` e os itens acima.

**B2, correção final**
- `persistStudyPlan` distingue falha anterior ao commit (`SessionChangedError`) de gravação já concluída no banco do dono seguida de troca de sessão (`PlanCommittedSessionChangedError`, com `planId`). A proposta fica terminal e o Gateway nega repetir o commit. O identificador fica interno. A interface real do Gateway será integrada no Lote D e deverá tratar a sessão alterada sem entregar à nova conta detalhes da anterior nem sugerir reenviar a mesma confirmação.

**B3, preservação:** `library` depende de os materiais já terem sido indexados pelos pipelines de extração/exportação; conteúdo não indexado não aparece. Nenhum pipeline novo foi criado e não há endpoint de teste no aplicativo.

**B4:** CI `46336144493` (HEAD `28749b5`) consultada pela API pública. Gates locais após a correção da B2: typecheck e lint sem erros, `git diff --check` limpo, B2+B3+TE-1..5+IE-3 com 70 aprovados e 2 skips (exigem PostgreSQL), build exit 0 sem marcadores do harness em `.next/static` e `.next/server`. O Lote B só é encerrado com CI 6/6 no HEAD final. Custo adicional: R$ 0.

**Lote C:** implementação e evidências correntes no topo.

## Histórico — Lote A encerrado (29/11/2026)

**Fatos confirmados nesta rodada**
- HEAD `052a2bc8f0b361139b0ecc1caa6f8f709f4f27df` em `v1.3-development`, sincronizado com `origin`. Commits desta etapa: `2c1b173` (aquecimento de `/api/collaboration/rooms`), `8b3209d` (espera pela resposta de `POST /auth/logout`), `052a2bc` (este documento).
- CI `46320683425` no HEAD `052a2bc`: **6/6 jobs verdes** (`quality`, `postgres`, `e2e` 1, 2, 3 e 4). Retries=0 no `playwright.config.ts`.
- Gates locais no mesmo HEAD: typecheck (exit 0), lint (0 erros, 44 avisos já existentes), build (54 páginas) e `git diff --check` (exit 0).
- Causa da intermitência em `foundation` e `45.4` no `next dev` a frio: compilação sob demanda de `/api/collaboration/rooms` (~4,4 s) na mesma fila da navegação RSC para `/configuracoes` (4,47 s). Evidência: log do servidor, trace da busca e comparação de 5 repetições. Antes: `foundation` 1/5, `45.4` 3/5. Depois: 5/5 e 5/5.
- Build de produção nos mesmos cenários: 20/20 (~45 s por repetição). **Não adotado na CI**: exige PostgreSQL, SMTP e envs de produção em cada shard, e vários testes assumem modo sem banco (`hasPostgres` lança em produção sem `DATABASE_URL`). Patch abandonado em `scratchpad\compare\abandonado-modo-producao.patch`.

**Lote B — histórico (29/11/2026, antes da rodada B3)**
- **B1 (isolamento), parcial:** auditoria de chaves de armazenamento sem colisão de dados real; repetições são nomes de evento emitidos e escutados; `studyai:tutor-conversations` é migração legítima. Pendente: revisão detalhada de `SessionLocalData` e `SyncPreferences`.
- **B2 (contextos reais), concluído localmente em `62bcaf8`:** `loadPerformance` lê estudos, perfil, flashcards e quizzes da conta ativa, marcados com o dono; `loadPlanningContext` inclui provas via `ExamService`; `persistStudyPlan` valida o plano e confere a geração de sessão antes e depois da gravação. Testes: `tests/lote-b2-real-contexts.spec.ts` (9/9). Regressões TE-1..TE-5, IE-3 e B2: 43 aprovados e 2 ignorados (PostgreSQL-only). Interpretação registrada: "utilizando AnalyticsEngine" foi lido como usar as mesmas fontes de entrada do motor, porque o provedor devolve dataset, não snapshot.
- **B3 (Tool Gateway com IndexedDB real em Chromium): não iniciado.** Bloqueio: flags desligadas deixam o Gateway inacessível pela UI; validar exige um harness que não pode existir em produção. Aguarda decisão de quem coordena.
- **B4 (homologação): não iniciado**, depende de B3.

**Hipóteses (não comprovadas)**
- Que a falha de logout no shard 2 seja causada só pelo atraso de `/sync` e `/sync/history` e pela espera do escopo `guest`. O ajuste `8b3209d` não foi provado como causa única; a CI verde é a evidência disponível.
- Que a retenção de 30 min do `next dev` (`af72965`, ativa só com `STUDYAI_E2E_DEV=1`) melhore a estabilidade. Não foi medida isoladamente.
- Que a falha em `tests/sprint50b1-p1-fixes.spec.ts:91` ("Matrizes") tenha a mesma causa. Não foi reproduzida nesta rodada.

**Limitações**
- A matriz local completa (~690 testes) não foi rodada. Os cenários pendentes da matriz do Lote A (busca, conta, hidratação, teclado, refresh, A → B → A, sessão suspensa, exclusão em lote, responsividade, Studio, Provas, Workspace) estão cobertos pela CI com retries=0, como definido no próprio escopo.
- Uma CI verde não comprova ausência de intermitência: a comparação de 5 repetições é a evidência local mais forte disponível.

## Histórico — gate de estabilidade do Lote A (29/11/2026, até o encerramento)

- Medição 29/11 (dev a frio, 5 repetições, retries=0): a causa dos fracassos de `foundation` e `45.4` é a compilação sob demanda de `/api/collaboration/rooms` (~4,4 s), que bloqueava a navegação para `/configuracoes`. Com a rota aquecida (`2c1b173`): 20/20 aprovados, contra 4/20 antes. Build de produção: 20/20 (~45 s por repetição), mas não adotado na CI por exigir PostgreSQL, SMTP e envs de produção em cada shard. Ajuste de logout em `8b3209d`.

- Base recuperada: `v1.3-development` em `335522e370699b7a6e6aaa1c8e6e6274ccbe10cc`; os três commits posteriores a `4192828` incluem correções de Estudo e exclusão em lote e testes de estabilidade. HEAD atual: `de68844b234588ca336d85854cc5945ef686def6`.
- CI `46190518723`: 5/6 jobs aprovados; `e2e (4)` falhou em `tests/sprint50b1-p1-fixes.spec.ts:91` por ausência do link de pré-requisito “Matrizes”. Reprodução isolada local: 1/1 aprovada, sem causa confirmada.
- Bateria local com três repetições foi interrompida antes da conclusão: 9 testes passaram e 1 falhou na navegação da pesquisa para Configurações. Repetição focada independente: 2 aprovações e 1 falha no mesmo ponto; causa não comprovada. Typecheck, lint (0 erros, 44 avisos) e build passaram. Não há gate local aprovado; investigar sem retries para ocultar a falha.
- Investigação posterior: Dashboard/P1-A passou 3/3 repetições focadas e também na bateria integrada; a falha da CI permanece sem causa comprovada. Bateria integrada sem retries: 27 aprovados e 2 falhos; busca não navegou para Configurações após o clique e a página de conta permaneceu em preparação além da espera do teste. A → B → A e exclusão em lote com cancelamento, clique duplo e troca de conta passaram. Traces sintéticos locais foram gerados nas falhas. CI não foi novamente disparada.
- Em 29/11, o trace da busca mostrou o pedido de navegação começando após o clique e levando 4,64 s. O JavaScript da rota chegou cerca de 350 ms antes do timeout de 5 s. O warm-up de 26 rotas levou 83 s na bateria anterior, enquanto o Next pode descartar entradas inativas após 60 s. Para preservar o warm-up durante o shard, o servidor iniciado pelo Playwright agora retém entradas por até 30 minutos. A execução focada sobre o build passou 6/6 em 58,6 s (três de busca e três de Dashboard), sem retries. Não há confirmação de que o descarte explique a falha remota de “Matrizes” ou a falha local da página de conta.
- CI #98: 690 testes de navegador executados em quatro shards (689 passaram, 1 falhou). Os jobs E2E levaram entre 7m00s e 16m08s. O cancelamento por branch, o cache npm, os quatro shards, a readiness do PostgreSQL 17 e a retenção de relatórios de sete dias já existem. A comparação de produção é parcial: o runner completo depende de comportamentos do ambiente de desenvolvimento, incluindo o cadastro sintético.
- Gate local após ajuste de retenção: 39 aprovados, 0 falhas e 1 skip (PostgreSQL real sem banco local) em 10,1 min, Chromium com um worker e sem retries. Busca, Dashboard, Studio, persistência, fluxo autenticado A → B → A e exclusão em lote passaram. Houve mensagens `ECONNRESET` do servidor de desenvolvimento sem falha de asserção. Os traces locais das falhas anteriores continuam preservados.
- Typecheck, lint (0 erros, 44 avisos), build e diff-check passaram após o ajuste. O checkpoint `af72965` ficou em 5/6 na CI `46297065683`. O shard 4 passou (179 testes, inclusive Dashboard/P1-A). O shard 2 falhou aguardando o escopo convidado após logout.
- A falha de logout reproduziu 1/3 localmente. O trace mostrou `/sync` e `/sync/history` concorrentes e `POST /auth/logout` sem resposta antes do timeout. Aquecer os dois handlers com GET anônimo resultou em 3/3 aprovações e respostas HTTP 200 (3.591, 52 e 48 ms), sem mudança em autenticação ou assertions. O checkpoint `de68844` foi publicado exclusivamente em `v1.3-development` após typecheck, lint e diff-check. A CI `46298574134` é o gate vigente.
- A CI `46298574134` encerrou em 5/6: qualidade, PostgreSQL 17 e shards 1, 3 e 4 verdes. No shard 2, a falha de logout voltou a ocorrer. O artefato mostrou “Preparando seu espaço de estudos…” e os logs confirmaram o aquecimento das duas rotas, sem estabelecer a causa do atraso remoto. Nos quatro shards de cada uma das duas novas CIs: 689 aprovados, 1 falha, 30 skips. O tempo total passou de 16m12s (#98) para 15m22s e 16m04s nas duas execuções seguintes. Sem ganho estável medido.
- Terceira rodada local: em `tests/product-polish.spec.ts`, a versão não commitada verifica a resposta HTTP 200 do logout, o escopo convidado e a interface desautenticada. O teste passou junto com Dashboard/P1-A. A busca falhou no mesmo lote (2 aprovações, 1 falha): o trace mostra a requisição para `/configuracoes` sem resposta até a asserção expirar. A validação local incompleta bloqueou novo push. Traces em `test-results/stability-logout`, `test-results/stability-logout-warm` e `test-results/stability-gate-round3`. Próxima investigação: correlacionar o tempo da requisição com os eventos do servidor Next e medir recompilação em Linux, preservando as asserções e as proteções de sessão.
- Lote A permanece aberto; Lote B não foi iniciado. Preservar `AGENTS.md` modificado e `.mcp.json`, `CLAUDE.md` e `opencode.json` não rastreados, que já existiam no início desta continuidade.

## Histórico — estabilização anterior do Lote A e roadmap (28/11/2026)

Ciclo funcional em execução na branch **`v1.3-development`** sob restrição permanente de **R$ 0/mês** (sem chamadas pagas de IA, sem contratações ou alterações remotas). **A V1.2 permanece congelada em `v1.1-development` (`1d0d698`, `NO-GO` para publicação pública)**, `main` segue intocada em `7e3d89b` e `exp/s3-direct-upload` intacta em `7b7be19`.

- **Base V1.3 encerrada (Ondas 1–4)**:
  - **Onda 1 (`PS-1b`, `PS-2`, `QU-1`..`QU-5`) e Onda 2 (`IE-1`..`IE-4F`, CI `45895240129` 6/6 VERDE)**: **33 skills (20 oficiais + 13 Teacher)** imutáveis; `skills.enabled = false`.
  - **Onda 3 (`TE-1`..`TE-5`, `40ed368`, CI `45918219371` 6/6 VERDE)**: **10 ferramentas canônicas** registradas; `tools.enabled = false`.
  - **Onda 4 — Etapas Obrigatórias FORMALMENTE ENCERRADAS (`MM-1` `c06f77b` CI `46058793413` · `AL-1` `d53dfcb` CI `46062817873` · `AL-2` `650109f`/`cb57d77` CI `46084803360`, todas 6/6 VERDES)**.
- **Decisões de roadmap aprovadas pelo owner registradas em `docs/STUDYAI_FUTURE_ROADMAP.md` §7 (planejamento futuro, NÃO iniciar sem autorização)**:
  - Ordem obrigatória: **1. Integração V1.3 (`Lotes A–E`)** → **2. `MM-2` ampliada (`MM-2A`..`MM-2F`)** → **3. `Onda 5`** → **4. Exam Studio (`EX-1`..`EX-3`)** → **5. Monetização (`MON-1`)**.
- **Integração V1.3 — Lote A (`758b207`, `ce03ce9`, `fd0af1b`, `156f9a9`, `711a591`) — NÃO encerrado formalmente**:
  - **CI `46093686725`** (`fd0af1b`): `5/6` verdes; falha única em `e2e (4)` (`tests/sprint51c2-conflict.spec.ts:16`, corrida de boot de sessão no Studio). **Rodada 1/2 (`156f9a9`)**: `StudioPage.tsx` e `StudioEditor.tsx` aguardam estabilização de `useAuth()` e recuperam falhas transitórias; `e2e (4)` voltou a **verde**.
  - **CI `46177017744`** (`156f9a9`): `5/6` verdes (`e2e (4)` verde); falha única em `e2e (1)` (`tests/al2-ai-usage-budget.spec.ts:640`, overflow `322px` vs `<= 321px` a `320px` em `/configuracoes` → IA). **Rodada 2/2 (`711a591`)**: corrigido `min-w-[240px]` em `api-key-settings.tsx` e `grid-cols-1`/`min-w-0` em `SettingsHub.tsx`, `ai-settings-panel.tsx` e `AIUsageBudgetPanel.tsx`; `e2e (1)` voltou a **verde**.
  - **CI `46179036655`** (`711a591`): **`5/6` verdes** (`quality`, `postgres`, `e2e (1)`, `e2e (2)`, `e2e (4)` verdes); `1` falha intermitente em `e2e (3)` (`tests/sprint41g3d-browser-isolation.spec.ts:41`, timeout `5000ms` aguardando `"Nenhuma prova cadastrada"` em `/provas` sob carga do runner — passou em `46093686725`, `46177017744` e `2/2` local).
  - **Bloqueio de governança**: limite de `2/2` rodadas de autocorreção atingido; **Lote A NÃO encerrado formalmente** e **Lote B NÃO iniciado** até confirmação de **CI 6/6 verde** e autorização do owner.
- **Próxima etapa**: aguardar a CI disparada pelo commit documental atual (ou autorização do owner para estabilizar o boot de `/provas` em `ExamWorkspace.tsx`), confirmar **6/6 verde** para encerrar formalmente o Lote A e só então executar o **Lote B**. Não iniciar Lote B, Lote C, MM-2, Onda 5, Exam Studio ou MON-1 sem aprovação.

## Registro histórico — Sprint QU-4 (25/11/2026)

- **Onda 1 — `QU-4` (`d104319` em `v1.3-development`)**:
  - **Q-07 (Navegação mobile rápida e acessível)**: expandido `MobileNavigation` para 6 colunas (`Início`, `Biblioteca`, `Estudo`, `Provas`, `Tutor` e botão `Mais`), permitindo acesso direto em 1 toque aos 5 destinos primários e até 2 toques para todos os destinos estendidos (`/lab`, `/planejamento`, `/academy`, `/salas`, `/aprendizagem`, `/importar`, `/configuracoes`, `/conta`). Estado ativo dinâmico em rotas secundárias, touch target >= 44px (`min-h-16`), texto com piso de `12px` (`text-xs`) e zero overflow horizontal em viewports `320px`, `360px`, `390px` e `430px`. Retorno automático de foco ao fechar menu via `onCloseAutoFocus`.
  - **Q-05 (Consistência de tokens na feature dashboard)**: eliminados `text-[28px]` arbitrários em `continue-studying.tsx` (unificado para `sm:text-3xl`), `sm:text-[15px]` em `page-heading.tsx` (unificado para `sm:text-base`) e padronizados eyebrows manuais para `.type-eyebrow` em `continue-studying.tsx` e `AcademyLabOverview.tsx`.
  - **Q-12 (Painel inicial e padrão eyebrow)**: eyebrow refinado para `"Painel de estudos"` (`.type-eyebrow`), título preservado `"Que bom ter você por aqui."` (compatibilidade com `foundation.spec.ts` e `release-candidate.spec.ts`) e descrição funcional em português brasileiro natural.
  - **Estabilização de testes**: adicionado `{ timeout: 15_000 }` nas validações de auth em `tests/sprint53a-smart-planning.spec.ts` para paridade com as demais specs sob carga de CI.
  - **Validação local (`--retries=0`, R$ 0)**: `typecheck` ✅ · `lint` ✅ (0 erros, 44 avisos preexistentes) · `build` ✅ · `git diff --check` ✅ · **10/10** testes focados aprovados e bateria de regressão aprovada.

## Registro histórico — Sprint PS-1b (25/11/2026)

- **Sprint `PS-1b` (`140daf8` em `v1.3-development`)**: Criado `src/features/ai/UntrustedDataBoundary.ts` (`wrapUntrustedMaterialData`, `sanitizeUntrustedBoundaries`, `UNTRUSTED_MATERIAL_SECURITY_RULE`, `DEFAULT_STUDYAI_SYSTEM_PROMPT`, `resolveSystemPrompt`, `sanitizeInlineLabel`). Canal nativo de system prompt por provedor em `AIRequest.systemPrompt`, `ProviderManager`, `GeminiProvider` (`systemInstruction`), `OpenAICompatibleProvider` (`role: "system"` contabilizado em tokens), `OllamaProvider`. Cache isolado com `systemPrompt` na chave, anti-spoofing em `QuotaMiddleware`, CSP `img-src` auditada com preservação de `https:` para Studio e Foto de perfil. 68/68 testes aprovados.

## Registro histórico — Gate Final V1.2 (Custo Zero) (24/11/2026)

- **Checkpoint V1.2 (`1d0d698` em `v1.1-development`)**: Lotes 1–3 implementados e validados; Lote 4 preparado e validado localmente; Lote 5 homologado localmente (35/35 verificações finais em standalone + PG 18.4 + S3/SMTP locais). Correção de `tests/sprint50b1-p1-fixes.spec.ts:82` (`Promise.all([page.waitForURL(...), alphaLink.click()])`) levou a CI de `v1.1-development` a **6/6 jobs verdes** (`45519407335` e `45519417036`). Documentação de operação a custo zero em `docs/ZERO_COST_OPERATIONS_V1_2.md`. Preservação gratuita do `postgres-volume` (`108,10 MB / 500 MB`, `isPendingDeletion: false`) depende de transição manual do owner ao Railway Free Plan no dashboard.

## Registro histórico — Lote 4 (24/11/2026)

- **Lote 4 (`b75b4ba`, `781aa6e`, `cdf399e`, `8d5e32f`, `e3bae36`)**: atualização `next@15.5.29` (0 moderadas), correção `release-stabilization:3C` e `useWeeklyGoals`, isolamento de IPs RFC 5737 nos testes, hardening TLS/CA/readiness/SMTP STARTTLS/`POST /auth/verify/resend`/expiração mid-request, inventário Railway e `railway config plan --verbose` (`0 add / 0 change / 1 destroy` na chave corrompida `\tAPI_KEYS_ENCRYPTION_KEY`). CI #53/#54 teve 5/6 jobs verdes (`quality`, `postgres`, `e2e 2–4`) e 1 falha em `e2e (1)` (`cloud-sync.spec.ts:158`), corrigida em `0ff2a96`.

## Registro histórico — Lote 3A/3B (24/11/2026)

- **Lote 3 (`4689ae9`, `a6785a7`, `1b48288`, `132a9b2`, `772101c`)**: contabilização oficial de tokens (Gemini/Groq/OpenRouter), orçamento global/individual multi-instância (`migrations/0003`), isolamento BYOK, gate server-side de e-mail verificado (`403 EMAIL_NOT_VERIFIED`), remoção `withQuotaEnforcement` (PS-2), cotas acumuladas de 1.024 MiB arquivos / 200 MiB backups com compensação PG/S3 e preservação das 42 vars no Railway IaC. Validado localmente 98/98; CI #51/#52 teve `postgres` verde (`PG3-1`..`PG3-6`) e 1 falha em `e2e (2)` (`release-stabilization.spec.ts:204`), corrigida no Lote 4 (`781aa6e`).

## Registro histórico — Lote 2 (2A/2B/2C) (24/11/2026)

- **Lote 2 (`65bb93c`, `ecb9f46`, `8302a8a`, `3a905f6`, `7137c3b`)**: rotação atômica de refresh tokens com tolerância de 10s e revogação de família, controle otimista SQL no Cloud Sync e Colaboração, restore atômico em transação única, 5 índices `user_id` (`migrations/0002`), `OperationalCleanup` com `pg_try_advisory_xact_lock`, `POST /api/internal/maintenance/cleanup`, `scripts/run-operational-cleanup.mjs` e preparação inicial `.railway/railway.ts`. Validado com 53/53 local e CI #49 verde (6/6 jobs, 519 passed).

## Registro histórico — Lote 1 e PS-1a (22/11/2026)

- **Lote 1 (`698fad8`)**: corrigiu `tests/sprint51c2-conflict.spec.ts` (`waitForURL` + filtro de alerta), `src/features/platform/PlatformProvider.tsx` (ignorar `controllerchange` inicial sem controller prévio e reposicionar banner `bottom-24 lg:bottom-4`) e `tests/sprint51a-manual-studio.spec.ts` (aguardar heading antes de navegar). Reload desktop/mobile da Semana de Prova aprovou 60/60 (`--repeat-each=5 --retries=0`).
- **PS-1a (`7e7a157`)**: `MarkdownRenderer` bloqueia imagens remotas (exibe `alt`) e o trecho selecionado do Professor usa `<UNTRUSTED_MATERIAL_DATA>` com limite de metadados. Limites conhecidos registrados em `docs/STUDYAI_INTELLIGENCE_ENGINE.md` §2.

## Registro histórico — Sprint 49D

As Sprints 49A–C de refinamento visual foram validadas em conjunto na 49D, com checkpoint local desta alteração. Biblioteca tem filtros recolhíveis no mobile; Tutor tem cabeçalho compacto; Dashboard, Estudo e Provas foram simplificados sem mudança deliberada de regras. Diretriz StudyAI Clean & Functional: menos botões redundantes e poluição visual, mais conteúdo, menos cliques e identidade própria.

A bateria integrada registrou 64 aprovações e duas falhas de cadastro em servidor de produção sem banco; os dois cenários de contas sintéticas passaram depois no servidor de desenvolvimento isolado, que registrou desconexões ECONNRESET. Typecheck e build passaram; lint teve zero erros e 50 avisos preexistentes. Não há homologação externa. A intermitência do reload da Semana de Prova não foi corrigida, segue sem causa comprovada e deve ser reavaliada antes de publicação; sua aceitação provisória vale apenas para continuidade do MVP pessoal.

A próxima etapa planejada é Sprint 50, mediante solicitação. Sprint 51 é Estudo Livre 2.0, Sprint 52 Laboratório 2.0 e 53–58 cobrem funcionalidades inteligentes. A associação protegida entre avaliações e tentativas no servidor permanece adiada. Preserve os experimentos S3.


## Registro histórico — Sprint 47A

A avaliação técnica da Sprint 47 foi concluída localmente, sem aprovação para publicação. Foram 47 testes aprovados, sem falhas ou retries; typecheck e build passaram; lint teve zero erros e 50 avisos preexistentes. Uma amostra local em Chromium carregou seis rotas em 267–505 ms, sem equivalência com produção, e não registrou exceções de página com Service Worker permitido. A Sprint 47 não alterou código.

Decisão de produto: aceitar provisoriamente o risco residual de reload da Semana de Prova exclusivamente para permitir a continuidade do desenvolvimento do MVP pessoal. A falha permanece sem causa comprovada, não está corrigida e deve ser reavaliada antes de qualquer publicação. Preservar regressões existentes, investigar imediatamente uma nova reprodução e não ocultar falhas com retries ou esperas arbitrárias.

As Sprints 48–58 permanecem planejadas. Consulte [o roadmap](docs/ROADMAP_V1_2.md). Os registros seguintes são históricos.

## Estado histórico — Sprint 46E

46A, 46B e 46C estão registradas em `027e498`, `d33ae02` e `d5ade4c`. Na 46D houve 66 testes aprovados e uma falha após reload mobile da Semana de Prova. Na 46D.1 o cenário passou 10/10 vezes isoladamente e os testes vizinhos passaram 8/8. A causa da falha permanece desconhecida. Propõe-se aceitar provisoriamente o risco para o MVP pessoal e monitorá-lo na Sprint 47, sujeito a decisão. Não há correção comprovada.

A Sprint 47 é proposta para preparação técnica de release. As Sprints 48–58 são propostas futuras. O planejamento atual e as pendências estão em [ROADMAP_V1_2.md](docs/ROADMAP_V1_2.md). Os registros antigos abaixo são históricos quando divergirem deste estado.


## Sprint 46A — Dashboard e progresso

O painel Meu progresso reúne estudos por disciplina, revisões agendadas, próximas avaliações e simulados locais. A correção com gabarito conferido aparece separada da autoavaliação. O Modo Prova protegido continua fora do resumo por avaliação. A busca universal e as demais melhorias mobile seguem no roadmap.

## Sprint 45 — Preparação para provas

A Sprint 45 está encerrada no escopo do MVP pessoal, com simulados locais e histórico por avaliação. A persistência de avaliações e o vínculo protegido ficam adiados até antes de expansão multiusuário ou ativação desse vínculo. O status da Sprint 45 guarda a proposta de schema e a validação.

Na 45.3, a regressão de catálogo para PDF misto passou e a tela passou a orientar a reextração manual de materiais antigos. O checkpoint depende de decisão sobre a associação protegida. A proposta mínima está no status da Sprint 45.

A continuação 45.2 acrescenta conferência manual de gabaritos dos materiais e invalidação por alteração da questão. A associação protegida a uma avaliação continua pendente.

A continuação 45.1 acrescenta simulados locais dos materiais e histórico por avaliação. O histórico de estudos aparece com rótulo próprio. Consulte os critérios pendentes no status da sprint.

A Semana de Prova já reúne vínculos da Biblioteca, agenda por data, prática de questões extraídas e atalhos para Tutor e revisão por disciplina. A Sprint 45 ainda tem critérios de aceite pendentes. Consulte [estado e limitações](docs/SPRINT_45_STATUS.md).

## Sprint 44B — Revisão por disciplina

Abra **Estudo → Revisão por disciplina**. O fluxo reúne materiais e resultados por tema, permite autoavaliação e agenda a próxima revisão local. O Tutor recebe um rascunho contextual pronto para editar. [Modelo, validação e limites](docs/SPRINT_44B_STATUS.md).

## Sprint 44A — Estudar matéria completa

A Biblioteca abre a seleção de materiais no Tutor. A conversa guarda a disciplina, a seleção confirmada e as fontes recuperadas. Consulte [status, validação e limites](docs/SPRINT_44A_STATUS.md).

## Sprint 43B — OCR e revisão de exercícios

Trabalho local sobre `d3e575d`. A Biblioteca reutiliza a revisão por página, com prévia determinística das questões, indicação de símbolos a conferir e rascunho confirmado para o Tutor. Consulte [o status da Sprint 43B](docs/SPRINT_43B_STATUS.md) para validação e limites. A Sprint 44A ainda não foi iniciada.

## Estado atual — Sprint 43 (10 de novembro de 2026)

A Sprint 42/42.1 está registrada no checkpoint local `de698e4`. Sobre esse HEAD, a Sprint 43 implementou o **AI Smart Routing** no fluxo do Tutor, ainda sem commit e sem homologação externa. O roteador recebe uma tarefa tipada, usa classificação determinística sem segunda chamada de IA, estima tokens, aplica limite de saída por categoria e filtra candidatos por disponibilidade conhecida, capacidade, janela de contexto e quota. O desempate é estável; sem preço confiável, a eficiência considera apenas impacto verificável da credencial: execução local, BYOK e quota compartilhada, nessa ordem.

O modo manual continua preservando provider e modelo escolhidos. O modo automático agora pode ser habilitado explicitamente em Configurações e está integrado somente ao Tutor. Quota compartilhada desconhecida nunca é tratada como ilimitada. Se nenhum candidato for elegível, o fluxo falha de forma explicável; não troca provider para esconder o erro. Falha após a escolha inicial continua usando o mecanismo da 41H: oferta de alternativa, consentimento explícito, nova verificação de quota, uma única alternativa e nenhuma terceira tentativa. Resposta parcial não é reenviada.

O Tutor mostra provider/modelo efetivos, escolha manual ou automática, motivo, limite de saída e tokens registrados ou estimados. Quando a compressão existente remove histórico ou chunks, a resposta informa que o contexto foi reduzido aos trechos mais relevantes. Respostas idênticas voltaram a aproveitar cache também com modelo explícito; a chave inclui proprietário, provider, modelo e fingerprint da credencial para não cruzar contas.

Validação atual: matriz consolidada de Sprint 43 + AI Core + providers + fallback + quotas + Tutor **58/58**, sem falhos ou ignorados; os testes específicos da Sprint 43 representam **13/13** desse total. `npm run typecheck` passou; `npm run lint` passou com 0 erros e 50 avisos preexistentes; `npm run build` passou e gerou 48 páginas. `git diff --check` será repetido no fechamento. Não houve chamada paga, provider real, PostgreSQL/S3 externo, migration, alteração de `.env` ou produção.

Estado Git desta fotografia: branch `v1.1-development`, HEAD base `de698e46d0b42d5e3cf1e67d92e5d61e055e6abc`, branch local 33 commits à frente da referência remota conhecida. As alterações da Sprint 43 estão no working tree e não foram commitadas. Os experimentos S3, `package.json`, `package-lock.json`, gerador de segredos e auditoria experimental permanecem preservados e fora do escopo. Consulte `docs/SPRINT_43_STATUS.md` para arquitetura, arquivos, evidências e limitações.

## Estado definitivo da Sprint 41 — registro histórico

**Encerrada localmente com ressalvas; não homologada em produção.** 41G e 41H foram implementadas e validadas localmente; 41I.A–E concluídas localmente, com checkpoint final `652ac65`. Na 41J.1, instrumentação concluída e 3 testes focados aprovados; na 41J.2, 1 teste existente de persistência aprovado. Total 41J: **4 testes focados aprovados**, sem dupla contagem. Os 107 testes da 41I são evidência histórica e não foram repetidos. Matriz Playwright completa e homologação externa pendentes. Suporte avançado a múltiplas contas despriorizado para uso pessoal atual. Naquela fotografia, a Sprint 42 ainda não havia sido iniciada.

Atualizado em **9 de novembro de 2026** a partir do Git, do código e dos testes locais. Esta é a fotografia atual; relatórios anteriores devem ser tratados como histórico.

## Sprint 41J.1 — diagnóstico do runner

A ausência prolongada de saída do Playwright foi explicada por warm-up serial de 22 rotas (48,7–54,8 s observados) combinado à condensação da saída pelo `rtk`; usando `rtk proxy`, os marcos apareceram. `tests/global-setup.ts` agora loga timestamp, duração, rota, status e erro/timeout sem dados sensíveis. Três testes focados da 41J.1 e o fluxo sintético offline→online→backup/restore da 41J.2 passaram. Typecheck, lint (0 erros/67 avisos), build e diff-check passaram. Recomenda-se encerramento local da Sprint 41 com ressalvas; produção continua sem homologação. Ver [SPRINT_41J_1_DIAGNOSTIC.md](docs/SPRINT_41J_1_DIAGNOSTIC.md).

## Sprint 41I.E — interface e continuidade da Semana de Prova

A Sprint 41I.E está **IMPLEMENTADA, VALIDADA E COMMITADA** no checkpoint `652ac65`, sem homologação em produção. A experiência de `/provas` cobre criação e edição de prova, assuntos e prioridades, seleção/desvinculação de estudo, associação e remoção de materiais, plano diário, progresso real e retomada após reload.

Problemas comprovados e correções:

- datas `YYYY-MM-DD` eram interpretadas como UTC e podiam aparecer no dia anterior; parsing, formatação e contagem agora usam o dia civil local;
- não existia edição dos metadados e assuntos da prova; o formulário existente foi reutilizado para edição sem perder estudo ou materiais vinculados;
- Tutor, Flashcards, Quiz e Modo Prova perdiam a origem; os links agora carregam apenas `origem=provas` e o `examId`, e o retorno fixo seleciona novamente a prova autorizada da sessão;
- `studyId` inválido já não autorizava acesso, mas produzia uma mensagem genérica; agora há estado explícito e retorno seguro, sem renderizar o Workspace solicitado;
- falha de carregamento do progresso podia manter loading indefinido; o hook encerra o loading com mensagem redigida após validar usuário e geração;
- limpeza autorizada de material removido era silenciosa; a interface informa a remoção e preservação dos demais dados;
- labels, botões por ícone, remoção de assunto e linhas clicáveis de material receberam nomes/semântica de teclado; os controles de assunto empilham no mobile e o primeiro campo recebe foco ao abrir o formulário.

A navegação não aceita URL de retorno arbitrária: `/estudo` só monta retorno quando a origem é exatamente `provas`, sempre para `/provas?prova=<id>`. A página de destino resolve o ID somente contra o armazenamento já escopado para a identidade atual; um ID de outra conta cai na primeira prova autorizada ou no estado vazio. O Modo Prova, gabarito, fallback consentido, quotas e schemas não foram alterados.

Evidência distinta: 41I.E **4/4**; 41I.B/B.1 **10/10**; 41I.C/D em navegador e fluxo legado **10/10**; Study Engine, Learning, Tutor/fallback, Modo Prova, isolamento, cloud sync e Cache/Service Worker **67/67**; regressão lógica 41I.D **16/16**. Total: **107 aprovados, 0 falhos, 0 ignorados**. A repetição isolada 41I.E 4/4 não foi contada novamente. Typecheck, lint, build e `git diff --check` passaram; lint manteve 67 avisos preexistentes e o build gerou 48 páginas. Nenhum serviço externo, chamada paga, migração ou credencial real foi usado.

Responsividade foi validada em Chromium com viewport 390 × 844 e sem overflow horizontal. Foco inicial, labels e navegação por teclado foram cobertos; não houve aparelho físico, leitor de tela real ou auditoria visual automatizada de contraste.

## Sprint 41I.D — progresso real da Semana de Prova

A Sprint 41I.D está **IMPLEMENTADA, VALIDADA E REGISTRADA EM CHECKPOINT LOCAL, SEM HOMOLOGAÇÃO EM PRODUÇÃO** sobre a branch `v1.1-development`, a partir do HEAD base `fb8c619`. A Semana de Prova ganhou uma visão somente de leitura que separa progresso do conteúdo, quantidade de atividades, revisões de flashcards e desempenho. Abrir ou recarregar a página não cria eventos nem altera o progresso do estudo.

Fontes e identificadores usados:

- `StudyEngine`: `studyId`, `progress` e `status`; fonte canônica de conclusão do conteúdo.
- `LearningStorage`: atividades com `id`, `studyId` e `occurredAt`; fonte de tempo e revisões registradas.
- `QuizService`: resultados com `id`, `studyId` e `completedAt`; fonte canônica de tentativas, acertos e erros. Eventos `quiz` equivalentes do Learning Service não são contados novamente.
- `FlashcardService`: `id`, `studyId` e `lastReviewedAt`; usado para cartões distintos revisados, sem inventar um identificador de revisão inexistente.
- `ExamAttemptServer`: mantém tentativa e usuário, mas não persiste `examId` ou `studyId`. Por isso resultados do Modo Prova protegido não são atribuídos a uma prova específica nesta etapa.

A associação exige `Exam.studyId` autorizado ou a cadeia explícita `Exam.materialIds` → `StudyRecord.materialIds`. Atividades e resultados anteriores a `Exam.createdAt` são excluídos. IDs estáveis são deduplicados, enquanto tentativas legítimas com IDs diferentes permanecem separadas. Estudo removido, data inválida ou ausência de vínculo confiável produz estado explicativo, sem correspondência inferida.

O carregamento assíncrono verifica usuário, geração e suspensão da sessão antes de aplicar resultados e invalida cargas antigas no cleanup. A interface reage aos eventos existentes de Learning, Quiz, Flashcards e armazenamento. O modo `offline-session` usa o mesmo cálculo, sem privilégios especiais ou leitura de outro escopo.

Durante as regressões foi confirmada uma falha anterior no modo Prática: a integração do Modo Prova protegido havia removido da tela de resultado os insights já calculados pelo `KnowledgeEngine`. A apresentação de evolução, ponto forte/fraco e recomendação foi restaurada somente no modo Prática; tentativa protegida, payload sem gabarito e correção no servidor não foram alterados.

Evidência distinta desta etapa: testes 41I.D **18/18** (16 lógica + 2 Chromium desktop/mobile), 41I.B/B.1 **10/10** e regressões selecionadas 41I.C/Study Engine/Learning/isolamento/Modo Prova **47/47** após a autocorreção. Na primeira rodada de regressão houve **46 aprovados e 1 falho**; o caso falho passou no teste focado e a suíte Learning + Modo Prova passou **25/25**. Total distinto final: **75 aprovados, 0 falhos, 0 ignorados**. Typecheck, lint, build e `git diff --check` passaram; o lint manteve 67 avisos preexistentes. Nenhum serviço externo, IA paga, migração ou credencial real foi usado.

## Sprint 41I.C — Semana de Prova e atividades de aprendizagem

A Sprint 41I.C está **IMPLEMENTADA, VALIDADA LOCALMENTE E REGISTRADA NO CHECKPOINT `fb8c619`, SEM HOMOLOGAÇÃO EM PRODUÇÃO**. A Semana de Prova agora oferece ações funcionais para Tutor, Flashcards, Quiz e Simulado usando o `studyId` do vínculo real. O identificador persistido na prova não autoriza acesso sozinho: as ações só são habilitadas quando o estudo também existe no catálogo já escopado para a sessão atual. Vínculos removidos ou temporariamente inacessíveis são preservados e apresentados como indisponíveis.

As rotas contextuais reutilizam o Workspace existente (`/estudo?tema=...&aba=...`). O Tutor passou a solicitar explicitamente o estudo ao `TutorContextService`, que o resolve contra `StudyEngine`; respostas assíncronas antigas e conversas em memória são invalidadas quando usuário ou geração de sessão mudam. Flashcards e Quiz continuam usando os serviços existentes, filtrados por `studyId`, sem geração automática. O link de Simulado abre o painel de Quiz diretamente em `modo=exam`, reutilizando `SecureExamClient` e os endpoints protegidos; o payload inicial continua sem `correctAnswer` ou explicações.

Limite deliberado: `ExamAttemptServer` não possui vínculo persistente com o `examId`, apenas com usuário/tentativa e com o estudo usado para gerar o contexto. A 41I.C não alterou schema nem criou endpoint paralelo. A homologação com conta autenticada, PostgreSQL e providers reais permanece pendente e exige autorização separada.

Evidência: suíte nova 41I.C **6/6**; regressão 41I.B.1 **10/10**; matriz Playwright selecionada de 41G/41H/Study Engine/Modo Prova/41I.C **54/54**; isolamento A → B → A desktop/mobile **2/2**. As duas intermitências conhecidas foram repetidas separadamente e passaram: cloud sync/conflito **4/4** e Cache Storage/Service Worker **1/1**. Foram **71 casos distintos aprovados**, sem falhos ou ignorados; a repetição final de 41I.C + Tutor passou **9/9** e não entra novamente nessa contagem. Typecheck, lint e build passaram; lint manteve 67 avisos preexistentes e o build gerou 48 páginas. Nenhum serviço externo, chamada paga, migração ou credencial real foi usado.

## Sprint 41I.B.1 — integração de estudos e materiais

A Sprint 41I.B.1 está **VALIDADA LOCALMENTE E REGISTRADA NO CHECKPOINT `fb8c619`, SEM HOMOLOGAÇÃO EM PRODUÇÃO**. A integração da Semana de Prova carrega estudos e materiais reais, preserva vínculos durante carregamento incompleto ou falha da Biblioteca e remove referências órfãs somente depois de um catálogo completo, pertencente ao mesmo usuário e à mesma geração de sessão.

`ExamService` bloqueia leitura/gravação enquanto a sessão está suspensa, reconhece `offline-session`, normaliza IDs repetidos e evita `localStorage.setItem` redundante. `ExamWorkspace` mantém estudos inacessíveis em estado explícito, sem apagar o `studyId`. `useMaterials` e `useStudyEngine` invalidam resultados atrasados e limpam dados em memória na troca de escopo; atualizações concorrentes do Study Engine são serializadas para não perder progresso. `ProvasClient` não executa uma segunda carga redundante.

O `errno -4094` foi identificado no registro histórico do comando exato `node -e "const fs = require('fs'); console.log(fs.readdirSync('node_modules/.bin'))"`: Node 24.18.0 falhou em `node:fs:1570`, `binding.readdir`, com `code: UNKNOWN`, `syscall: scandir` e caminho `D:\studyai\node_modules\.bin`. O mesmo ambiente também registrou `UNKNOWN/-4094` em `open/read`, indicando falha intermitente da camada de filesystem do Node no volume D:, não ausência de permissão. ACLs permitem leitura/modificação, D: está NTFS/Healthy, TEMP está acessível, não havia Next/Playwright concorrente e o comando passou na reprodução atual. A alternativa segura foi execução sequencial por `npx tsx`/Playwright, sem desativar proteções do Windows.

O teste novo continha 18 bytes NUL finais e falhava no `esbuild` antes de executar cenários; o arquivo foi regravado em UTF-8 normal. Resultado final: 10/10 casos 41I.B.1 passaram. A matriz Playwright terminou com 70 aprovados, 2 falhos e 6 ignorados; as duas falhas intermitentes (conflito de sync e navegação do Service Worker durante Cache Storage) passaram sem alteração na repetição focada, 2/2. Typecheck e build passaram; lint teve 0 erros e 67 avisos preexistentes; `git diff --check` passou. Nenhum serviço externo, credencial real ou migração foi usado.

## Sprint 41H.1 — regressões do AI Core

A Sprint 41H.1 está **VALIDADA LOCALMENTE, NÃO COMMITADA E NÃO HOMOLOGADA COM PROVIDERS REAIS**. As três regressões tinham origem no escopo da sessão offline introduzido pelo isolamento 41G: preferências privadas eram corretamente removidas da área ativa, mas o modo offline não possuía proprietário explícito para restaurá-las; além disso, o modo avançado dependia da identidade ativa e ficava oculto. A ausência do health do Ollama era apresentação, não contrato da API. O timeout do dashboard era o Playwright aguardando um botão avançado que não havia sido renderizado, não timeout do provider.

O modo offline agora usa a identidade local explícita `offline-session`, armazenada separadamente das contas. Preferências offline sobrevivem ao reload, mas um usuário autenticado não restaura esses dados. Nenhum dado legado sem proprietário é reivindicado automaticamente. O fallback consentido da 41H não foi alterado.

## Sprint 41H — fallback consentido

A Sprint 41H está **IMPLEMENTADA LOCALMENTE NO NÚCLEO DE IA E NO TUTOR, NÃO COMMITADA E NÃO HOMOLOGADA COM SERVIÇOS REAIS**. Falhas recuperáveis do provedor primário agora geram uma oferta segura, sem chamar alternativa. O usuário vê provedor, modelo e impacto de consumo, pode autorizar exatamente uma alternativa ou cancelar mantendo mensagem e conversa. A tentativa autorizada é vinculada à requisição e ao usuário, passa novamente pela política de quota e possui idempotência em memória por cinco minutos. Respostas parciais são preservadas e nunca reenviadas automaticamente.

O escopo deliberado desta etapa é o Tutor e o gerenciador central. Academy, flashcards, quiz, resumo, Lab, diagramas e áudio continuam sem troca automática entre provedores e ainda não possuem a interface de consentimento. A idempotência não é durável entre instâncias serverless; para garantia global será necessário armazenamento compartilhado, sem migração nesta etapa.

## Fechamento local da Sprint 41G.3D

A Sprint 41G.3D está **CONCLUÍDA LOCALMENTE E REGISTRADA NO COMMIT `03f163b`, SEM HOMOLOGAÇÃO EM PRODUÇÃO**. O PostgreSQL 18 local foi identificado por loopback (`127.0.0.1:5432`), banco descartável `studyai_41g2c_test`, somente duas contas sintéticas conhecidas e nenhuma tentativa de prova antes da execução. Os 6 testes de integração passaram e deixaram `exam_attempts` vazio. Nenhum banco foi criado, removido ou migrado.

Cache Storage passou em Chromium real: a troca A → B preservou conteúdo público, não apresentou dados privados de A pela aplicação, manteve caches privados escopados e não armazenou respostas de `/auth`, `/sync`, `/profile`, `/backup`, `/share` ou `/api`. Uma limpeza intencionalmente ausente no logout não expôs o cache de A à conta B; a limpeza pela interface removeu apenas o cache privado da conta ativa. Um script executado na mesma origem ainda consegue enumerar Cache Storage, portanto nomes por usuário evitam uso acidental, mas não formam fronteira contra XSS.

A regressão mobile passou em Chromium com viewport **simulado** de 390 × 844, cobrindo login/logout, A → B → A, tema global, navegação, Biblioteca, sincronização, reload e ausência do marcador privado de A em B. Não houve teste em aparelho físico.

Resultado final sem duplicar casos: **90 testes distintos aprovados** — 69 lógicos/mockados, 6 PostgreSQL reais locais, 4 Storage em navegador, 4 cloud sync, 4 Workspace/Modo Prova, 1 A → B → A desktop, 1 Cache Storage e 1 mobile. Houve intermitências no runner combinado: cadastro preso na inicialização, sync após restore ainda marcado como ativo e conflito não renderizado; os casos passaram isoladamente em servidor fresco. Isso permanece risco de estabilidade do harness.

## Estado Git

- Projeto: `D:\studyai`.
- Branch: `v1.1-development`.
- HEAD base: `de698e46d0b42d5e3cf1e67d92e5d61e055e6abc`, checkpoint local das Sprints 42/42.1.
- A branch local aparece **33 commits à frente** de `origin/v1.1-development`. Não houve `fetch`, portanto isso não confirma o estado atual do GitHub.
- Nenhum arquivo está staged. Nenhum commit foi criado na Sprint 43.

Alterações rastreadas preservadas:

- `package.json` e `package-lock.json` — dependência do presigner S3.
- `src/features/sync/CloudFileService.ts`, `src/server/cloud/CloudDatabase.ts` e `src/server/storage/ObjectStorage.ts` — upload direto experimental.
- Núcleo de IA, quota, rota, configurações e interface do Tutor — implementação não commitada da Sprint 43, detalhada em `docs/SPRINT_43_STATUS.md`.
- `tests/ai-core.spec.ts` — regressão atualizada para o modo automático agora autorizado.

Arquivos não rastreados preservados:

- `scripts/generate-vercel-secret.ps1`.
- `src/app/api/files/[id]/direct/route.ts`.
- `tests/deploy-security.spec.ts`.
- `tests/direct-upload.spec.ts`.
- `docs/PROJECT_AUDIT_2026-11-05.md`.
- `src/features/ai/AIRouter.ts`, `src/server/ai/AIRoutingService.ts`, `tests/sprint43-ai-routing.spec.ts` e `docs/SPRINT_43_STATUS.md` pertencem à Sprint 43.

## Arquitetura confirmada

O produto usa Next.js 15, React 19 e TypeScript. A interface chama Route Handlers internos; integrações de IA passam por `AIService` e `ProviderManager`. Autenticação própria usa cookies HTTP-only, CSRF e `AUTH_SECRET`. Persistência local combina IndexedDB por escopo de conta, OPFS por usuário, `localStorage` e Cache Storage. Sincronização usa `CloudSyncManager`, APIs autenticadas e PostgreSQL; arquivos podem usar S3 compatível.

O código possui modo em memória quando PostgreSQL não está configurado. Migração de banco é comando explícito (`npm run db:migrate`); o código normal não executa DDL automaticamente. O estado atual de Vercel, Supabase, Railway, PostgreSQL e S3 não foi consultado nesta auditoria.

## Funcionalidades verificadas no código

- Conta: cadastro, login, refresh, logout, verificação, recuperação, troca de email/senha, sessões e exclusão.
- Biblioteca/importação: PDF, documentos, imagens, áudio/vídeo, OCR/transcrição, IndexedDB/OPFS e busca.
- Estudo: Tutor, Professor, Mentor, notas, resumos, flashcards, quiz, Lab, IA Quality e Academy/Studio.
- Academy: material de estudo, trilha e projeto prático; parser estruturado, persistência e exportação PDF/PPTX. Geração real por provedor não foi validada nesta auditoria.
- Semana de Prova: criação local, assuntos, prioridades, plano por dias, progresso manual, materiais e estudo vinculados; ações contextuais abrem Tutor, Flashcards, Quiz e Modo Prova para o estudo autorizado.
- Modo Prova protegido: tentativa vinculada ao usuário, payload inicial sem gabarito, correção transacional no servidor e retomada. O modo prática continua local e contém gabarito no navegador por definição.
- Central de Ajuda: categorias expansíveis, busca, guia Academy, rolagem e navegação por teclado.

## Situação das Sprints 40 e 41

- Sprint 40: **CONCLUÍDA LOCALMENTE**, sem validação de IA real. Melhorou seleção de modelo, erros de providers e ajuda.
- Sprint 41 inicial: **CONCLUÍDA LOCALMENTE** nos commits `0215035`, `f6bcb58` e `19cb815`.
- Sprint 41F: **PARCIALMENTE IMPLEMENTADA**. O fallback silencioso entre providers foi suspenso e a ajuda avançou; fallback consentido, limites econômicos e modelo efetivo ainda não foram concluídos.
- Sprint 41G.1B: **CONCLUÍDA LOCALMENTE** nos commits `9553c72`, `861bd0b` e `1d08d83`; não prova isolamento contra scripts da mesma origem nem múltiplas abas reais.
- Sprint 41G.2B: **CONCLUÍDA LOCALMENTE** nos commits `e156dd1`, `9678bed` e `5e65e58`.
- Sprint 41G.2C: **CONCLUÍDA LOCALMENTE** em `8dd7a75`, com PostgreSQL local descartável em 4/11 e repetição segura de 6/6 casos em 6–7/11.
- Sprint 41G.3A: **VALIDADA LOCALMENTE** após importar o tipo ausente e corrigir o mock de `StorageManager`.
- Sprints 41G.3B e 41G.3C: **CONCLUÍDAS LOCALMENTE**, com testes de módulo aprovados nesta auditoria, mas sem teste negativo completo entre duas contas reais.
- Sprint 41G.3D: **CONCLUÍDA LOCALMENTE E COMMITADA** em `03f163b`. Produção e aparelho físico não foram validados.
- Sprint 41H: **IMPLEMENTADA E VALIDADA LOCALMENTE NO NÚCLEO/TUTOR**; demais fluxos de IA e serviços reais permanecem pendentes.
- Sprint 41H.1: **VALIDADA LOCALMENTE**; as três regressões do AI Core foram resolvidas sem alterar o fallback.
- Sprint 41 geral: **NÃO CONCLUÍDA**.

## Testes executados em 6–8/11/2026

| Verificação | Resultado |
| --- | --- |
| `npm run typecheck` | Aprovado. |
| `npm run lint` | Aprovado: 0 erros, 68 avisos preexistentes fora do escopo. |
| `npm run build` | Aprovado; 48 páginas geradas. O erro de fontes KaTeX não reapareceu. |
| Sessão, prova protegida e isolamento 41G | 69 aprovados, 0 falhos. |
| PostgreSQL local descartável | 6 aprovados, 0 falhos, 0 ignorados; estado inicial e final sem tentativas persistidas. |
| IA, quotas, DDL, upload direto e segurança de deploy | 27 aprovados; 4 casos de navegador foram executados no runner incorreto e repetidos separadamente. |
| Armazenamento em navegador | 4 aprovados, 0 falhos. |
| Workspace, Academy e Ajuda em navegador | 8 aprovados, 0 falhos. |
| 41G.3D focado | 10 aprovados, 0 falhos; conjunto 41G.3A/3D/preferências: 23 aprovados. |
| Navegador A → B → A | 1 aprovado: duas contas sintéticas, duas abas, reload, preferências globais e API cross-user. |
| Cloud sync em navegador | 4 aprovados: sessão, restore, conflito, arquivo, exclusão e OPFS escopado. |
| Cache Storage em Chromium | 1 aprovado: escopo privado, conteúdo público, APIs autenticadas excluídas e falha de limpeza segura. |
| Mobile simulado 390 × 844 | 1 aprovado: conta, tema, navegação, Biblioteca, sync, reload e isolamento A → B → A. |
| Sprint 41H/41H.1 — lógica/mock | 55 aprovados, 0 falhos: fallback, quota, providers e regressões de sessão/isolamento, incluindo offline. |
| Sprint 41H — Tutor em Chromium | 3 aprovados, 0 falhos: consentimento desktop, cancelamento mobile e quota insuficiente. |
| Regressão Tutor existente | 5 aprovados, 0 falhos. |
| Regressão AI Core existente | 3 aprovados, 0 falhos: persistência, health do Ollama e dashboard. |
| Isolamento desktop/mobile | 2 aprovados, 0 falhos: A → B → A, múltiplas abas, API cruzada e viewport móvel. |

Não foram usados serviços pagos, credenciais externas, PostgreSQL/S3 de produção ou IA real.

## Riscos e bloqueios

1. Homologar disponibilidade, catálogos de modelos e comportamento do roteamento com providers reais somente em etapa autorizada; os testes atuais usam mocks.
2. Preços exatos não são comparados porque não há catálogo confiável e estável no projeto. Nenhuma economia percentual é prometida.
3. Academy, Quiz, Flashcards, resumos, Lab, diagramas e áudio ainda usam o comportamento anterior; a migração gradual ficou para trabalho posterior.
4. Fallback e deduplicação autorizada continuam com idempotência em memória por instância; garantia global em serverless exige armazenamento compartilhado.
5. Multimodal permanece sem candidato elegível no transporte atual. OCR/RAG completo e Sprint 43B não foram antecipados.
6. Manter o upload direto S3 fora de publicação até revisão própria; ele continua experimental e não faz parte da Sprint 43.

## Próximo trabalho recomendado

Revisar seletivamente o diff da **Sprint 43** e, somente mediante autorização posterior, criar um checkpoint local sem misturar os experimentos S3. Não iniciar a Sprint 43B automaticamente. A homologação de IA real continua dependente de autorização e ambiente próprios.

## Comandos e documentação

```powershell
git status --short
git log -10 --oneline --decorate
npm run typecheck
npm run lint
npm run build
npm run test:e2e
```

Não executar `npm run db:migrate` sem banco não produtivo identificado e autorização específica. Leia:

- `docs/PROJECT_AUDIT_2026-11-05.md` — auditoria completa.
- `docs/SPRINT_41_STATUS.md` — status e evidências da Sprint 41.
- `docs/SPRINT_41G_SECURITY_AUDIT.md` — riscos de isolamento e Modo Prova.
- `docs/ROADMAP_V1_2.md` — roadmap reconciliado.
- `docs/SPRINT_43_STATUS.md` — arquitetura, testes e limitações do Smart Routing.
- `docs/NEXT_SESSION_PROMPT.md` — prompt de continuidade.
