# Implantação no Render

O Blueprint executa a aplicação Docker no Render gratuito, na região Oregon, com a demonstração desativada. O Render usa `/healthz` para verificar o servidor e a conexão com o banco. A variável `RENDER_EXTERNAL_URL` fornece a URL pública. Se usar domínio próprio, defina `APP_ORIGIN` com a origem HTTPS correspondente.

O banco operacional roda em um projeto PostgreSQL separado. A migration em `supabase/migrations` cria o esquema privado `orlevet` e a conta técnica `orlevet_app` com permissões de aplicação. Habilite o login dessa conta com senha própria e configure a URL do pooler de sessão no segredo `DATABASE_URL` do Render. Configure `DATABASE_TLS_CA` com o conteúdo PEM da autoridade certificadora disponibilizada pelo Supabase para que o aplicativo possa verificar o certificado TLS do banco. `REQUIRE_PERSISTENT_DATABASE=1` impede que o serviço em produção inicie com o banco local SQLite. O SQLite continua disponível para desenvolvimento e testes locais.

Os planos gratuitos podem suspender serviços inativos e têm limites de armazenamento e tráfego. Arquivos de banco, convites e dados privados ficam fora do código versionado. As etapas restantes de segurança e produção estão no [status da entrega](entrega.md).

## Primeiro acesso administrativo com armazenamento persistente

Em um banco recém-criado, o operador pode gerar localmente um token aleatório de 32 bytes codificado em base64url e seu SHA-256 hexadecimal. Configure `BOOTSTRAP_ADMIN_INVITE` no Environment do serviço como `email:sha256` e implante com essa configuração. Conserve o token original exclusivamente para compor o link privado `https://<host>/ativar/<token>`. O convite expira 48 horas após a inicialização, aceita um uso e é criado apenas quando o banco ainda não tem superadministrador. Depois da ativação, remova a variável do serviço.

Para recuperar um convite ou provisionar outro superadministrador, execute o comando em um ambiente protegido com `DATABASE_URL` e `APP_ORIGIN` configuradas:

```bash
npm run provision -- admin@example.test "Administrador" /tmp/orlevet-convite.txt
```

Entregue ao titular o conteúdo do arquivo por um canal privado e remova-o da shell após a entrega.

## Verificação

Confirme o deploy como `live` no Render. `/healthz` e `/login` devem responder, e `/demo` deve retornar HTTP 404. Em um ambiente persistente, depois de ativar o convite, verifique se a conta abre o painel de empresas.

## Credenciais fiscais

Defina `FISCAL_ENCRYPTION_KEY` como 32 bytes aleatórios, codificados em base64url, no ambiente do Render. Preserve essa chave no gerenciamento de segredos para manter acesso aos certificados e credenciais cifradas no banco. O administrador configura cada emitente e o certificado A1 na Central Fiscal. A aplicação usa TLS mútuo para se conectar ao autorizador da UF, conforme o modelo e o ambiente. O e-CNPJ A1 e os segredos fiscais são armazenados criptografados. Valide a conectividade e a autorização de cada modelo com certificado e credenciamento reais em homologação.
