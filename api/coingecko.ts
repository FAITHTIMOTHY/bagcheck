import { handleCoinGeckoRequest } from "../server/coingecko.js";
import { rateLimit } from "../server/ratelimit.js";

export const config = { runtime: "edge" };

export default async function handler(request: Request): Promise<Response> {
  return (await rateLimit(request, process.env, "coingecko", 90)) ?? handleCoinGeckoRequest(request, process.env.COINGECKO_API_KEY);
}
