# Auditoria das worktrees — EX-2B

Estado observado antes da implementação em 4 de dezembro de 2026. A base de comparação é `origin/v1.3-development` em `4c13000a5b8b97b417bbebe50ce4d65912d2c98f`.

| Worktree | Classificação | Evidência |
|---|---|---|
| `D:/studyai` | Preservar obrigatoriamente | Branch local atrasada e 15 alterações rastreadas ou não rastreadas, incluindo Tutor e configurações. |
| `D:/studyai-ex2b` | Manter | Branch ativa e commit exclusivo `907b0be`, ainda não integrado. |
| `D:/studyai-ex1-ai` | Pode arquivar/remover após autorização | HEAD `26c3920` incluído na base, working tree limpo. |
| `D:/studyai-ex1-backend` | Pode arquivar/remover após autorização | HEAD `562986a` incluído na base, working tree limpo. |
| `D:/studyai-ex1-frontend` | Pode arquivar/remover após autorização | HEAD `9d22904` incluído na base, working tree limpo. |
| `D:/studyai-ex1-import` | Pode arquivar/remover após autorização | HEAD `5b6e2ce` incluído na base, working tree limpo. |
| `D:/studyai-ex1-integration` | Pode arquivar/remover após autorização | HEAD `c08b795` incluído na base, working tree limpo. |
| `D:/studyai-ex1-publish` | Pode arquivar/remover após autorização | HEAD `452983b` incluído na base, working tree limpo. |
| `D:/studyai-ex2` | Pode arquivar/remover após autorização | HEAD `cb40cbc` incluído na base, working tree limpo. |
| `D:/studyai-integration` | Pode arquivar/remover após autorização | HEAD `bc1847f` incluído na base, working tree limpo. |
| `D:/studyai-mm2` | Pode arquivar/remover após autorização | HEAD `58cb19f` incluído na base, working tree limpo. |

A classificação não autoriza exclusão. Os diretórios podem conter artefatos ignorados pelo Git e dependências compartilhadas. `D:/studyai-ex2b/node_modules` foi copiado para a própria worktree após comparação dos lockfiles. Next, Playwright, PostgreSQL e TypeScript foram resolvidos pelo caminho local. A remoção futura de `D:/studyai-ex2` continua sujeita à autorização e à verificação de outros artefatos. Backups e bancos em `%TEMP%`, incluindo `studyai-homolog-3013-backup-pre-ex1e`, permanecem preservados. Processos e portas devem ser novamente conferidos imediatamente antes de qualquer ação futura.
