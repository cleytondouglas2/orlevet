import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

export class TicoRuntimeError extends Error {
  constructor(status,message) {
    super(message)
    this.status=status
  }
}

function localPort() {
  return new Promise((resolve,reject)=>{
    const server=createServer()
    server.once('error',reject)
    server.listen(0,'127.0.0.1',()=>{
      const {port}=server.address()
      server.close(error=>error?reject(error):resolve(port))
    })
  })
}

function wav(pcm) {
  const header=Buffer.alloc(44)
  header.write('RIFF',0)
  header.writeUInt32LE(36+pcm.length,4)
  header.write('WAVEfmt ',8)
  header.writeUInt32LE(16,16)
  header.writeUInt16LE(1,20)
  header.writeUInt16LE(1,22)
  // A slight pitch lift in the conversational voice matches the character.
  const samplingRate=23400
  header.writeUInt32LE(samplingRate,24)
  header.writeUInt32LE(samplingRate*2,28)
  header.writeUInt16LE(2,32)
  header.writeUInt16LE(16,34)
  header.write('data',36)
  header.writeUInt32LE(pcm.length,40)
  return Buffer.concat([header,pcm])
}

function ticoSilence() {
  return new TicoRuntimeError(503,'Au! Não consegui responder agora. Tenta de novo daqui a pouquinho.')
}

