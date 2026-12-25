import test from 'node:test'
import assert from 'node:assert/strict'
import {authorize,permittedRedirect} from '../src/auth.ts'
test('callback host and local isolation',()=>{
  assert.ok(permittedRedirect('https://chatgpt.com/connector/oauth/abc',false))
  assert.ok(!permittedRedirect('https://chatgpt.com.evil.invalid/connector/oauth/abc',false))
  assert.ok(!permittedRedirect('http://localhost:6274/oauth/callback',false))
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
import {proxy,routes} from '../src/proxy.ts'
const base='https://worker.example'
assert.equal(routes.size,6)
for(const path of routes) test(path,async()=>{
  const body=JSON.stringify({jsonrpc:'2.0',method:'tools/list',id:1})
  const request=new Request(base+path,{method:'POST',body,headers:{
    authorization:'Bearer fixture',cookie:'ignore','x-api-key':'wrong','mcp-session-id':'session'}})
  const res=await proxy(request,'test',async(url,init)=>{
    assert.equal(url,'https://fuyao.aicubes.cn'+path)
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
  const res=await proxy(new Request(base+'/mcp/meta'),'test',async()=>new Response(null,{status}))
  assert.equal(res.status,status<429?502:status)
})
for(const path of ['/mcp/other','/mcp/meta?url=evil','/mcp/meta/extra']) test('deny '+path,async()=>{
  assert.equal((await proxy(new Request(base+path),'test',async()=>assert.fail())).status,404)
})
