/** The Pages side: caches shared reads and passes the rest to the chain. */
export interface ChainNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}
export interface PagesContext {
  request: Request;
  env: { CHAIN?: ChainNamespace };
  waitUntil(work: Promise<unknown>): void;
}
const offline = () =>
  new Response(
    JSON.stringify({ error: "offline", message: "The coin server is offline." }),
    { status: 503, headers: { "Content-Type": "application/json" } },
  );
export async function forward(request: Request, chain?: ChainNamespace) {
  if (!chain) return offline();
  try {
    return await chain.get(chain.idFromName("main")).fetch(request);
  } catch (error) {
    // A free-plan limit or a restart: the game carries on without coins.
    console.error(error);
    return offline();
  }
}
export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const cacheable =
    request.method === "GET" && !request.headers.has("Authorization");
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (!cacheable || !cache) return forward(request, env.CHAIN);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await forward(request, env.CHAIN);
  if (response.ok && response.headers.get("Cache-Control")?.startsWith("public"))
    context.waitUntil(cache.put(request, response.clone()));
  return response;
}
