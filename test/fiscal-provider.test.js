import assert from 'node:assert/strict'
import { test } from 'node:test'
import { focusProvider } from '../src/fiscal-provider.js'

test('routes Focus requests to the chosen environment and keeps credentials off other hosts', async () => {
  const requests=[]
  const provider=focusProvider(async (url,options)=>{
    requests.push([url.href,options])
    return new Response(JSON.stringify({status:'processando_autorizacao'}),{status:202})
  })
  const body={cnpj_emitente:'11444777000161',serie:'2',numero:'50'}
  await provider.emit('homologacao','token-hml','nfce','ref',body)
  await provider.consult('producao','token-prd','nfe','ref')
  await assert.rejects(()=>provider.download('homologacao','token-hml','//unexpected.example/xml'))
  assert.equal(requests.length,2)
  assert.equal(requests[0][0],'https://homologacao.focusnfe.com.br/v2/nfce?ref=ref')
  assert.equal(requests[0][1].method,'POST')
  assert.equal(requests[0][1].redirect,'error')
  assert.equal(requests[0][1].headers.Authorization,'Basic '+Buffer.from('token-hml:').toString('base64'))
  assert.deepEqual(JSON.parse(requests[0][1].body),body)
  assert.equal(requests[1][0],'https://api.focusnfe.com.br/v2/nfe/ref')
})
