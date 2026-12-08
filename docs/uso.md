# Guia de uso

## Superadministrador

1. Abra o convite individual e defina uma senha de 12 a 128 caracteres.
2. Em **Empresas**, cadastre nome, segmento, endereço do site e contato do responsável. Copie o convite de uso único e encaminhe ao responsável pelo canal escolhido.
3. Quando o status da empresa mostrar **Em análise**, abra **Gerenciar**, confira **Revisar rascunho** e clique em **Liberar site**. A versão aprovada fica acessível em `/site/{empresa}`.
4. Use **Retirar site do ar** para remover a versão publicada. Use **Auditoria** para consultar autoria, data e referência das atividades.

O superadministrador tem acesso aos dados de configuração da empresa. Prontuários, cadastros de tutores e outras áreas operacionais exigem um perfil vinculado à empresa.

## Administrador da empresa

- Em **Site e identidade**, selecione PNG, JPEG ou WebP de até 5 MB. O navegador converte a imagem para um PNG de até 384 × 384 pixels. Escolha a cor, preencha nome comercial, título, descrição, serviços e contatos conforme os campos disponíveis. O nome e o segmento são configurados pelo superadministrador.
- **Salvar rascunho** atualiza a identidade do painel e prepara a próxima revisão do site. **Enviar para análise** cria uma revisão para liberação. Uma versão publicada permanece disponível até nova publicação ou retirada.
- Em **Equipe e acessos**, conceda o perfil de administrador da empresa ou de equipe. Cadastre o CRMV no formato `UF-número` para habilitar o acesso clínico da nova pessoa. A validação nesta versão é sintática. A organização precisa conferir o registro profissional.
- Em **Tutores**, cadastre o responsável. **Liberar portal** vincula seu e-mail ao cadastro do tutor. Envie o convite de uso único por um canal privado.
- Em **Pacientes**, vincule o animal ao tutor. Use **Transferir responsabilidade** e registre a referência documental para alterar o responsável. Cada portal lista apenas os atendimentos ligados ao tutor que os tinha ao agendar e que ainda está vinculado ao animal.

## Equipe e veterinários

- Em **Agenda**, escolha a data e registre paciente, serviço, profissional e horário de Brasília. Alterne entre as visões de dia, semana e mês. O sistema bloqueia agendamentos ativos simultâneos para o mesmo texto de profissional e horário. Atualize o andamento na lista.
- Em **Pacientes**, o profissional autorizado com CRMV pode abrir **Prontuário**, salvar um rascunho e finalizar o registro. A versão final fica protegida. Registre novas informações em **Complementação**. Em Acompanhamento, consulte pesagens, vacinas e a linha do tempo de serviços.
- Em **Estoque**, cadastre produtos e registre entradas. O administrador da empresa consulta o caixa e lança receitas e despesas manuais em **Financeiro**.

## Cuidados, portal e loja

- Em **Banho e tosa**, use **Receber pet** para registrar o serviço. Filtre a fila pela etapa e abra o atendimento para atualizar o andamento, registrar observações e concluir a retirada.
- Em **Hotel e creche**, o **Mapa de vagas** mostra os espaços disponíveis, ocupados e bloqueados. Use **Receber nesta vaga** para selecionar um espaço livre. O administrador pode cadastrar, bloquear ou liberar vagas. A saída registrada no atendimento devolve a vaga ao mapa.

