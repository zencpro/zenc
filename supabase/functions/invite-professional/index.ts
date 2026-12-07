import { createReporter, withMonitoring } from "../_shared/monitoring.ts";
import { handleInvite } from "./handler.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const report = createReporter({ dsn: Deno.env.get("SENTRY_DSN_FUNCTIONS"), environment: Deno.env.get("SENTRY_ENVIRONMENT") ?? "dev" });

Deno.serve(withMonitoring((request) => handleInvite(request, { env: (name) => Deno.env.get(name), fetch }), report));
