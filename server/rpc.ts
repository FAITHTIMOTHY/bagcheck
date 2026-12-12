// Read-only Solana RPC proxy. Keeps a private RPC URL (with its API key) on the server,
// allows only the methods the app needs, and retries the public RPC's intermittent 403/429s.

const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";
const ALLOWED_METHODS = new Set(["getBalance", "getTokenAccountsByOwner"]);
const ATTEMPTS = 3;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function callSolanaRpc(method: string, params: unknown[], rpcUrl?: string): Promise<unknown> {
  const url = rpcUrl || PUBLIC_RPC;
  let lastError = "Solana RPC request failed.";
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
    } catch {
      lastError = "Could not reach the Solana RPC.";
      continue;
    }
    const payload: unknown = await response.json().catch(() => null);
    const rpcError = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    const retryable = response.status === 403 || response.status === 429 || response.status >= 500 ||
      (rpcError !== null && (rpcError.code === 403 || rpcError.code === 429));
    if (retryable) {
      lastError = `Solana RPC is busy (HTTP ${response.status}). Retry in a moment.`;
      continue;
    }
    if (rpcError) throw new Error(typeof rpcError.message === "string" ? rpcError.message : "Solana RPC returned an error.");
    if (!response.ok || !isRecord(payload)) throw new Error(`Solana RPC returned HTTP ${response.status}.`);
    return payload.result;
  }
  throw new Error(lastError);
}

export async function handleRpcRequest(request: Request, rpcUrl?: string): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Only POST requests are supported." }, 405);
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || typeof body.method !== "string" || !Array.isArray(body.params)) {
    return json({ error: "Send { method, params }." }, 400);
  }
  if (!ALLOWED_METHODS.has(body.method)) return json({ error: `Method ${body.method} is not allowed.` }, 403);
  try {
    return json({ result: await callSolanaRpc(body.method, body.params, rpcUrl) });
  } catch (reason) {
    return json({ error: reason instanceof Error ? reason.message : "Solana RPC request failed." }, 502);
  }
}
