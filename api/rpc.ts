import { handleRpcRequest } from "../server/rpc.js";
import { rateLimit } from "../server/ratelimit.js";

export const config = { runtime: "edge" };

export default async function handler(request: Request): Promise<Response> {
  return (await rateLimit(request, process.env, "rpc", 60)) ?? handleRpcRequest(request, process.env.SOLANA_RPC_URL);
}