export function createTicoEngine(root=process.env.TICO_RUNTIME_ROOT) {
  if (!root) return null
  const llama=join(root,'llama','llama-server')
  const language=join(root,'model.gguf')
  const piper=join(root,'piper','piper')
  const voice=join(root,'voice.onnx')
  const config=voice+'.json'
  const fastVoice='/usr/bin/espeak-ng'
  if (![llama,language,piper,voice,config].every(existsSync)) return null
  let cpu
  if (process.platform==='linux'&&existsSync('/usr/bin/taskset')) {
    try { cpu=readFileSync('/proc/self/status','utf8').match(/^Cpus_allowed_list:\s*(\d+)/m)?.[1] }
    catch { /* Read-only deployments may omit process affinity. */ }
  }
  let jobs=0
  let tail=Promise.resolve()
  let quickVoices=0
  let modelWorker, modelIdle

  // The text and speech processes take turns to fit the small production instance.
  function schedule(work,signal) {
    if (jobs>=3) throw new TicoRuntimeError(503,'Au! Tô respondendo outras conversas agora. Tenta de novo em instantes.')
    jobs+=1
    let abort
    const cancelled=new Promise((_,reject)=>{
      abort=()=>reject(signal.reason)
      signal.addEventListener('abort',abort,{once:true})
      if (signal.aborted) abort()
    })
    const operation=tail.then(()=>{
      signal.throwIfAborted()
      return work()
    }).finally(()=>{jobs-=1})
    tail=operation.catch(()=>{})
    return Promise.race([operation,cancelled]).finally(()=>signal.removeEventListener('abort',abort))
  }

  function stopModel(worker=modelWorker) {
    if (!worker) return
    if (modelWorker===worker) {
      modelWorker=undefined
      clearTimeout(modelIdle)
    }
    if (!worker.exited) {
      worker.child.kill('SIGTERM')
      const force=setTimeout(()=>{if (!worker.exited) worker.child.kill('SIGKILL')},700)
      force.unref()
      worker.closed.then(()=>clearTimeout(force))
    }
    return worker.closed
  }

  async function startModel(signal) {
    if (process.memoryUsage().rss>225*1024*1024) throw new Error('memory guard')
    const port=await localPort()
    signal.throwIfAborted()
    const origin='http://127.0.0.1:'+port
    const key=randomBytes(24).toString('base64url')
    const headers={Authorization:'Bearer '+key,'Content-Type':'application/json'}
    const child=spawn(llama,['--model',language,'--host','127.0.0.1','--port',String(port),'--api-key',key,
      '--ctx-size','1024','--batch-size','128','--ubatch-size','64','--threads','1','--threads-batch','1','--parallel','1',
      '--no-repack','--cache-ram','0','--no-warmup','--no-webui','--log-disable'],{stdio:'ignore'})
    const worker={child,origin,headers,exited:false}
    worker.closed=new Promise(resolve=>{
      const done=()=>{worker.exited=true;resolve()}
      child.once('close',done)
      child.once('error',done)
    })
    modelWorker=worker
    for (;;) {
      if (worker.exited) throw new Error('worker exited before ready')
      signal.throwIfAborted()
      try {
        const probe=await fetch(origin+'/health',{headers,signal:AbortSignal.any([signal,AbortSignal.timeout(800)])})
        await probe.body?.cancel()
        if (probe.ok) return worker
      } catch { /* The model is still starting. */ }
      await delay(80,undefined,{signal})
    }
  }

  async function generate(messages,signal,client) {
    const started=Date.now()
    let phase='startup'
    clearTimeout(modelIdle)
    try {
      const warm=modelWorker&&!modelWorker.exited
      const {origin,headers}=warm?modelWorker:await startModel(signal)
      const readyMs=Date.now()-started
      phase='completion'
      const response=await fetch(origin+'/v1/chat/completions',{method:'POST',headers,signal,body:JSON.stringify({
        messages,stream:false,cache_prompt:true,temperature:0.45,top_p:0.9,max_tokens:30,repeat_penalty:1.09
      })})
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error('model HTTP '+response.status)
      }
      const data=await response.json()
      let text=data?.choices?.[0]?.message?.content
      if (typeof text!=='string'||!text.trim()) throw new Error('empty completion')
      if (data.choices[0].finish_reason==='length'&&!/[.!?]['”"]?\s*$/.test(text)) {
        const complete=text.match(/^[\s\S]*[.!?](?=\s|$)/)?.[0]
        if (!complete) throw new Error('incomplete completion')
        text=complete
      }
      console.info('[tico:model] ok warm=%s ready_ms=%d total_ms=%d',Boolean(warm),readyMs,Date.now()-started)
      modelIdle=setTimeout(()=>stopModel(),35000)
      modelIdle.unref()
      return text
    } catch (error) {
      if (!client.aborted) console.warn('[tico:model] failed phase=%s type=%s elapsed_ms=%d',phase,
        error.name==='TimeoutError'?'timeout':error.message==='memory guard'?'memory_guard':error.message==='worker exited before ready'?'worker_exit':'error',Date.now()-started)
      await stopModel()
      throw error
    }
  }

  function synthesize(text,signal) {
    return new Promise((resolve,reject)=>{
      // A single CPU avoids an ONNX thread pool sized for the whole host.
      const options=['--model',voice,'--config',config,'--output_raw','--sentence_silence','0.16','--length_scale','1.05']
      const child=spawn(cpu?'/usr/bin/taskset':piper,cpu?['-c',cpu,piper,...options]:options,
        {stdio:['pipe','pipe','ignore'],signal,env:{...process.env,OMP_NUM_THREADS:'1'}})
      const chunks=[]
      let bytes=0
      child.stdout.on('data',chunk=>{
        bytes+=chunk.length
        if (bytes>1800000) child.kill('SIGKILL')
        else chunks.push(chunk)
      })
      child.stdin.on('error',()=>{})
      child.on('error',error=>{
        // On cancellation, wait for close before another worker can start.
        if (!signal.aborted||!child.pid) reject(error)
      })
      child.once('close',status=>{
        if (signal.aborted) return reject(signal.reason)
        if (status!==0||bytes<1024||bytes%2||bytes>1800000) return reject(ticoSilence())
        resolve(wav(Buffer.concat(chunks,bytes)))
      })
      const spoken=text.replace(/\bPix\b/g,'píquis').replace(/\bPDV\b/g,'pê dê vê').replace(/\bOrlevet\b/g,'Orlevéti')
      child.stdin.end(spoken+'\n')
    })
  }

  function synthesizeFast(text,signal) {
    if (!existsSync(fastVoice)||quickVoices>=2) throw ticoSilence()
    quickVoices+=1
    const limit=AbortSignal.any([signal,AbortSignal.timeout(1800)])
    return new Promise((resolve,reject)=>{
      const child=spawn(fastVoice,['-v','pt-br','-s','164','-p','58','--stdout','--stdin'],
        {stdio:['pipe','pipe','ignore'],signal:limit})
      const chunks=[]
      let length=0
      child.stdout.on('data',chunk=>{
        length+=chunk.length
        if (length>1800000) child.kill('SIGKILL')
        else chunks.push(chunk)
      })
      child.stdin.on('error',()=>{})
      child.once('error',reject)
      child.once('close',status=>{
        quickVoices-=1
        if (status!==0||length<1024||length>1800000) return reject(ticoSilence())
        const audio=Buffer.concat(chunks,length)
        if (audio.toString('ascii',0,4)!=='RIFF'||audio.toString('ascii',36,40)!=='data') return reject(ticoSilence())
        // The streaming WAV uses placeholder sizes; make it seekable for Safari.
        audio.writeUInt32LE(length-8,4)
        audio.writeUInt32LE(length-44,40)
        resolve(audio)
      })
      const spoken=text.replace(/\bPix\b/gi,'píquis').replace(/\bPDV\b/g,'pê dê vê')
        .replace(/\bOrlevet\b/gi,'Orlevéti').replace(/\bNFC-e\b/gi,'ene efe cê é').replace(/\bNF-e\b/gi,'ene efe é')
      child.stdin.end(spoken+'\n')
    })
  }

  return {
    close(){ return stopModel() },
    answer(messages,signal) {
      const limit=AbortSignal.any([signal,AbortSignal.timeout(16000)])
      return schedule(()=>generate(messages,limit,signal),limit)
    },
    async voice(text,signal) {
      // Keep the natural voice when it starts promptly. The lightweight fallback
      // does not wait in the model queue and needs no external service.
      const quick=existsSync(fastVoice)
      if (!jobs&&!modelWorker) {
        const limit=AbortSignal.any([signal,AbortSignal.timeout(quick?1050:5000)])
        try { return await schedule(()=>synthesize(text,limit),limit) }
        catch (error) {
          signal.throwIfAborted()
          if (!quick) throw error
        }
      }
      return synthesizeFast(text,signal)
    }
  }
}
