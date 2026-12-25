export const routes = new Set(['a-share','a-share-index','meta','fund','futures','options']
  .map(domain => '/mcp/' + domain))

function select(source: Headers, names: string[]) {
  const headers = new Headers()
  for (const name of names) {
    const value = source.get(name)
    if (value !== null) headers.set(name, value)
  }
  return headers
}

export async function proxy(request: Request, key: string, send = fetch) {
  const url = new URL(request.url)
  if (!routes.has(url.pathname) || url.search) return new Response(null,{status:404})
  if (!['GET','POST','DELETE'].includes(request.method)) return new Response(null,{status:405})
  const common = ['content-type','mcp-session-id','mcp-protocol-version']
  const headers = select(request.headers,[...common,'accept','last-event-id'])
  headers.set('X-api-key',key)
  // Some upstream nodes return 413 for chunked POST even on a small tools/list.
  // Send known-length bytes, while keeping the response (including SSE) streamed.
  const body = request.body ? await request.arrayBuffer() : null
  const upstream = await send('https://fuyao.aicubes.cn'+url.pathname,{
    method:request.method,headers,body,redirect:'manual',cache:'no-store'
  })
  // Upstream key failures must not trigger another ChatGPT OAuth flow.
  if (upstream.status === 401 || upstream.status === 403 ||
      (upstream.status >= 300 && upstream.status < 400)) {
    return new Response('Upstream authorization or redirect rejected',{status:502})
  }
  return new Response(upstream.body,{status:upstream.status,
    headers:select(upstream.headers,[...common,'retry-after','allow'])})
}
