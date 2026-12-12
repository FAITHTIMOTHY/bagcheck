import { handleRpcRequest } from "../server/rpc";

export const config = { runtime: "edge" };

export default function handler(request: Request): Promise<Response> {
  return handleRpcRequest(request, process.env.SOLANA_RPC_URL);
}