- Em **Central de cuidados**, abra um atendimento em **Banho e tosa**, **Exames**, **Internação** ou **Hotel e creche**. Use **Próxima etapa** para mover o atendimento pela fila. Cadastre leitos e vagas como administrador. O encerramento devolve o espaço à lista de disponíveis.
- O acesso de exames e internação exige CRMV. Use **Observação interna** para registrar a evolução da equipe. Preencha **Resumo para o tutor** para publicar a orientação no portal. O resultado de exame é compartilhado na etapa **Liberado**, após validação.
- Na ficha do paciente, informe data, fabricante, lote e validade ao registrar uma vacina. Quando houver reforço, informe a próxima data. O radar identifica vacinas vencidas ou com reforço nos próximos sete dias. Cada nova aplicação substitui a anterior na fila de reforço, sem alterar o histórico.
- O tutor escolhe **Solicitar atendimento**, informa sua preferência e aguarda a equipe. Em **Solicitações de agenda**, confirme profissional e hora ou envie o motivo da recusa. Pedidos confirmados aparecem na agenda e no portal.
- Em **Pedidos e loja**, selecione as mercadorias a publicar. A loja pública aparece em **Loja** no site liberado da empresa. O tutor solicita a quantidade e acompanha seu pedido pelo portal. Confira o saldo e use **Cobrar no PDV**. O estoque baixa ao finalizar o pagamento, e a equipe usa **Registrar retirada** na entrega.
- Em **Contas a pagar e receber**, cadastre o título e o vencimento. Registre a liquidação quando o pagamento estiver confirmado. A baixa aparece no fluxo de caixa e o título conserva a referência ao lançamento.

## Central veterinária

- O administrador habilita o acesso clínico em **Equipe e acessos → Acesso veterinário** com o CRMV do profissional. Uma suspensão preserva a autoria e os registros já feitos. Quando o acesso está ativo, o membro da equipe abre a Central ao entrar na empresa. O administrador com CRMV ativo entra pelo atalho **Abrir Central veterinária** no painel da empresa.
- Na **Visão clínica**, os blocos de agenda, internações, medicações, prontuários, vacinação e exames levam às respectivas filas. O painel também mostra **Meus atendimentos de hoje** e permite buscar pelo nome do paciente ou do tutor.
- Em **Agenda clínica**, use o seletor de data ou **Agenda da equipe** para acompanhar outros horários. O botão **Novo agendamento** vincula a consulta à própria agenda. Também é possível assumir um atendimento sem responsável na agenda da equipe.
- No atendimento, use **Remarcar** para mudar a data e o horário. O portal do tutor recebe o novo horário e a ficha do paciente conserva o histórico da alteração. A agenda detecta conflito no mesmo horário para o profissional.
- Abra a ficha pela agenda ou pelo leito para iniciar o prontuário com o vínculo à consulta ou à internação. Em **Vacinação**, selecione o paciente para registrar aplicações e assinar a carteira digital.
- Na ficha veterinária, selecione **Alergias e alertas**, **Medicações**, **Evolução**, **Vacinas e carteira** ou **Prontuários e exames**. A página carrega apenas a aba selecionada e preserva o contexto da consulta ou da internação.
- A ficha reúne prontuários, exames, vacinas, datas de reforço, peso, alergias, reações, condições crônicas e restrições. Em **Evolução e sinais vitais**, registre temperatura, frequências cardíaca e respiratória, pressão, saturação, escala de dor, peso e observações. A pesagem também aparece no histórico de acompanhamento.
- Em **Programar medicação**, escolha a categoria, como medicamento, antitóxico, vermífugo ou antiparasitário. Informe o produto, a dose definida pelo veterinário, a via, o local e as orientações. Os horários aceitam dose única, intervalo fixo em horas ou datas e horários específicos, no horário de Brasília.
- **Horários de medicação** mostra as doses atrasadas, as da próxima hora e as das próximas 24 horas. Os alertas se atualizam aproximadamente a cada 45 segundos com o painel aberto. O relógio no cabeçalho leva à fila. As notificações desta versão são internas ao sistema.
- Abra uma dose e documente se foi administrada ou omitida, com horário real. Para uma dose em casa, descreva como o tutor informou a administração. A omissão exige um motivo. Se o plano mudar, suspenda os horários pendentes e registre a nova programação. As administrações já registradas ficam no histórico.
- Antes da alta ou do cancelamento de uma internação, encerre as doses hospitalares pendentes. Para cuidados em casa após a alta, abra **Ficha geral** e programe o plano domiciliar.

## Anamnese no cadastro

