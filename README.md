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

As falas do Tico foram sintetizadas localmente em português brasileiro com Chatterbox Multilingual, usando a referência de timbre original do personagem. As gravações usam pausas mais suaves, variação de entonação e os textos do catálogo em `src/catalog/tico-voice.json`. A reprodução começa pelo botão **Ouvir o Tico**. [Modelo Chatterbox Multilingual](https://huggingface.co/onnx-community/chatterbox-multilingual-ONNX)

Na janela do Tico, as dúvidas frequentes com respostas confirmadas e as consultas a dados autorizados são respondidas diretamente. Quando não há informação confirmada, o Tico pede contexto em vez de gerar uma resposta factual. Pedidos de criação de texto usam o modelo local LFM2.5-350M, com prazo de até 16 segundos. A leitura tenta primeiro o Piper. Na imagem Docker, uma síntese leve em português brasileiro assume quando o Piper demora ou está ocupado. A voz instalada no aparelho é a alternativa quando o áudio do servidor não toca. Toque em **Ouvir resposta** para repetir uma fala. O navegador conserva as mensagens recentes enquanto a página está aberta. A Orlevet mantém em memória os textos autorizados para gerar áudio por até 15 minutos. As consultas numéricas usam dados da empresa e permissões verificadas pelo servidor.

A imagem Docker inclui os modelos com versões e somas de verificação fixas. Em desenvolvimento Linux x86-64, execute `sh scripts/install-tico-runtime.sh /caminho/do/tico` e defina `TICO_RUNTIME_ROOT` para esse caminho. O modelo de conversa está sujeito aos termos de uso comercial da licença LFM. [Licença do modelo](https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/blob/657e078c94084481950a2d555a941481f715536b/LICENSE)

Os truques usam trechos editados de gravações com licença CC0.

- Latidos gravados por yunjish. [Pomeranian Small Dog Barking](https://freesound.org/people/yunjish/sounds/608732/)
- Ofegadas gravadas por qubodup. [Dog Panting Loop](https://freesound.org/people/qubodup/sounds/827433/)

### Cadastro público, planos e Pix

A página pública disponibiliza os planos Pet Shop, Clínica Veterinária e Completo. Em `/cadastro`, o responsável cria o espaço e começa um teste de 7 dias do plano escolhido. A autorização é verificada no servidor. Ao terminar o período, a operação é suspensa e os proprietários são direcionados à tela **Assinatura**. Tutores vinculados mantêm acesso aos cartões de vacinação já disponibilizados. Empresas cadastradas pelo fluxo administrativo mantêm o acesso anterior até decidirem contratar um plano pelo painel.

Em **Superadmin → Planos e pagamentos**, selecione o servidor Pix da conta de revendedor, salve a chave API e o secret e ajuste os preços mensais. O serviço precisa de `PLATFORM_BILLING_KEY` com 32 bytes em Base64 URL, ou usa uma chave derivada de `FISCAL_ENCRYPTION_KEY` quando somente esta está disponível. Preserve essa configuração e a versão correspondente do banco ao restaurar backups. As credenciais nunca são recuperadas pelo navegador. As cobranças abertas continuam vinculadas à credencial que as criou.

Com o serviço de pagamentos configurado, o administrador da empresa usa **Assinatura** para contratar, renovar, fazer upgrade, fazer downgrade ou trocar o tipo do plano. O Pix fica vinculado ao plano e ao preço apresentados na emissão. Antes de pagar, o administrador pode usar **Cancelar Pix e trocar de plano** na cobrança aberta. A Orlevet verifica se houve pagamento e, se a cobrança estiver pendente, descarta o Pix no painel e libera a escolha de outro plano. A API de cobrança não cancela o código no banco. Descarte o QR Code anterior, que pode continuar pagável até o vencimento. Se um pagamento chegar pelo código descartado, o histórico o identifica como **Pago após cancelamento**, para tratar pelo suporte sem alterar a assinatura.

O painel disponibiliza o QR Code e o Pix Copia e Cola retornados pelo serviço de pagamentos. A consulta é feita pelo botão **Verificar pagamento**, automaticamente enquanto a tela está aberta e em segundo plano enquanto o servidor roda. Se o serviço gratuito estiver suspenso, a consulta em segundo plano volta na próxima inicialização. A alteração dos módulos é imediata após a confirmação do Pix. A Orlevet acrescenta um mês a partir do fim do período atual, ou da confirmação se o período expirou, sem apagar registros de módulos desativados. O histórico mostra o plano, o valor e o estado de cada cobrança. O serviço de pagamentos aceita de R$ 1,00 a R$ 100,00 por Pix.

O cadastro permite o acesso imediato com a senha definida pelo responsável. A confirmação de e-mail depende de um serviço de envio. Para impedir o acesso indevido a outra empresa, uma conta criada no cadastro público não recebe vínculos por simples correspondência de e-mail. Use o convite com outro endereço do destinatário nesse caso.

### Receitas e termos veterinários

Em **Central veterinária → Receitas e termos**, busque o paciente pelo nome ou pelo tutor. Na ficha do paciente, o botão **Receitas e termos** abre o mesmo histórico. Escolha o tipo de documento, complete os campos e salve o rascunho. A prévia em PDF indica que está sem assinatura. O modelo de receita comum aceita até oito medicamentos. Para medicamentos sujeitos a controle especial, utilize o receituário próprio exigido.

O médico-veterinário pode emitir o PDF assinado com seu e-CPF A1 (PFX/P12 com a cadeia), após o CPF do titular ser vinculado ao CRMV em **Equipe e acessos**. Use **Abrir e imprimir PDF** para consultar ou imprimir. Para verificar criptograficamente a assinatura, use o arquivo PDF original. A Orlevet conserva a via emitida e os dados da emissão, inclusive quando um documento é cancelado.

O tutor vinculado encontra as receitas e os termos no portal. Para termos que aguardam resposta, ele registra sua decisão com a senha da conta. O comprovante inclui autoria, data e hora, decisão e o hash do PDF original. Se houver assinatura manuscrita presencial, use o espaço de decisão na via impressa e preserve essa via no prontuário físico. As versões assinadas continuam vinculadas ao tutor identificado na emissão.

### Relatórios e cadastro de raças

A área **Relatórios** reúne 28 visões operacionais. O catálogo é filtrado pela função e pelo plano da empresa. É possível definir período, busca, agrupamento, medida e colunas e baixar CSV, Excel ou PDF. As visualizações salvas ficam no navegador, vinculadas à empresa e ao usuário. O texto da busca fica de fora. A exportação inclui até 2.000 registros por recorte. Para períodos maiores, divida o intervalo ou refine a busca.

O seletor de raça combina os catálogos da [CBKC](https://cbkc.org/racas), [FCI](https://www.fci.be/en/nomenclature/), [FIFe](https://fifeweb.org/cats/breeds/) e [CFA](https://cfa.org/breeds/). A lista equina inclui nomes da [lista de raças de cavalos da Wikipédia](https://en.wikipedia.org/wiki/List_of_horse_breeds) ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)) e raças conhecidas no Brasil. Aves, roedores e répteis incluem tipos e variedades de criação. O cadastro também aceita nomes digitados e animais sem raça definida.
