import { OAuthAuthorizationServer, OAuthResourceServer } from '@cloudflare/workers-oauth-provider'
import { authorize,type Env } from './auth.ts'
import { normalizeUpstream, parseRoutes, proxy } from './proxy.ts'

export default {
  async fetch(req:Request,env:Env,ctx:ExecutionContext) {
    const url=new URL(req.url)
    if(url.origin!==env.ORIGIN || !env.UPSTREAM || !env.ROUTES ||
      !env.GITHUB_CLIENT_ID || !/^\d+$/.test(env.ALLOWED_GITHUB_USER_ID))
      return new Response('Not configured',{status:503})
    let routes:Set<string>
    let upstream:string
    try { routes=parseRoutes(env.ROUTES); upstream=normalizeUpstream(env.UPSTREAM) }
    catch { return new Response('Not configured',{status:503}) }
    // Keep the original audience for existing ChatGPT grants. Desktop clients
    // such as Reasonix require metadata matching the exact configured endpoint.
    const root=env.ORIGIN+'/mcp'
    const server=new OAuthAuthorizationServer<Env>({
      issuer:env.ORIGIN, clientRegistrationEndpoint:'/oauth/register',
      scopesSupported:['finance:read','offline_access'],
      resources:[root,...Array.from(routes,path=>env.ORIGIN+path)],
      defaultResource:root, legacyGrantResource:root
    })
    async function dispatch() {
      if(url.pathname==='/authorize' || url.pathname==='/callback') {
        if(!env.GITHUB_CLIENT_SECRET) return new Response('Login not configured',{status:503})
        try {return await authorize(req,{...env,OAUTH_PROVIDER:server.getOAuthApi(env)})}
        catch {return new Response('Authorization failed',{status:400})}
      }
      const prefix='/.well-known/oauth-protected-resource'
      const path=url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname
      if(path!=='/mcp' && !routes.has(path)) return server.fetch(req,env,ctx)
      const resource=(audience:string)=>new OAuthResourceServer<Env,{userId:string}>({
        resourceMetadata:{resource:audience,authorization_servers:[env.ORIGIN]},
        requiredScopes:['finance:read'],
        validateToken:()=>(target,token)=>server.validateToken(target,token,env),
        handler:{async fetch(request,bindings,context) {
          if(!routes.has(path) || context.props?.userId!==bindings.ALLOWED_GITHUB_USER_ID)
            return new Response('Forbidden',{status:403})
          if(!bindings.HITHINK_FINANCE_API_KEY) return new Response('Upstream not configured',{status:503})
          return proxy(request,bindings.HITHINK_FINANCE_API_KEY,upstream,routes)
        }}
      })
      const response=await resource(env.ORIGIN+path).fetch(req,env,ctx)
      if(response.status===401 && routes.has(path) && req.headers.has('Authorization')) {
        // A pre-migration grant can cover the parent /mcp resource only.
        const legacy=await resource(root).fetch(req,env,ctx)
        if(legacy.status!==401) return legacy
      }
      return response
    }
    try {
      const res=await dispatch()
      const headers=new Headers(res.headers)
      headers.set('Cache-Control','no-store')
      return new Response(res.body,{status:res.status,headers})
    } catch {return new Response('Service unavailable',{status:503})}
  }
}
