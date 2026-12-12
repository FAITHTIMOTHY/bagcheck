import { handleCronRequest } from "../server/alerts.js";

// Node runtime: the check can take longer than an edge function's response window.
export const config = { maxDuration: 60 };

export function GET(request: Request): Promise<Response> {
  return handleCronRequest(request, process.env);
}
