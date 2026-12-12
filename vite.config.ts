import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleAlertsRequest } from "./server/alerts";
import { handleCoinGeckoRequest } from "./server/coingecko";
import { handleRpcRequest } from "./server/rpc";
import { handleSwapRequest } from "./server/swap";

type Handler = (request: Request) => Promise<Response>;

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

// Runs the same handlers as the Vercel functions in api/, so dev matches production.
function apiDevServer(mode: string): Plugin {
  return {
    name: "api-dev-server",
    configureServer(server) {
      const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
      const routes: Record<string, Handler> = {
        "/api/coingecko": (request) => handleCoinGeckoRequest(request, env.COINGECKO_API_KEY),
        "/api/rpc": (request) => handleRpcRequest(request, env.SOLANA_RPC_URL),
        "/api/alerts": (request) => handleAlertsRequest(request, env),
        "/api/swap": (request) => handleSwapRequest(request, env),
      };
      for (const [path, handle] of Object.entries(routes)) {
        server.middlewares.use(path, (req: IncomingMessage, res: ServerResponse) => {
          void (async () => {
            try {
              const method = req.method ?? "GET";
              const body = method === "GET" || method === "HEAD" ? undefined : await readBody(req);
              const response = await handle(new Request(new URL(req.url ?? "/", "http://localhost"), { method, body }));
              res.statusCode = response.status;
              response.headers.forEach((value, name) => res.setHeader(name, value));
              res.end(await response.text());
            } catch (reason) {
              server.config.logger.error(reason instanceof Error ? reason.message : `${path} failed.`);
              if (res.headersSent) return;
              res.statusCode = 502;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ error: "API request failed. Check the dev server logs." }));
            }
          })();
        });
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), apiDevServer(mode)],
  // Matches APP_URL's default, so alert links point at the running dev server.
  server: { port: 5199 },
}));
