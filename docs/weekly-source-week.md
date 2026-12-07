# Semana da programação

A semana é indicada por um texto literal na célula A1 da aba Programadas Instrumentação de cada área. Ex.: `Semana: 30/11/2026` (segunda-feira). Ao terminar de substituir/conferir as duas abas da nova programação, escrever `Semana: 07/12/2026` em A1 por último. Não usar fórmula TODAY/HOJE nem mudar a célula enquanto ainda estiver importando. A1 está vazia nas abas programadas BV/DW no momento da inspeção. Confirmar a mesma posição em novas áreas.

O aplicativo só avança após duas leituras consistentes, com pelo menos 30 segundos de intervalo, sob a trava compartilhada, sem envios pendentes ou conflitos da semana anterior e com histórico anterior salvo. Alterações de horas, equipe, status ou justificativas não mudam a semana. Durante a espera, a semana anterior é consultável e novas escritas ficam suspensas. O sistema nunca limpa a planilha. Áreas novas seguem a regra de período sem receber permissões de escrita adicionais.

A migração deve ser validada em ambiente de teste, especialmente a interação com automações e arquivos gerenciais. Não preencher A1 nem alterar dados reais até a equipe concluir a atualização da programação.