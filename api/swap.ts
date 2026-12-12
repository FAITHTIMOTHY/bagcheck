import { handleSwapRequest } from "../server/swap.js";
import { rateLimit } from "../server/ratelimit.js";

export const config = { runtime: "edge" };

export default async function handler(request: Request): Promise<Response> {
  return (await rateLimit(request, process.env, "swap", 20)) ?? handleSwapRequest(request, process.env);
}
