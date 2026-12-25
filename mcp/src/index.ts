// Worker entry point. The MCP server itself is in server.ts.
import { handle, type Env } from "./server";

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env);
  },
};
