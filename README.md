# Orlevet

Plataforma multiempresa de gestão veterinária e pet shop. Esta entrega cobre a fundação e os primeiros fluxos operacionais. O projeto pode ser executado no Work com dados persistentes e uma base separada de demonstração.

## Executar

Requer Node.js 24. O projeto usa os módulos HTTP, criptográficos e SQLite do Node, sem dependências npm externas.

```bash
mkdir -p data
npm run provision -- admin@example.test "Administrador" data/convite.txt
ENABLE_DEMO=1 npm start
```

Abra `http://localhost:3000`. Use o link individual de `data/convite.txt` para definir a senha. A demonstração fica em `/demo` e usa outro banco. Os convites do ambiente privado expiram em 48 horas e têm uso único. Compartilhe cada convite apenas com o destinatário.

```bash
npm test
```

Os testes levantam um servidor temporário e usam bancos isolados em memória. A prévia privada do Work tem configuração própria de origem HTTPS. `/healthz` verifica conectividade com o banco e disponibilidade da aplicação.

- [Guia de uso](docs/uso.md)
- [Arquitetura e operação](docs/arquitetura.md)
- [Implantação no Render](docs/render.md)
- [Situação das fases e dependências](docs/entrega.md)
- [Identidade visual e consulta do nome](docs/marca.md)

## Áudio do Tico

A voz do personagem foi sintetizada localmente em português brasileiro com Chatterbox Multilingual, usando a fala de um cachorro de animação como referência de timbre. O site distribui as falas geradas e os efeitos sonoros licenciados. [Modelo Chatterbox Multilingual](https://huggingface.co/onnx-community/chatterbox-multilingual-ONNX)

Os efeitos sonoros usam trechos editados de gravações sob licença CC0.

- Latidos gravados por yunjish. [Pomeranian Small Dog Barking](https://freesound.org/people/yunjish/sounds/608732/)
- Ofegadas gravadas por qubodup. [Dog Panting Loop](https://freesound.org/people/qubodup/sounds/827433/)

### Cadastro público, planos e Pix

A página pública disponibiliza os planos Pet Shop, Clínica Veterinária e Completo. Em `/cadastro`, o responsável cria o espaço e começa um teste de 7 dias do plano escolhido. A autorização é verificada no servidor. Ao terminar o período, a operação é suspensa e os proprietários são direcionados à tela **Assinatura**. Tutores vinculados mantêm acesso aos cartões de vacinação já disponibilizados. Empresas cadastradas pelo fluxo administrativo seguem com o acesso anterior.

Em **Superadmin → Planos e pagamentos**, selecione o servidor ArgusPay da conta de revendedor, salve a chave API e o secret e ajuste os preços mensais. O serviço precisa de `PLATFORM_BILLING_KEY` com 32 bytes em Base64 URL, ou usa uma chave derivada de `FISCAL_ENCRYPTION_KEY` quando somente esta está disponível. Preserve essa configuração e a versão correspondente do banco ao restaurar backups. As credenciais nunca são recuperadas pelo navegador. As cobranças abertas continuam vinculadas à credencial que as criou.

Com a ArgusPay configurada, o responsável gera QR Code e Pix Copia e Cola em **Assinatura**. A Orlevet consulta a cobrança autenticada na ArgusPay enquanto a tela está aberta, ou ao clicar em **Verificar pagamento**. A confirmação de valor e identificador prorroga a assinatura um mês a partir do fim do período atual, ou da confirmação quando o acesso já expirou. Cada renovação exige um novo Pix. A ArgusPay v2 documenta valores de R$ 1,00 a R$ 100,00 por cobrança.

O cadastro permite o acesso imediato com a senha definida pelo responsável. A confirmação de e-mail depende de um serviço de envio. Para impedir o acesso indevido a outra empresa, uma conta criada no cadastro público não recebe vínculos por simples correspondência de e-mail. Use o convite com outro endereço do destinatário nesse caso.

### Receitas e termos veterinários

Em **Central veterinária → Receitas e termos**, busque o paciente pelo nome ou pelo tutor. Na ficha do paciente, o botão **Receitas e termos** abre o mesmo histórico. Escolha o tipo de documento, complete os campos e salve o rascunho. A prévia em PDF indica que está sem assinatura. O modelo de receita comum aceita até oito medicamentos. Para medicamentos sujeitos a controle especial, utilize o receituário próprio exigido.

O médico-veterinário pode emitir o PDF assinado com seu e-CPF A1 (PFX/P12 com a cadeia), após o CPF do titular ser vinculado ao CRMV em **Equipe e acessos**. Use **Abrir e imprimir PDF** para consultar ou imprimir. Para verificar criptograficamente a assinatura, use o arquivo PDF original. A Orlevet conserva a via emitida e os dados da emissão, inclusive quando um documento é cancelado.

O tutor vinculado encontra as receitas e os termos no portal. Para termos que aguardam resposta, ele registra sua decisão com a senha da conta. O comprovante inclui autoria, data e hora, decisão e o hash do PDF original. Se houver assinatura manuscrita presencial, use o espaço de decisão na via impressa e preserve essa via no prontuário físico. As versões assinadas continuam vinculadas ao tutor identificado na emissão.
