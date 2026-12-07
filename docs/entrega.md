# Fases e status

| Fase | Implementado e verificável | Pendências |
| --- | --- | --- |
| 1. Fundação | Autenticação por convite e senha, sessões, CSRF, rate limiting, auditoria, empresas, perfis, design responsivo, PWA, painel e superadmin | MFA, e-mail transacional, recuperação pelo titular, permissões granulares, revogação no painel, filiais, configuração de produção |
| 2. Operação | Tutores e animais com transferência documentada, agenda diária e status, prontuário básico, controle de estoque por unidades, venda de um produto e fluxo de caixa realizado | CRM completo, importação, agenda semanal/mensal, duração e recursos, prescrições, anexos, vacinas, lotes, inventário completo, PDV de múltiplos itens, estornos, contas a pagar e receber, relatórios gerenciais, conciliações e emissão fiscal |
| 3. Especialidades | Modelo inicial de perfis com autorização clínica e prontuário básico | Internação, cirurgia, laboratório, farmácia, banho e tosa com acompanhamento, hotel, creche, nutrição e especialidades |
| 4. Relacionamento | Portal do tutor com pacientes e agenda, site por empresa com logomarca e aprovação administrativa | Domínios e subdomínios, portal ampliado, loja virtual, marcação pública, CRM de campanhas, WhatsApp e push |
| 5. IA | Arquitetura de dados e escopo de acesso para evolução | Copiloto, agentes, transcrição, automações, RAG, voz, análise de imagens, previsões, custos e aprovação humana |
| 6. Expansão | Cadastro e configuração administrativa de empresas | Telemedicina, delivery, táxi pet, planos, assinaturas, franquias, white label, API pública e webhooks |
| 7. Validação | Nove testes automatizados, verificação responsiva da prévia e teste local de login e saúde da imagem Docker | CI remota, hospedagem comercial, backups automatizados, restauração testada, carga, revisão de acessibilidade, observabilidade, segurança e adequação CFMV/CRMV e LGPD |

## Integrações

| Serviço | Status e dependência |
| --- | --- |
| E-mail, WhatsApp, SMS e push | Pendentes. Demandam remetentes, credenciais, políticas de consentimento e teste de entrega. |
| Pix, cartão, boleto e conciliação | Pendentes. Os meios do PDV são registros manuais de pagamentos já recebidos. Integrações exigem conta, credenciais e validação de webhooks. |
| NF-e, NFC-e e NFS-e | Pendentes. Dependem de provedor, credenciais fiscais e homologação por regime e localidade. |
| Google Calendar, Maps, telefonia e vídeo | Pendentes. Dependem de credenciais e configuração do provedor. |
| Assinatura eletrônica, laboratórios, DICOM/PACS e planos parceiros | Pendentes. Exigem contrato e especificações para homologação. |
| IA multiprovedor e modelos clínicos | Pendentes. Exigem credenciais, base veterinária autorizada, revisão profissional, avaliação de privacidade e testes sistemáticos. |
| GitHub privado | A conta foi reconhecida, mas a integração retornou `Resource not accessible by integration (createRepository)`. O código foi versionado no repositório local. |
| Infraestrutura comercial | A prévia privada roda no Work. A implantação comercial, o domínio e a monitoração externa não foram configurados. |

Antes de inserir dados reais, conclua a validação de segurança e proteção de dados da Fase 7. O banco privado da prévia contém a conta preparada para o titular e permanece separado da base fictícia.
