export const documentTemplates={
  receita:{name:'Receita veterinária',caption:'Prescreva medicamentos e prepare a via para impressão.',icon:'file',tone:'purple'},
  cirurgia:{name:'Autorização de cirurgia',caption:'Procedimento, escopo autorizado, riscos e alternativas.',icon:'activity',tone:'pink',
    text:'Este termo registra a decisão sobre o procedimento cirúrgico descrito. O médico-veterinário prestou esclarecimentos sobre a finalidade, as alternativas, os riscos relevantes e os cuidados após a cirurgia. Alterações que excedam o escopo informado são objeto de orientação e registro próprios conforme a situação clínica.'},
  anestesia:{name:'Consentimento para anestesia e sedação',caption:'Avaliação prévia, finalidade e cuidados na recuperação.',icon:'clock',tone:'purple',
    text:'Este termo registra a decisão sobre a anestesia ou sedação descrita. O médico-veterinário explicou a avaliação prévia, o objetivo da anestesia, os riscos individualizados e os cuidados esperados durante a recuperação.'},
  internacao:{name:'Autorização de internação',caption:'Objetivo da internação, acompanhamento e comunicação.',icon:'building',tone:'teal',
    text:'Este termo registra a decisão sobre a internação descrita. Foram apresentados o objetivo da admissão, os cuidados previstos, a forma de comunicação com o responsável e a necessidade de nova avaliação diante de mudanças no quadro.'},
  exames:{name:'Autorização de exames ou procedimentos',caption:'Indicação, coleta, preparo e limites do procedimento.',icon:'search',tone:'teal',
    text:'Este termo registra a decisão sobre os exames ou procedimentos descritos. A equipe explicou a indicação, o preparo do animal, os riscos aplicáveis e como o responsável receberá os resultados ou orientações.'},
  recusa:{name:'Termo de recusa de procedimento',caption:'Registre uma recusa informada e as orientações oferecidas.',icon:'shield',tone:'pink',
    text:'Foi apresentado o procedimento indicado abaixo. O médico-veterinário registrou os esclarecimentos oferecidos sobre benefícios, alternativas e possíveis consequências da recusa. A confirmação do responsável documenta sua decisão quanto ao procedimento descrito.'},
  alta:{name:'Retirada a pedido do responsável',caption:'Registre a retirada, os riscos e os próximos cuidados.',icon:'logout',tone:'pink',
    text:'Este termo registra a solicitação de retirada do paciente pelo responsável nas condições descritas. Foram prestados esclarecimentos sobre o estado do animal, as recomendações da equipe, os riscos da saída e as orientações de continuidade do cuidado.'},
  transferencia:{name:'Autorização de encaminhamento ou transferência',caption:'Motivo, destino e continuidade do atendimento.',icon:'arrow',tone:'teal',
    text:'Este termo registra a decisão sobre o encaminhamento ou a transferência do paciente para o serviço descrito. Foram esclarecidos a finalidade, os cuidados no deslocamento e as orientações para a continuidade do atendimento.'},
  eutanasia:{name:'Termo de consentimento para eutanásia',caption:'Formalize a decisão após orientação veterinária individual.',icon:'file',tone:'purple',
    text:'Este termo registra a decisão do responsável em relação à indicação veterinária de eutanásia para o paciente identificado. A indicação, as alternativas avaliadas e os esclarecimentos prestados constam nos campos deste documento.'},
  consentimento:{name:'Termo de consentimento e responsabilidade',caption:'Adapte um termo ao atendimento ou ao procedimento.',icon:'shield',tone:'purple',
    text:'Este termo registra a decisão do responsável quanto ao atendimento ou procedimento descrito. A finalidade, as alternativas, os riscos relevantes e as responsabilidades combinadas devem estar descritas nos campos a seguir.'}
}

export const prescriptionFields=[
  ['medicine','Medicamento',130],['concentration','Apresentação ou concentração',100],['dose','Dose',100],
  ['route','Via de administração',90],['frequency','Frequência',150],['duration','Duração',100],['quantity','Quantidade a dispensar',100]
]
export const termFields=[
  ['purpose','Procedimento ou decisão em questão',700],
  ['risks','Riscos e possíveis consequências explicadas',1600],
  ['alternatives','Alternativas discutidas',1200],
  ['follow_up','Cuidados, acompanhamento e responsabilidades',1600]
]
export const maxPrescriptionItems=8
export const decisionLabel=(kind,decision)=>kind==='recusa'?
  (decision==='accepted'?'Recusa confirmada pelo tutor':'Tutor não confirma a recusa'):
  (decision==='accepted'?'Autorização registrada pelo tutor':'Tutor não autorizou')
