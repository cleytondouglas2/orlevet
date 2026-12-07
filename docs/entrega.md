# Fases e status

| Área | Disponível | Pendente |
| --- | --- | --- |
| Plataforma | Convites, sessões, perfis por empresa, auditoria, marca, aprovação de site, PWA e superadmin | MFA, recuperação pelo titular, filiais, permissões mais granulares e cobrança de assinaturas da plataforma |
| Agenda | Dia, semana e mês, fila de solicitações do portal, confirmação pela equipe e bloqueio de horários coincidentes por profissional | Vagas em tempo real para marcação direta, recorrência, disponibilidade por duração, escalas, salas, lista de espera e lembretes externos |
| Clínica | Central veterinária com prontuário vinculado à consulta ou internação, vacinação e reforços, alertas clínicos, sinais vitais, pesagens, programação de medicações e registro de administração | Emissão de receitas assinadas, anexos, odontograma, nutrição e formulários por especialidade |
| Especialidades | Filas de banho e tosa, exames, internação e hotel ou creche. Inclui leitos e vagas, etapas, histórico e boletins compartilhados | Anestesia, cirurgia, laboratório integrado, laudos digitais, protocolos terapêuticos e reservas antecipadas de hospedagem |
| Loja e PDV | Catálogo com publicação por mercadoria, pedidos para retirada, cobrança no PDV, baixa de estoque no pagamento, retirada registrada, caixa autorizado e descontos por aprovação | Carrinho de múltiplos produtos no portal, reserva de estoque, checkout online, delivery, trocas, estornos e fidelidade |
| Financeiro | Fluxo realizado, contas a pagar e receber, vencimentos, liquidação vinculada ao caixa, PDV com meios de pagamento registrados e emissão de NF-e e NFC-e via Focus | Parcelamento, conciliação bancária e de cartões, DRE, pagamentos online e NFS-e |
| Tutor | Solicitação de horário, acompanhamento de pedidos, agenda confirmada, vacinação, peso e atualizações liberadas | Consentimentos assinados, chat, vídeo, notificações push, orçamentos e pagamentos pelo portal |
| Inteligência | Radar com filas reais, previsão de vendas ou atendimentos e projeção de reposição a partir do histórico. Tico oferece ajuda contextual com áudio | Copiloto clínico, IA financeira conversacional, recepção multicanal, automações configuráveis, transcrição, base de conhecimento e agentes com aprovação |
| Expansão | Publicação por empresa com logomarca, paleta e catálogo | Domínio próprio, telemedicina, táxi pet, planos, franquias, white label e API pública |
| Validação | Testes de isolamento, migrações SQLite e PostgreSQL, CI e verificação de saúde | Recuperação automatizada de backups, teste de carga, auditoria independente, revisão regulatória e observabilidade externa |

## Integrações

| Serviço | Situação |
| --- | --- |
| NF-e e NFC-e | Fluxo implementado via Focus NFe. Cada empresa habilita credenciais, certificado A1, CSC e numeração, e homologa a emissão com seu perfil fiscal. |
| Pix, cartão, boleto e conciliação | O sistema registra meios manuais de pagamento. Recebimento online e conciliação exigem provedores e homologação. |
| Mensagens e notificações | O portal exibe os estados e boletins. E-mail, WhatsApp, SMS e push dependem de credenciais e consentimento aplicável. |
| Google Calendar, vídeo, assinaturas, laboratórios e DICOM/PACS | Dependem de integrações, credenciais e homologação. |
| Agentes com modelos de IA | Dependem de provedores e, nos fluxos clínicos, base aprovada e validação profissional. |

O serviço público usa Render e PostgreSQL persistente no Supabase. A demonstração fica desativada em produção. A central veterinária programa os horários explicitamente definidos pelo profissional e registra o que ocorreu. Alertas de medicação ficam dentro do sistema. Emissão de receitas assinadas e integração com estoque de medicamentos permanecem pendentes.
