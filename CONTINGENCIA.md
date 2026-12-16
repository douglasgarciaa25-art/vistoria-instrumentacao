# Hospedagem redundante — Vistoria Técnica

Prioridade de produção: Vercel primária, Render secundário; Google Cloud e Koyeb como alternativas adicionais após homologação. O gateway deve selecionar apenas origens cuja prontidão de produção foi validada, sem repetir gravações automaticamente. Retorno à Vercel após recuperação depende de prontidão confirmada.

Branch de teste: infra/render-contingencia. Não alterar a base de produção nem usar os testes para registrar dados reais.

## Render
Serviço existente: vistoria-tecnica-contingencia. Node 22, npm ci, node render-preview.mjs, /healthz. Não criar um segundo serviço por engano.

## Google Cloud Run
Usar Dockerfile da raiz e as instruções CLOUD-RUN.md, somente em projeto autorizado e após revisão de faturamento.

## Koyeb
Criar Web Service via GitHub, repositório douglasgarciaa25-art/vistoria-instrumentacao, branch infra/render-contingencia, builder Dockerfile, porta HTTP 8080, variável PORT=8080, health check /healthz. A instância free é apenas para testes.

## Cloudflare Workers
Importar a branch e usar wrangler.jsonc. Deploy command: npx wrangler deploy. O gateway inicia desabilitado. Não ativar PRODUCTION_ENABLED antes de homologar todos os serviços, domínio canônico e OAuth. Configurar GCP_ORIGIN e KOYEB_ORIGIN somente com os endereços confirmados. A checagem /healthz exige readiness de produção, não apenas HTTP 200. Não repetir automaticamente gravações com resultado ambíguo.

## Cloudflare Pages
Git integration, branch infra/render-contingencia, build command node cloudflare/build-pages.mjs, output dist-contingencia. Publica somente uma página de aviso e acesso ao teste, sem dados nem API.

## Vercel
Manter o projeto original. Resolver a restrição com o provedor e escolher plano compatível com uso profissional antes da reativação. Não usar projetos duplicados para contornar bloqueio.

## Antes de operação real
- Confirmar autorização corporativa e regras/custos de cada provedor.
- Portar APIs Vercel para servidor Node, validar autenticação, limites de upload, autorização, streaming e rotas.
- Credenciais via mecanismos privados dos provedores; não inserir em arquivos Git.
- Homologar banco e Drive compartilhados, sem duplicar agendas periódicas.
- Um domínio canônico para manter IndexedDB, sessões e OAuth na mesma origem. O domínio antigo exige recuperação/exportação dos dados locais ainda não sincronizados.
- Testar failover, idempotência, versões compatíveis e recuperação. A disponibilidade do Supabase e Drive é uma dependência comum.
- Manter ambientes de teste isolados até aprovação.


## Barreira de aprovação de revisão (ativação controlada)

Os endpoints de saúde informam a revisão Git do build, obtida da variável de sistema da hospedagem (RENDER_GIT_COMMIT ou VERCEL_GIT_COMMIT_SHA). Se a variável estiver ausente ou inválida, a revisão é nula.

Antes de definir APPROVED_RELEASES no Worker, confirme as revisões reais das duas hospedagens, CI das duas, compatibilidade funcional e de esquema, origem OAuth, mesma base central e pastas/planilha, sessão, permissões, filas offline e testes sintéticos de troca nos dois sentidos. Configure APPROVED_RELEASES como objeto JSON com os provedores aprovados e os SHAs completos de 40 caracteres das revisões validadas. Durante indisponibilidade da Vercel, pode constar apenas o Render ativo validado; acrescente a Vercel após sua homologação. Railway não pode assumir quando não estiver explicitamente aprovada. A configuração é uma aprovação operacional da dupla de versões, não prova automática de equivalência de dados.

Não habilite a configuração em produção antes de confirmar a revisão do Render ativo pelo endpoint de saúde e de obter acesso autorizado ao Worker. Enquanto ausente, o gateway mantém seu comportamento atual (sem garantia de paridade). Configuração presente e inválida, revisão ausente, não aprovada ou diferente são rejeitadas; não reencaminhar gravações ambíguas. Alterar os pins somente depois de validar a nova release, planejar transição e confirmar que ao menos o servidor ativo permanece elegível. Não executar deploys repetidos ou mudar o plano para contornar limites.
