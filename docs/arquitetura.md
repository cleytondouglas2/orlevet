# Arquitetura e operação

O servidor HTTP Node.js entrega páginas HTML renderizadas no servidor. O navegador executa a busca local de páginas, alterna tema, adapta a navegação e converte imagens para upload. SQLite em modo WAL atende ao desenvolvimento local. O serviço em produção conecta a um PostgreSQL dedicado com TLS e valida a versão do esquema antes de iniciar. As migrations SQL ficam versionadas no repositório.

## Modelo de dados

- **Identidade e empresas**. Usuários, membresias, profissionais com CRMV, convites, sessões e registros de auditoria.
- **Marca e publicação**. Rascunho, revisão e cópia aprovada dos dados públicos e da logomarca.
- **Operação veterinária**. Tutores, pacientes, transferências, agenda, registros clínicos finalizados e complementações.
- **Comércio**. Produtos, movimentações de estoque, vendas, lançamentos de caixa e chaves de idempotência.

A autorização combina perfil, associação à empresa e escopo de cada consulta. Chaves estrangeiras compostas evitam referências cruzadas de pacientes, tutores, estoque e vendas. Registros encerrados e complementações têm proteção de escrita no banco. Vendas, saldo de produto, caixa e auditoria são atualizados na mesma transação. Código de pagamento descreve um recebimento já confirmado fora da plataforma.

## Configuração do servidor

| Variável | Finalidade |
| --- | --- |
| `PORT` | Porta HTTP, padrão 3000 |
| `APP_ORIGIN` | Origem HTTPS pública, indispensável atrás de um proxy |
| `DATABASE_PATH` | Arquivo da base privada |
| `ENABLE_DEMO` | Habilita a demonstração quando igual a 1 |
| `DEMO_DATABASE_PATH` | Arquivo da base fictícia, independente da base privada |
| `ALLOW_LOOPBACK` | Aceita origem localhost nos testes e na verificação da prévia |

### Contêiner e implantação

```bash
docker build -t orlevet .
docker volume create orlevet-data
docker run --rm --name orlevet -p 127.0.0.1:3000:3000 \
  -e APP_ORIGIN=https://app.seudominio.example \
  -v orlevet-data:/app/data orlevet
```

Use domínio e proxy TLS sob sua gestão para homologação. Para rodar com SQLite local, use disco persistente e um único servidor gravando nele. A [implantação no Render](render.md) utiliza PostgreSQL. `/healthz` verifica a aplicação e o banco. MFA, recuperação de conta, backups automatizados e monitoramento externo estão entre as etapas de produção comercial.

### Backup e restauração

Use o mecanismo de backup online do SQLite ou uma ferramenta que crie um snapshot consistente. Se copiar o arquivo diretamente, desligue o serviço de forma controlada e confirme o checkpoint antes da cópia. Não copie apenas o arquivo principal de uma base WAL ativa. Criptografe a cópia, preserve o controle de acesso e verifique `PRAGMA integrity_check` em uma restauração isolada.

A CI está definida em `.github/workflows/ci.yml`. O repositório remoto precisa aceitar a publicação para dispará-la. A suíte atual cobre os fluxos críticos de autorização, isolamento, marca, agenda, registros clínicos, transferências e comércio.
