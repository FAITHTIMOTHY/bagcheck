import { handleCoinGeckoRequest } from "../server/coingecko.js";

export const config = { runtime: "edge" };

export default function handler(request: Request): Promise<Response> {
  return handleCoinGeckoRequest(request, process.env.COINGECKO_API_KEY);
}
