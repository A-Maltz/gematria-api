// Worker entry point. The API itself is in app.ts.
import { handle, type Env } from "./app";
import { neonQuery } from "./db";

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, neonQuery(env.DATABASE_URL));
  },
};
