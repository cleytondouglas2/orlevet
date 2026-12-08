{
  const button=document.querySelector('[data-appointment-mic]')
  const input=document.querySelector('[data-appointment-speech]')
  const feedback=document.querySelector('[data-appointment-feedback]')
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
  if (button&&input&&feedback&&Recognition) {
    const recognition=new Recognition()
    recognition.lang='pt-BR'
    recognition.maxAlternatives=1
    let listening=false
    button.hidden=false
    feedback.textContent='A transcrição usa o reconhecimento de voz do seu navegador. Você pode digitar o comando.'
    button.addEventListener('click',()=>{
      if (listening) { recognition.stop();return }
      try {
        recognition.start()
        listening=true
        button.textContent='Parar de ouvir'
        feedback.textContent='Ouvindo em português do Brasil…'
      } catch {
        feedback.textContent='Não foi possível ativar o microfone. Digite o comando.'
      }
    })
    recognition.onresult=event=>{
      input.value=event.results[0][0].transcript.slice(0,240)
      feedback.textContent='Confira a transcrição e toque em Interpretar e buscar.'
    }
    recognition.onerror=()=>{feedback.textContent='A fala não foi transcrita. Confira a permissão do microfone ou digite o comando.'}
    recognition.onend=()=>{listening=false;button.textContent='Falar com o Tico'}
    window.addEventListener('pagehide',()=>{if(listening) recognition.abort()})
  }
}
