export interface Env {
  ASSETS: Fetcher;
  DB?: D1Database;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      if (!env.DB) {
        return Response.json(
          {
            ok: false,
            message: "Hello World from ArcadeApp Worker",
            db: "not_bound",
          },
          { status: 503 }
        );
      }

      try {
        const tablesResult = await env.DB.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('games', 'events')"
        ).all<{ name: string }>();

        const tableNames = new Set(tablesResult.results.map((r) => r.name));
        if (!tableNames.has("games") || !tableNames.has("events")) {
          return Response.json(
            {
              ok: false,
              message: "D1 connected, schema not applied yet",
              db: "missing_tables",
              tables: Array.from(tableNames),
            },
            { status: 503 }
          );
        }

        const counts = await env.DB.prepare(
          "SELECT (SELECT COUNT(*) FROM games) AS gamesCount, (SELECT COUNT(*) FROM events) AS eventsCount"
        ).first<{ gamesCount: number; eventsCount: number }>();

        return Response.json({
          ok: true,
          message: "Hello World from ArcadeApp Worker",
          db: "connected",
          gamesCount: counts?.gamesCount ?? 0,
          eventsCount: counts?.eventsCount ?? 0,
        });
      } catch (err) {
        return Response.json(
          {
            ok: false,
            message: "D1 health check failed",
            error: err instanceof Error ? err.message : String(err),
          },
          { status: 500 }
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
};