1. Em **Pacientes → Novo paciente**, informe os dados do animal, selecione o tutor e adicione a foto do pet, se disponível. Para um paciente já cadastrado, use **Pacientes → Editar** para adicionar, trocar ou remover a foto.
2. Abra os grupos da ficha de **Anamnese** e marque **Sim**, **Não**, **Não sabe** ou **Não se aplica**. Os campos de detalhes registram o relato e o histórico informado. Questões em branco ficam sem resposta.
3. Selecione **Salvar paciente e anamnese** para gravar os dois juntos. **Cancelar** volta à lista de pacientes e descarta o preenchimento novo.
4. A equipe pode consultar ou editar a ficha pelo link **Anamnese** na lista de pacientes. O painel conserva as versões, com data e autoria. Na Central Veterinária, a ficha do paciente tem uma aba **Anamnese**.

## Carteira de vacinação assinada

1. Em **Equipe e acessos → Acesso veterinário**, o administrador vincula o CPF do titular ao CRMV. O sistema grava uma prova criptográfica do vínculo.
2. Na ficha do paciente, use o botão **Carteira de vacinação**. Cada bloco gera uma etiqueta digital Orlevet inspirada nas de ampola, com nome da vacina, fabricante, lote e validade da aplicação registrada. Use **Baixar etiqueta** para salvar a imagem em PNG. A clínica também pode anexar a foto do rótulo original em **Registrar aplicação** ou no bloco da dose.
3. Use **Gerar PDF sem assinatura** para conferir os blocos de cada aplicação. Para entregar a via assinada, selecione **Assinar e liberar ao tutor**. Envie o e-CPF A1 pessoal com chave RSA e a cadeia intermediária em `.pfx` ou `.p12`, informe a senha e confirme a assinatura. A chave e a senha são usadas durante a assinatura e descartadas após a operação.
4. O tutor acessa **Meus animais → Carteira digital assinada** para conferir a foto do pet, as etiquetas, as datas de reforço e a via assinada. Após registrar uma dose ou atualizar a foto, emita outra via para incorporar a mudança ao PDF. A equipe autorizada pode retirar um PDF do portal com justificativa.

