export const argusEndpoints = [
  'https://arguspay.com.br',
  'https://argus-payments-oregon-testes.onrender.com',
  'https://argus-payments-b2b-misticpay.onrender.com'
]

export function argusPay(fetcher=fetch) {
  async function request(config,path,payload,requestKey) {
    if (!argusEndpoints.includes(config.endpoint)) throw new Error('Argus endpoint unavailable')
    const headers={'Accept':'application/json','X-Argus-Key':config.key,'X-Argus-Secret':config.secret}
    if (payload) Object.assign(headers,{'Content-Type':'application/json','Idempotency-Key':requestKey})
    const response=await fetcher(config.endpoint+'/api/v2/pix/charges'+path,{
      headers,method:payload?'POST':'GET',body:payload?JSON.stringify(payload):undefined,
      redirect:'error',signal:AbortSignal.timeout(8500)
    })
    if (!response.ok) {
      await response.body?.cancel()
      // Authentication and request validation errors occur before a charge can be created.
      return {rejected:payload&&[400,401,403,422].includes(response.status)}
    }
    const parts=[]
    let size=0
    for await (const part of response.body) {
      size+=part.length
      if (size>300000) throw new Error('Argus response exceeds limit')
      parts.push(part)
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  }
  return {
    create:(config,payload,key)=>request(config,'',payload,key),
    status:(config,id)=>request(config,'/'+encodeURIComponent(id))
  }
}
