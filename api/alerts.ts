import { handleAlertsRequest } from "../server/alerts.js";
import { rateLimit } from "../server/ratelimit.js";

export const config = { runtime: "edge" };

export default async function handler(request: Request): Promise<Response> {
  return (await rateLimit(request, process.env, "alerts", 10)) ?? handleAlertsRequest(request, process.env);
}
