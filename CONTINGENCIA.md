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
