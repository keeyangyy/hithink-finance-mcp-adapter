import test from 'node:test'
import assert from 'node:assert/strict'
import {authorize,permittedRedirect} from '../src/auth.ts'
for(const uri of ['https://chatgpt.com/connector_platform_oauth_redirect',
  'https://chatgpt.com/connector/oauth/abc','https://client.example/login/callback',
  'http://localhost:6274/oauth/callback','http://127.0.0.1:52831/oauth/callback',
  'http://[::1]:9090/callback']) test('allow registered '+uri,()=>assert.ok(permittedRedirect(uri)))

for(const uri of ['http://client.example/cb','http://localhost.example/cb','http://192.168.0.2/cb',
  'https://user@client.example/cb','https://client.example/cb#fragment','file:///tmp/cb',
  'https://a.example;bad/cb','javascript:alert(1)','invalid'])
  test('reject '+uri,()=>assert.ok(!permittedRedirect(uri)))

test('consent shows the recipient and checks the registered URI',async()=>{
  const origin='https://worker.example'
  const uri='http://127.0.0.1:52831/oauth/callback'
  const params=new URLSearchParams({redirect_uri:uri,client_id:'test',code_challenge:'a'.repeat(43),
    code_challenge_method:'S256',scope:'finance:read'})
  const env={ORIGIN:origin,OAUTH_PROVIDER:{
    parseAuthRequest:async()=>({scope:['finance:read'],clientId:'test'}),
    lookupClient:async()=>({clientName:'<script>',redirectUris:[uri]})
  }} as any
  const run=()=>authorize(new Request(origin+'/authorize?'+params),env)
  const res=await run()
  assert.equal(res.status,200)
  const html=await res.text()
  assert.ok(html.includes(uri) && html.includes('&lt;script&gt;'))
  params.set('redirect_uri','https://different.example/cb')
  assert.equal((await run()).status,403)
  params.append('redirect_uri',uri)
  assert.equal((await run()).status,403)
})
test('missing state rejected before any external call',async()=>{
  const origin='https://worker.example'
  assert.equal((await authorize(new Request(origin+'/callback?code=foo'),{ORIGIN:origin} as any)).status,403)
})
test('expired OAuth state rejected',async()=>{
  const origin='https://worker.example'
  const data='a'.repeat(43)+'.'+(Date.now()-601000)+'.?client_id=test'
  const state=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))).toString('base64url')
  const response=await authorize(new Request(origin+'/callback?code=test&state='+state,{
    headers:{Cookie:'__Host-adapter='+data}}),{ORIGIN:origin} as any)
  assert.equal(response.status,403)
})
test('GitHub identity outside allowlist is rejected',async()=>{
  const origin='https://worker.example'
  const data='a'.repeat(43)+'.'+Date.now()+'.?client_id=test'
  const state=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))).toString('base64url')
  const originalFetch=globalThis.fetch
  let completed=false
  globalThis.fetch=async(input)=>String(input).includes('access_token')
    ? Response.json({access_token:'fixture'}) : Response.json({id:2})
  try {
    const response=await authorize(new Request(origin+'/callback?code=test&state='+state,{
      headers:{Cookie:'__Host-adapter='+data}}),{
      ORIGIN:origin,GITHUB_CLIENT_ID:'fixture',GITHUB_CLIENT_SECRET:'fixture',ALLOWED_GITHUB_USER_ID:'1',
      OAUTH_PROVIDER:{parseAuthRequest:async()=>({scope:['finance:read']}),completeAuthorization:async()=>{completed=true}}
    } as any)
    assert.equal(response.status,403)
    assert.equal(completed,false)
  } finally {globalThis.fetch=originalFetch}
})
import {normalizeUpstream,parseRoutes,proxy} from '../src/proxy.ts'
const base='https://worker.example'
const upstream='https://fuyao.aicubes.cn'
const routes=parseRoutes('a-share,a-share-index,meta,fund,futures,options')
assert.equal(routes.size,6)
for(const path of routes) test(path,async()=>{
  const body=JSON.stringify({jsonrpc:'2.0',method:'tools/list',id:1})
  const request=new Request(base+path,{method:'POST',body,headers:{
    authorization:'Bearer fixture',cookie:'ignore','x-api-key':'wrong','mcp-session-id':'session'}})
  const res=await proxy(request,'test',upstream,routes,async(url,init)=>{
    assert.equal(url,upstream+path)
    assert.equal(init.redirect,'manual')
    assert.equal(init.headers.get('x-api-key'),'test')
    assert.equal(init.headers.get('authorization'),null)
    assert.equal(init.headers.get('cookie'),null)
    assert.equal(init.headers.get('mcp-session-id'),'session')
    assert.equal(await new Response(init.body).text(),body)
    return new Response('data: {}\n\n',{headers:{'content-type':'text/event-stream','set-cookie':'ignore'}})
  })
  assert.equal(res.headers.get('set-cookie'),null)
  assert.equal(res.headers.get('content-type'),'text/event-stream')
  assert.equal(await res.text(),'data: {}\n\n')
})
for(const status of [301,401,403,429,500]) test('upstream '+status,async()=>{
  const res=await proxy(new Request(base+'/mcp/meta'),'test',upstream,routes,async()=>new Response(null,{status}))
  assert.equal(res.status,status<429?502:status)
})
for(const path of ['/mcp/other','/mcp/meta?url=evil','/mcp/meta/extra']) test('deny '+path,async()=>{
  assert.equal((await proxy(new Request(base+path),'test',upstream,routes,async()=>assert.fail())).status,404)
})
test('configured upstream and routes can be swapped',async()=>{
  const custom=parseRoutes('docs,search')
  assert.ok(!custom.has('/mcp/meta'))
  const res=await proxy(new Request(base+'/mcp/docs'),'test','https://upstream.example',custom,async(url)=>{
    assert.equal(url,'https://upstream.example/mcp/docs')
    return new Response('ok')
  })
  assert.equal(res.status,200)
  assert.equal((await proxy(new Request(base+'/mcp/meta'),'test','https://upstream.example',custom,async()=>assert.fail())).status,404)
})
test('invalid upstream or route config is rejected',()=>{
  assert.throws(()=>parseRoutes(''))
  assert.throws(()=>parseRoutes('docs,../admin'))
  assert.throws(()=>normalizeUpstream('http://upstream.example'))
  assert.throws(()=>normalizeUpstream('https://upstream.example/path'))
  assert.throws(()=>normalizeUpstream(''))
  assert.equal(normalizeUpstream('https://upstream.example/'),'https://upstream.example')
})
