# Implantação no Render

O Blueprint cria um serviço web Docker no plano gratuito, na região Oregon, com a demonstração habilitada. O Render usa `/healthz` para verificar a disponibilidade e fornece a URL HTTPS pública pela variável `RENDER_EXTERNAL_URL`. Para usar um domínio próprio, configure-o no Render e defina `APP_ORIGIN` com a origem HTTPS desse domínio.

A demonstração em `/demo` inclui painéis fictícios de empresa e superadministrador. Use apenas dados fictícios, pois o plano gratuito pode descartar a base SQLite em um reinício ou novo deploy. Arquivos de banco, convites e dados privados do Work ficam fora do código versionado. Para uso comercial, configure armazenamento persistente e conclua as etapas de segurança e produção no [status da entrega](entrega.md).

## Primeiro acesso administrativo com armazenamento persistente

Em um banco recém-criado, o operador pode gerar localmente um token aleatório de 32 bytes codificado em base64url e seu SHA-256 hexadecimal. Configure `BOOTSTRAP_ADMIN_INVITE` no Environment do serviço como `email:sha256` e implante com essa configuração. Conserve o token original exclusivamente para compor o link privado `https://<host>/ativar/<token>`. O convite expira 48 horas após a inicialização, aceita um uso e é criado apenas quando o banco ainda não tem superadministrador. Depois da ativação, remova a variável do serviço.

Para recuperar um convite ou provisionar outro superadministrador, use a shell da instância ativa com acesso ao disco:

```bash
npm run provision -- admin@example.test "Administrador" /tmp/orlevet-convite.txt
```

Entregue ao titular o conteúdo do arquivo por um canal privado e remova-o da shell após a entrega.

## Verificação

Confirme o deploy como `live` no Render e teste `/healthz`, `/login` e `/demo` pelo endereço HTTPS exibido. Em um ambiente persistente, depois de ativar o convite, verifique se a conta abre o painel de empresas.
