import { handleSwapRequest } from "../server/swap";

export const config = { runtime: "edge" };

export default function handler(request: Request): Promise<Response> {
  return handleSwapRequest(request, process.env);
}
