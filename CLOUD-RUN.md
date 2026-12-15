# Google Cloud Run — contingência (teste isolado)

Branch: infra/render-contingencia. Este contêiner usa o mesmo servidor de prévia do Render. Não ativa APIs operacionais, não lê dados de produção e não contém credenciais. Não utilizar para lançamentos reais.

## Implantação pelo console
1. No projeto Google Cloud autorizado pela empresa, habilite o faturamento e Cloud Run/Cloud Build/Artifact Registry conforme as instruções do console.
2. Em Cloud Run, crie um serviço por implantação contínua de um repositório GitHub, escolhendo este repositório e a branch infra/render-contingencia. Selecione Dockerfile.
3. Nome sugerido: vistoria-tecnica-contingencia. Porta 8080, cobrança por requisição, instâncias mínimas 0, máximas 1 inicialmente, memória 512 MiB e CPU 1. Revise custos e permissões antes de confirmar.
4. Para a prévia, mantenha acesso autenticado sempre que possível. Acesse /healthz e confirme mode=migration-preview, cloud=false.
5. Não configure credenciais reais nesta prévia.

## Pendências antes da produção
- Adaptador HTTP das APIs existentes, com testes de autenticação e escrita.
- Configurar credenciais autorizadas no Secret Manager (não no GitHub).
- Um domínio canônico estável e autorização OAuth para a origem/callback; não usar domínios distintos como substitutos transparentes do IndexedDB.
- Testes de sincronização, idempotência de gravações, recuperação local e failover; apenas um agendador ativo para operações periódicas.
- Verificar autorização da empresa, termos dos provedores e custos. A franquia gratuita não é um teto de gasto.
- Não desativar nem excluir a Vercel ou o Render para implantar esta prévia.

Referências: https://docs.cloud.google.com/run/docs/continuous-deployment e https://cloud.google.com/run/pricing
