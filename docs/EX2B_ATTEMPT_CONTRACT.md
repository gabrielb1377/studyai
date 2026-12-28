# EX-2B — Contratos iniciais e decisões de domínio

Base de trabalho: merge EX-2A `4c13000a5b8b97b417bbebe50ce4d65912d2c98f`.

## Reaproveitamento

- A aplicação e o vínculo de participante da EX-2A autorizam o acesso.
- A prova e as questões utilizam as versões imutáveis publicadas na EX-1E e a projeção pública `projectQuestion`.
- `ExamAttemptServer` permanece responsável pelo fluxo legado, cujo formato de questão não cobre os dez tipos do Exam Studio.
- Autenticação, sessão ativa, CSRF, limites de requisição e transações PostgreSQL devem usar os mecanismos existentes.

## Contrato da tentativa

O contrato `ex2b.v1` define estados, recibo, revisão e respostas por item. Os identificadores de opções, itens e versões devem ser verificados no servidor contra o snapshot publicado. A validação compartilhada de respostas utiliza apenas campos públicos.

## Políticas implementadas e limites de validação

- O servidor determina o início e o prazo. O prazo é persistido e permanece independente do relógio do navegador. Com entrada tardia bloqueada, uma confirmação antes da abertura reserva a tentativa; questões e anexos só são entregues a partir do horário de início no servidor.
- O prazo não é estendido por pausa da aplicação. Enquanto pausada, iniciar e gravar respostas ficam indisponíveis. Ao retomar, o prazo original continua válido.
- O encerramento da aplicação finaliza tentativas em andamento como expiradas na próxima operação autorizada. A revogação impede acesso e gravação.
- Uma submissão manual é terminal e idempotente. A expiração mantém somente respostas confirmadas no servidor e é consolidada na próxima operação autorizada; não há processo de expiração em segundo plano.
- Conflitos de revisão devem retornar 409 e preservar a versão persistida e a edição ainda presente no cliente.
- Respostas ainda não confirmadas permanecem apenas na memória da tela e são preservadas para retry durante falha de rede. Encerrar a página antes da confirmação pode perdê-las; há aviso de navegação quando aplicável. Não persistimos rascunhos privados no dispositivo.
- A sessão única é vinculada à família de sessão, que permanece estável durante renovação do token. Na janela de reconexão o cliente mantém atividade periódica; suspensão do navegador e falhas de rede podem impedir essa atividade.

Os testes locais e a CI devem ser conferidos no handoff do checkpoint. Estes contratos não representam homologação de produção da EX-2B.
