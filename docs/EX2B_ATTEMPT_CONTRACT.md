# EX-2B — Contratos iniciais e decisões de domínio

Base de trabalho: merge EX-2A `4c13000a5b8b97b417bbebe50ce4d65912d2c98f`.

## Reaproveitamento

- A aplicação e o vínculo de participante da EX-2A autorizam o acesso.
- A prova e as questões utilizam as versões imutáveis publicadas na EX-1E e a projeção pública `projectQuestion`.
- `ExamAttemptServer` permanece responsável pelo fluxo legado, cujo formato de questão não cobre os dez tipos do Exam Studio.
- Autenticação, sessão ativa, CSRF, limites de requisição e transações PostgreSQL devem usar os mecanismos existentes.

## Contrato da tentativa

O contrato `ex2b.v1` define estados, recibo, revisão e respostas por item. Os identificadores de opções, itens e versões devem ser verificados no servidor contra o snapshot publicado. A validação compartilhada de respostas utiliza apenas campos públicos.

## Políticas propostas para implementação e validação

- O servidor determina o início e o prazo. O prazo é persistido e permanece independente do relógio do navegador.
- O prazo não é estendido por pausa da aplicação. Enquanto pausada, iniciar e gravar respostas ficam indisponíveis. Ao retomar, o prazo original continua válido.
- O encerramento da aplicação finaliza tentativas em andamento como expiradas na próxima operação autorizada. A revogação impede acesso e gravação.
- Uma submissão manual é terminal e idempotente. A expiração mantém somente respostas confirmadas no servidor.
- Conflitos de revisão devem retornar 409 e preservar a versão persistida e a edição ainda presente no cliente.
- Não armazenar respostas privadas em armazenamento local até existir política e testes de isolamento adequados.

Essas políticas ainda precisam de implementação e testes de integração. Não representam homologação da EX-2B.
