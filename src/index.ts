import { OAuthProvider } from '@cloudflare/workers-oauth-provider'
import { authorize,type Env } from './auth.ts'
import { proxy, routes } from './proxy.ts'

export default {
  async fetch(req:Request,env:Env,ctx:ExecutionContext) {
    const url=new URL(req.url)
    if(url.origin!==env.ORIGIN ||
      !env.GITHUB_CLIENT_ID || !/^\d+$/.test(env.ALLOWED_GITHUB_USER_ID))
      return new Response('Not configured',{status:503})
    const provider=new OAuthProvider<Env>({
      apiRoute:'/mcp', authorizeEndpoint:'/authorize', tokenEndpoint:'/oauth/token',
      clientRegistrationEndpoint:'/oauth/register',
      scopesSupported:['finance:read','offline_access'],requiredScopes:['finance:read'],
      resourceMetadata:{resource:env.ORIGIN+'/mcp',authorization_servers:[env.ORIGIN]},
      defaultHandler:{async fetch(request,bindings){
        if(!bindings.GITHUB_CLIENT_SECRET) return new Response('Login not configured',{status:503})
        try {return await authorize(request,bindings)}
        catch {return new Response('Authorization failed',{status:400})}
      }},
      apiHandler:{async fetch(request,bindings,context) {
        if(!routes.has(new URL(request.url).pathname) ||
          (context.props as {userId?:string}|undefined)?.userId!==bindings.ALLOWED_GITHUB_USER_ID)
          return new Response('Forbidden',{status:403})
        if(!bindings.HITHINK_FINANCE_API_KEY) return new Response('Upstream not configured',{status:503})
        return proxy(request,bindings.HITHINK_FINANCE_API_KEY)
      }}
    })
    try {
      const res=await provider.fetch(req,env,ctx)
      const headers=new Headers(res.headers)
      headers.set('Cache-Control','no-store')
      return new Response(res.body,{status:res.status,headers})
    } catch {return new Response('Service unavailable',{status:503})}
  }
}
