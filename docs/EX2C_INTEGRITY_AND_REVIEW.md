# EX-2C — Integridade e revisão humana

Os eventos `fullscreen_enter`, `fullscreen_exit`, `focus_lost` e `visibility_hidden` são declarações do navegador, não prova de irregularidade. O servidor valida a sessão, o vínculo do participante e a janela da tentativa e limita o volume. A data informada pelo cliente não substitui o registro de tempo do servidor.

A tentativa mostra seu identificador e o do participante; o ingresso em tela cheia depende de uma ação explícita. Esses mecanismos não bloqueiam capturas de tela nem identificam com confiabilidade aplicativos externos ou autoria por IA. O envio dos sinais é best-effort, e falhas são informadas sem interromper a prova.

O organizador autorizado pode consultar sinais e pareceres e registrar uma justificativa. A invalidação exige decisão humana; preserva as respostas e o horário de envio. As trilhas bloqueiam alteração ou exclusão direta, mas são removidas em cascata quando dados de conta ou tentativa são excluídos. Uma decisão posterior não reativa automaticamente tentativa invalidada.

A migration `0010_ex2c_integrity_and_review.sql` integra o schema oficial. Sua reversão é destinada exclusivamente a banco descartável e apaga as trilhas; ela não restaura automaticamente a antiga restrição de estado, pois uma tentativa invalidada pode conservar horário de envio.

Limitações: consulta limitada às 100 tentativas mais recentes; acesso e eventos dependem de PostgreSQL e da sessão autorizada. Testes em leitor de tela e aparelhos físicos não foram executados. A proteção contra exclusão por administradores do banco não é oferecida.