O PDF pode ser conferido em um leitor compatível ou no VALIDAR do ITI. A emissão verifica a cadeia ICP-Brasil e a validade temporal do certificado. A consulta de revogação em tempo real e o carimbo de tempo de autoridade ainda estão pendentes. [Raízes da ICP-Brasil](https://www.gov.br/iti/pt-br/assuntos/repositorio/repositorio-ac-raiz) · [VALIDAR](https://validar.iti.gov.br/)

## Interface e demonstração

Use **Ctrl+K** ou **⌘+K** para buscar páginas do menu. A marca **Orlevet** no cabeçalho volta ao início do espaço. O botão **Menu** recolhe a barra lateral no computador e abre a navegação no celular. No celular, toque fora do menu para fechar. A instalação da PWA depende do suporte do navegador e de HTTPS. As informações privadas são carregadas via rede.

Em **Demonstração**, alterne entre **Ver superadmin** e **Ver painel da empresa** para testar a publicação do site. Use dados fictícios e endereços `@example.test`. As alterações ficam na base compartilhada da demonstração. Convites reais são gerados apenas no ambiente privado.

## Vendas e retaguarda

- Em **Estoque e serviços**, busque por nome, SKU ou código de barras. Os filtros mostram mercadorias, serviços, itens sem saldo e estoque baixo. Abra **Dar entrada** no cartão da mercadoria para selecionar o produto e registrar a quantidade. **Movimentações recentes** reúne entradas e saídas.

Na **Central de operação**, acompanhe agenda, vendas e estoque. Os indicadores do dia se atualizam automaticamente com o painel aberto. O **Radar da operação** leva à fila de cobranças, à lista de estoque baixo ou à retaguarda, conforme seu perfil.

Cadastre mercadorias e serviços no mesmo catálogo em **Estoque e serviços**. Para faturar um atendimento, marque-o como concluído em **Agenda** e selecione **Cobrar no PDV**. O carrinho fica vinculado ao atendimento. Se um serviço tiver o mesmo nome no catálogo, o caixa oferece um botão para lançá-lo. A integração vale para conclusões feitas a partir desta versão. Consulte o histórico de vendas para os atendimentos anteriores.

Em **Vendas**, consulte o faturamento líquido, a quantidade de vendas e os descontos do dia. No **PDV**, inicie ou retome uma venda. Leia o código de barras com um leitor que envia Enter, digite um SKU ou escolha o item na busca por nome. Uma nova leitura soma uma unidade. Ajuste quantidades pelos botões da linha. **F2** volta à busca, **F3** abre a confirmação de cancelamento antes do pagamento, **F4** vai às formas de pagamento e **F8** abre o histórico de vendas. A identidade segue a marca da empresa e o nome do caixa pode ser definido em **Retaguarda**.

Em **Equipe e acessos → Permissões de caixa**, o administrador pode liberar **Abrir caixa** e **Fechar caixa** de forma independente. Antes da primeira venda, abra **Controle de caixa** e informe o dinheiro inicial. O administrador também pode abrir ou fechar um caixa para um operador. **F7** leva ao controle de caixa a partir de uma venda em andamento.

Para fechar, conclua ou cancele a venda em andamento e informe o dinheiro contado. A Orlevet registra o valor esperado, o contado, a diferença e os responsáveis pela abertura e pelo fechamento. O dinheiro esperado soma o fundo inicial às vendas em dinheiro desse caixa. Pix e cartão aparecem separados. Após o fechamento, novas vendas exigem outra abertura.

Selecione a forma do pagamento já recebido para fechar a venda. Em dinheiro, preencha o valor recebido para calcular o troco. O PDV registra o pagamento e efetua a baixa de estoque das mercadorias. Os serviços entram na venda e no caixa sem movimentar estoque. Para emitir NF-e ou NFC-e pela Orlevet, mantenha as mercadorias em uma venda separada dos serviços.

Para conceder desconto, o operador informa o valor total a deduzir daquela linha e uma justificativa. O administrador e os profissionais com acesso à retaguarda podem autorizar ou recusar em **Retaguarda**. A venda só finaliza quando todos os pedidos pendentes forem decididos. Estoque, receita e histórico são registrados juntos. Em **Equipe e acessos**, o administrador pode conceder e revogar a permissão de retaguarda de um profissional.

## Inteligência da operação

Abra **Inteligência** para ver a previsão de vendas líquidas, disponível para administradores, ou de atendimentos concluídos, disponível para a equipe. A previsão é recalculada a partir dos totais diários e informa o erro médio obtido em um teste retrospectivo. Ela requer pelo menos 21 dias completos e cinco dias com movimento. A projeção de reposição estima a cobertura do estoque a partir do consumo registrado, sem emitir pedidos de compra.

Clique em **Tico** no canto inferior direito para pedir ajuda com o caixa, agenda, estoque e outras áreas disponíveis para seu perfil. Na primeira entrada na empresa, o Tico se apresenta por texto. **Ouvir o Tico** ativa os áudios da apresentação e das respostas. Você também pode pedir um pulinho, um latido ou que ele sente.

## NF-e e NFC-e

O administrador configura o emitente em **NF-e e NFC-e → Configuração**. Informe o CNPJ, a inscrição estadual, o regime, o endereço e o código IBGE do município. Envie o e-CNPJ A1 em PFX/P12 e a senha. Defina série e numeração inicial separadamente para NF-e e NFC-e, em homologação e produção. O emissor assina o XML e se conecta diretamente ao autorizador da UF. Para operar em produção, a empresa precisa de credenciamento na SEFAZ para o modelo emitido.

A NFC-e on-line usa por padrão o QR Code 3.0. Se o autorizador orientar o uso da versão 2.0, selecione-a e informe o CSC e o identificador do ambiente. Cadastre os dados de responsável técnico e CSRT quando exigidos pela UF. **Consultar disponibilidade da SEFAZ** testa a conexão com o certificado, sem emitir documento.

Em **Estoque e serviços**, digite o nome ou leia o código de barras no cadastro de uma mercadoria. A busca encontra fichas fiscais do próprio estabelecimento, consulta a identificação disponível no [Open Pet Food Facts](https://world.openpetfoodfacts.org/) e usa o [Open Food Facts](https://world.openfoodfacts.org/) como alternativa para código de barras. O catálogo público recebe somente o nome ou código consultado. A ficha da empresa pode ser aberta ou usada como referência para preencher a tributação. As bases públicas de identificação têm cobertura variável.

O [Classif/Siscomex](https://portalunico.siscomex.gov.br/classif/) fornece sugestões de NCM por descrição ou código. Ao informar um NCM completo, a Orlevet lista CEST candidatos a partir de uma cópia datada dos [anexos do CONFAZ](https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV142_18). Confira a descrição de cada candidato e a regra aplicável antes de usar. Você também pode escolher um item do XML da NF-e do fornecedor para preencher identificação, GTIN, NCM, CEST e unidade quando constarem na nota. O XML é lido no navegador.

Na seção **Situação tributária**, cadastre CST e CSOSN do ICMS em campos separados. A emissão usa CST para Regime Normal ou excesso de sublimite e CSOSN para Simples Nacional ou MEI. Preencha o CFOP padrão de venda interna e, se aplicável, informe um CFOP interno específico para NFC-e. Os CFOPs de entrada, saída interestadual e exterior ficam cadastrados para referência.

Os campos adicionais incluem unidade e GTIN tributáveis, fator de conversão, EX TIPI, FCI, benefício fiscal, ICMS próprio, ICMS-ST, FCP, CST de PIS e COFINS, IPI para NF-e e classificação de IBS/CBS e Imposto Seletivo. Os campos de base, quantidade e valor aceitam valores por item da nota ou por unidade comercial, conforme a opção escolhida. Alíquotas, reduções e valores de pauta por unidade permanecem os informados pelo responsável fiscal.

O caixa emite notas de vendas presenciais internas de mercadorias. Se os tributos configurados alterarem o valor a pagar, revise a cobrança antes de emitir. Para NF-e, informe a identificação e o endereço do destinatário. Use uma série e numeração compatíveis com as notas já emitidas pela empresa.

Abra **Consultar IE pelo CNPJ** para comparar a Inscrição Estadual usada no XML com o cadastro da SEFAZ, nas UFs com integração disponível. A consulta usa o e-CNPJ A1 da empresa e mostra a situação das inscrições do mesmo estabelecimento. Se ainda estiver buscando o número, salve o cadastro sem a IE, consulte pelo CNPJ e use o resultado correspondente. A IE que fica no XML é a informada na configuração, com a pontuação removida e os zeros à esquerda preservados.

Em uma venda finalizada, abra **Emitir NF-e ou NFC-e**, escolha o modelo e o ambiente. Na NF-e, informe identificação, endereço e código IBGE do município do destinatário. Use **Montar prévia pelo XML** para conferir a IE, os itens, os descontos, os pagamentos e o total antes de transmitir. Essa prévia não reserva número nem emite documento. Após autorização da SEFAZ, abra **Ver NF-e** ou **Ver NFC-e** no histórico para conferir o documento pelo XML, baixar o arquivo oficial ou abrir o DANFE para impressão. A visualização da NFC-e inclui o QR Code de consulta quando presente no documento autorizado.

Se o envio ficar sem resposta, use **Consultar SEFAZ** na nota. Quando a SEFAZ confirmar que o documento não foi localizado, a ação de reenvio usa o mesmo XML assinado e a mesma chave. Após uma rejeição confirmada, corrija os dados e transmita novamente. Consulte relatórios ou assessoria fiscal para confirmar a sequência ao migrar de outro emissor, sobretudo quando a mesma série continuar sendo usada.

### Mercadorias no PDV e contingência fiscal

O PDV bloqueia mercadorias com pendências fiscais na busca, na leitura por código de barras e no fechamento do carrinho. Corrija a ficha no estoque antes de vender. O sistema confere NCM vigente, CEST quando aplicável, unidade, CFOP, CST ou CSOSN, grupos de tributos e valores compatíveis com os dados informados. Os campos exigidos podem variar conforme a operação. Serviços seguem o fluxo próprio de cobrança e NFS-e.

Use **Consultar SEFAZ** no PDV para verificar os serviços de produção de NF-e e NFC-e da UF da empresa. Antes de transmitir, a Orlevet consulta novamente o autorizador. Em indisponibilidade confirmada, a NFC-e pode ser assinada em contingência off-line com QR Code e DANFE. Na NF-e, a emissão em contingência depende da ativação da SVC pela UF. Se uma transmissão ficar sem retorno, confira a chave antes de reenviar.

Em **Central Fiscal → Notas emitidas → Fila de contingência**, envie o XML assinado novamente assim que o serviço estiver disponível. Caso a SEFAZ rejeite um documento, consulte o código e a descrição no histórico. Corrija as informações fiscais no cadastro do produto e use **Refazer XML com o cadastro atual**. Para uma NFC-e em contingência, a correção conserva a chave, a data e a numeração originais, e a versão rejeitada é preservada no histórico.

### Receber mercadorias de uma NF-e

Abra **Estoque e serviços → Entradas por NF-e** com o perfil de administrador. Envie o XML autorizado do fornecedor ou informe a chave de acesso de 44 dígitos. A Orlevet confere o CNPJ completo do destinatário com o e-CNPJ A1 configurado em **NF-e e NFC-e → Configuração** e usa o certificado para consultar a Distribuição DF-e do Ambiente Nacional da SEFAZ.

A entrada usa o XML de produção retornado pela SEFAZ. Se a consulta retornar apenas um resumo, verifique a liberação no Portal Nacional da NF-e e conclua a manifestação aplicável, se necessária. Depois consulte novamente. A Orlevet não registra manifestação do destinatário automaticamente.

Após a validação, vincule cada item a uma mercadoria cadastrada e confira a quantidade física a receber, incluindo conversões de caixas, pacotes ou unidades fracionadas. A confirmação atualiza o estoque uma vez por chave e grava a movimentação e o XML oficial no histórico. A validação fica disponível por 20 minutos. Essa entrada movimenta o estoque e mantém os preços de venda e as contas a pagar da empresa.

## Agenda do Tico e WhatsApp oficial

- Em **Agendar com o Tico**, diga ou escreva “Agende uma consulta para a Luna amanhã à tarde”. Em navegadores compatíveis, **Falar com o Tico** usa reconhecimento em português brasileiro. Revise a transcrição, selecione o paciente e confirme um horário. O servidor revê a disponibilidade do pet e do profissional na hora de salvar. A busca oferece blocos de 30 minutos.
- Em **Recepção no WhatsApp**, o proprietário configura o identificador do número da Meta, versão da Graph API, token de acesso, segredo do aplicativo e token de verificação. Cadastre na Meta o endereço de retorno exibido pela Orlevet e assine o evento `messages`. Cada empresa deve apontar o webhook do seu número para o endereço exibido no próprio painel.
- Configure o modelo de confirmação e, se desejar, o modelo de encaixe. Os modelos da Meta precisam estar aprovados na categoria aplicável e conter três variáveis no corpo, na ordem **animal, serviço e horário**. O primeiro usa os botões **Confirmar** e **Remarcar**. O segundo usa **Aceitar** e **Recusar**. Defina os dias e a faixa de horário que a equipe autoriza para remarcações automáticas.
- Em **Tutores**, registre a autorização específica de WhatsApp e um celular com DDD. O tutor pode responder **PARAR** para revogar. A recepção pode pedir confirmação pela fila. O serviço também agenda confirmações nas 24 horas anteriores à consulta e, quando habilitado, oferece cancelamentos a tutores compatíveis. O atendimento original continua ativo enquanto o tutor analisa a mudança. Se o sistema não encontrar outro horário, a recepção recebe o pedido em **Solicitações de agenda**.
- Use **Processar fila agora** se precisar executar a fila manualmente enquanto o serviço está disponível. Em uma hospedagem que suspende o aplicativo por inatividade, os processos automáticos só rodam enquanto o servidor está ativo. A aceitação pela Meta, a entrega e a leitura aparecem como estados distintos no histórico.

## Plantão, conferência de compras e tarefas

- Em **Central veterinária → Passagem de plantão**, abra a internação. O resumo reúne doses das últimas e próximas 12 horas, doses atrasadas, última aferição, observações, alertas e exames abertos. O veterinário registra as orientações junto com a cópia dos dados daquele momento. Outro profissional habilitado pode confirmar a leitura e consultar a ficha original.
- Em **Portal do Parceiro → Estoque**, crie e aprove o pedido. Se houver cotação, informe o CNPJ do fornecedor e o custo bruto por unidade. Em **Estoque → Entradas por NF-e**, consulte o XML na SEFAZ, vincule o pedido aprovado, conte a mercadoria e compare os três registros. Informe a conversão de embalagem quando for necessária e justifique divergências de custo. Lotes do XML compatíveis com a contagem são registrados com lote e validade. O pedido vinculado é concluído junto com a entrada.
- Em **Automações e tarefas**, o proprietário escolhe o gatilho, o limite quando aplicável, o responsável e o prazo. As regras podem encaminhar rejeições fiscais de produção, saldo baixo, doses hospitalares atrasadas e atrasos na agenda. O responsável registra o resultado na fila e pode abrir a fonte do evento. Tarefas clínicas seguem o acesso por CRMV.

### Catálogo pet

No painel de **Banho e tosa** ou **Hotel e creche**, o proprietário abre **Serviços, pacotes e preços**, ativa os modelos que utiliza e informa os preços praticados. Também pode cadastrar serviços e adicionais próprios e montar pacotes com vários componentes, quantidades e validade.

No recebimento, selecione o pet e um item do catálogo ou um saldo já pago. Os adicionais são lançados separadamente. O atendimento guarda o preço da seleção; mudanças de preço valem para novos atendimentos. Depois de concluir, use **Levar valores ao caixa** ou a fila **Serviços pet a cobrar** no PDV. Após o pagamento de um pacote, o saldo fica disponível para o mesmo pet e tutor. Cada atendimento consome uma unidade do item escolhido, e um cancelamento anterior à conclusão devolve essa unidade.

Na carteira de vacinação, escolha uma vacina da espécie do paciente ou informe o nome do rótulo. O catálogo é uma referência de registro, sem indicação automática de produto, dose ou reforço. Confira a disponibilidade e a bula aplicável. As referências do catálogo são WSAVA (cães e gatos), AAEP/Merck (equinos), Merck (furões e aves de criação) e VMD (coelhos).

No **Estoque**, use **Modelos de produtos pet** para preencher o nome de uma mercadoria. Informe o SKU, preço e demais dados do item comercial; o estoque começa zerado até a entrada ser registrada.

### Opções do novo agendamento

Na **Agenda → Novo agendamento**, escolha o paciente e o serviço. O formulário abre as opções do catálogo para banho e tosa ou hospedagem, a lista de vacinas da espécie, o campo de queixa da consulta, exames e cirurgias, ou o tipo e endereço do atendimento domiciliar. Use **Outro item** para registrar uma opção que não conste na lista.

Em **Agenda → Configurar retornos**, o proprietário define 1 ou 2 retornos por pet no mês. O retorno é vinculado a uma consulta concluída do mesmo pet e deve ser marcado até 30 dias depois dela. Cancelamentos e faltas não ocupam o limite mensal.

Na agenda diária, **Receber pet** abre o setor de banho e tosa ou hospedagem com o item escolhido. Na agenda clínica, a equipe pode abrir a aplicação na carteira de vacinação ou encaminhar o exame para sua fila. Agendar vacina não registra aplicação nem gera cobrança por si só.
