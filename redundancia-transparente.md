# Redundância transparente: Vercel + Render

## Critério de aceitação
Um único endereço HTTPS independente dos dois servidores. Sem redirecionamento para vercel.app/onrender.com durante a operação. Mesma sessão, mesmo IndexedDB/localStorage e mesma fila de sincronização, mesmo após falha total do servidor primário.

## Arquitetura
- Ingresso independente (por exemplo, serviço edge com proxy reverso e health checks). Não hospedar o único ingresso na Vercel nem no Render.
- Vercel primária, Render secundário. O ingresso seleciona apenas servidores com health check operacional: banco, Drive, planilha, versão de API e compatibilidade.
- Supabase e Google Drive/Sheets continuam como fontes compartilhadas. Nenhuma duplicação de banco ou troca da conta proprietária.
- Ambos os servidores precisam aceitar o endereço HTTPS estável como origem pública e usar o mesmo cliente OAuth e chave compatível de sessão pessoal. O callback OAuth é do endereço estável, autorizado no Google Cloud. Não expor tokens ao ingresso em logs; nunca transportar refresh tokens por URL.
- Cookies de sessão permanecem HttpOnly, Secure e host-only. Validar autorização de cada membro. Não usar a credencial do administrador como sessão dos técnicos.
- A mesma origem mantém IndexedDB, localStorage e service worker. Os dados já existentes nos dois domínios antigos exigem migração/sincronização verificada; nunca apagar armazenamento local nem tratar diferença de contagem como exclusão.
- Os dois servidores devem publicar o mesmo commit funcional e esquema. Health check e configuração do servidor distinguem a função de primário/secundário da origem pública.
- Agendador único com lease/fencing no banco. Nenhum cron duplicado. Não habilitar dois escritores de jobs sem coordenação.

## Comportamento de falha
- Seleção do servidor antes do envio. GET/HEAD comprovadamente sem efeitos colaterais podem ser repetidos em contingência.
- POST/PATCH/DELETE não podem ser repetidos cegamente após timeout: pode ter havido commit. Preservar fila local e usar chaves de idempotência/reconciliação para confirmar antes de reenviar.
- Não substituir dados mais novos por snapshot antigo. Respeitar versões e tombstones; manter a política de conflitos já existente.
- Durante indisponibilidade de ambos, manter edição offline e sincronização posterior. Sem logout automático por erro de transporte.
- Retorno ao primário somente após vários checks saudáveis e compatibilidade da versão. Não prometer ausência absoluta de latência ou falhas.

## Gate antes de produção
1. Provisionar endereço/ingresso independente e configurar origem pública + callback autorizado; acesso ao provedor de ingresso necessário.
2. Validar igualdade do cliente OAuth, compatibilidade de criptografia e renovação de sessão nos dois hosts sem expor segredos.
3. Verificar sincronização de registros por identificador e revisão, incluindo a diferença observada de 52 vs 20 pontos; não presumir que os conjuntos são iguais.
4. Testar login, edição, fotos, lançamento de horas, recuperação offline, failover e retorno, inclusive falha do primário durante uma escrita.
5. Validar que nenhum usuário perde sessão ou registros locais; publicar progressivamente e permitir rollback.
6. Vercel precisa voltar a responder para validar failover/retorno real.

O módulo session-handoff.mjs desta branch é uma alternativa experimental para transferência entre origens enquanto a origem emissora está acessível. Não atende à falha total da origem e não deve ser ativado como substituto de um ingresso único. Não foi integrado à produção.
