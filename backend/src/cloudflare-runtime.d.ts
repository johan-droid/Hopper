declare module 'cloudflare:node' {
  import type { Server } from 'node:http';
  export function handleAsNodeRequest(port: number, request: globalThis.Request): Promise<globalThis.Response>;
  export function httpServerHandler(options: { port: number } | Server): {
    fetch(request: globalThis.Request, env?: unknown, ctx?: unknown): Promise<globalThis.Response>;
  };
}
