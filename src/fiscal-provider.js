const hosts = {
  producao:'https://api.focusnfe.com.br',
  homologacao:'https://homologacao.focusnfe.com.br'
}

export class FiscalProviderError extends Error {
  constructor(status, result) {
    super('A Focus NFe não confirmou a operação.')
    this.statusCode = status
    this.result = result
  }
}

export function focusProvider(transport = fetch) {
  async function request(environment, token, path, options = {}) {
    const base = hosts[environment]
    if (!base || !token) throw new FiscalProviderError(401)
    const target = new URL(path, base)
    if (target.origin !== base || target.username || target.password) throw new FiscalProviderError(502)
    const response = await transport(target, {
      method:options.method || 'GET',
      redirect:'error',
      signal:AbortSignal.timeout(12000),
      headers:{
        Authorization:'Basic '+Buffer.from(token+':').toString('base64'),
        Accept:options.file ? 'application/xml, application/pdf' : 'application/json',
        ...(options.body ? {'Content-Type':'application/json'} : {})
      },
      body:options.body ? JSON.stringify(options.body) : undefined
    })
    if (!response.ok) {
      const result=response.status===422 && !options.file ? await response.json().catch(()=>null) : null
      throw new FiscalProviderError(response.status,result)
    }
    if (options.file) {
      const limit=10*1024*1024
      const chunks=[]
      let length=0
      for await (const chunk of response.body) {
        length+=chunk.length
        if (length>limit) throw new FiscalProviderError(413)
        chunks.push(Buffer.from(chunk))
      }
      return Buffer.concat(chunks,length)
    }
    return response.json()
  }
  return {
    company:(token,id)=>request('producao',token,'/v2/empresas/'+id),
    sync:(token,id,body)=>request('producao',token,'/v2/empresas/'+id,{method:'PUT',body}),
    emit:(environment,token,model,reference,body)=>request(environment,token,
      '/v2/'+model+'?ref='+encodeURIComponent(reference),{method:'POST',body}),
    consult:(environment,token,model,reference)=>request(environment,token,'/v2/'+model+'/'+encodeURIComponent(reference)),
    download:(environment,token,path)=>request(environment,token,path,{file:true})
  }
}
