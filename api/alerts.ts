import { handleAlertsRequest } from "../server/alerts";

export const config = { runtime: "edge" };

export default function handler(request: Request): Promise<Response> {
  return handleAlertsRequest(request, process.env);
}
