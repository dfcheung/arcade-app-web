export interface Env {
  ASSETS: Fetcher;
  DB?: D1Database;
}

interface GameRow {
  id: number;
  name: string;
  type: number;
  created_at: string;
}

interface GameSummaryRow {
  id: number;
  name: string;
  type: number;
  eventCount: number;
  bestScore: number | null;
  bestScoreTime: string | null;
  mostRecentScoreTime: string | null;
}

interface EventRow {
  id: number;
  game_id: number;
  score: number;
  timestamp: string;
}

function jsonError(message: string, status = 400): Response {
  return Response.json({ ok: false, error: message }, { status });
}

function formatIsoNoMillis(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function parseImportLine(rawLine: string): {
  name: string;
  score: number;
  timestamp: string;
  epochMs: number;
} | null {
  const line = rawLine.trim();
  if (!line) return null;

  const lastComma = line.lastIndexOf(",");
  if (lastComma <= 0) return null;
  const secondLastComma = line.lastIndexOf(",", lastComma - 1);
  if (secondLastComma <= 0) return null;

  const name = line.slice(0, secondLastComma).trim();
  const scoreStr = line.slice(secondLastComma + 1, lastComma).trim();
  const timestamp = line.slice(lastComma + 1).trim();

  if (!name || !scoreStr || !timestamp) return null;

  const score = Number(scoreStr);
  if (!Number.isInteger(score)) return null;

  const epochMs = Date.parse(timestamp);
  if (Number.isNaN(epochMs)) return null;

  return { name, score, timestamp, epochMs };
}

function getCutoffMs(filter: string | null): number | null {
  const now = Date.now();
  switch (filter) {
    case "1y":
      return now - 365 * 24 * 60 * 60 * 1000;
    case "1m":
      return now - 30 * 24 * 60 * 60 * 1000;
    case "ytd": {
      const year = new Date(now).getUTCFullYear();
      return Date.UTC(year, 0, 1, 0, 0, 0);
    }
    case "all":
    case null:
    case "":
      return null;
    default:
      return null;
  }
}

async function runBatched(db: D1Database, statements: D1PreparedStatement[], chunkSize = 100): Promise<void> {
  for (let i = 0; i < statements.length; i += chunkSize) {
    const chunk = statements.slice(i, i + chunkSize);
    if (chunk.length > 0) {
      await db.batch(chunk);
    }
  }
}

async function handleApi(request: Request, db: D1Database): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // Health check
  if (path === "/api/health" && method === "GET") {
    const tablesResult = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('games', 'events')")
      .all<{ name: string }>();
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

    const counts = await db
      .prepare("SELECT (SELECT COUNT(*) FROM games) AS gamesCount, (SELECT COUNT(*) FROM events) AS eventsCount")
      .first<{ gamesCount: number; eventsCount: number }>();

    return Response.json({
      ok: true,
      message: "Hello World from ArcadeApp Worker",
      db: "connected",
      gamesCount: counts?.gamesCount ?? 0,
      eventsCount: counts?.eventsCount ?? 0,
    });
  }

  // GET /api/games
  if (path === "/api/games" && method === "GET") {
    const result = await db
      .prepare(
        `SELECT
          g.id,
          g.name,
          g.type,
          COUNT(e.id) AS eventCount,
          MAX(e.score) AS bestScore,
          MAX(e.timestamp) AS mostRecentScoreTime,
          (
            SELECT e2.timestamp
            FROM events e2
            WHERE e2.game_id = g.id
            ORDER BY e2.score DESC, e2.timestamp DESC
            LIMIT 1
          ) AS bestScoreTime
        FROM games g
        LEFT JOIN events e ON e.game_id = g.id
        GROUP BY g.id
        ORDER BY g.name ASC`
      )
      .all<GameSummaryRow>();

    return Response.json({ ok: true, games: result.results });
  }

  // POST /api/games
  if (path === "/api/games" && method === "POST") {
    const body = (await request.json().catch(() => null)) as { name?: unknown; type?: unknown } | null;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const type = typeof body?.type === "number" && Number.isInteger(body.type) ? body.type : 0;

    if (!name) {
      return jsonError("Game name is required", 400);
    }

    const existing = await db.prepare("SELECT id, name, type, created_at FROM games WHERE name = ?").bind(name).first<GameRow>();
    if (existing) {
      return jsonError("A game with that name already exists", 409);
    }

    const createdAt = formatIsoNoMillis(new Date());
    const inserted = await db
      .prepare("INSERT INTO games (name, type, created_at) VALUES (?, ?, ?) RETURNING id, name, type, created_at")
      .bind(name, type, createdAt)
      .first<GameRow>();

    return Response.json({ ok: true, game: inserted }, { status: 201 });
  }

  // /api/games/:id
  const gameMatch = path.match(/^\/api\/games\/(\d+)$/);
  if (gameMatch) {
    const gameId = Number(gameMatch[1]);

    if (method === "PATCH") {
      const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      if (!name) {
        return jsonError("Game name is required", 400);
      }

      const conflict = await db.prepare("SELECT id FROM games WHERE name = ? AND id != ?").bind(name, gameId).first<{ id: number }>();
      if (conflict) {
        return jsonError("A game with that name already exists", 409);
      }

      const updated = await db
        .prepare("UPDATE games SET name = ? WHERE id = ? RETURNING id, name, type, created_at")
        .bind(name, gameId)
        .first<GameRow>();
      if (!updated) {
        return jsonError("Game not found", 404);
      }
      return Response.json({ ok: true, game: updated });
    }

    if (method === "DELETE") {
      const existing = await db.prepare("SELECT id FROM games WHERE id = ?").bind(gameId).first<{ id: number }>();
      if (!existing) {
        return jsonError("Game not found", 404);
      }

      await db.batch([
        db.prepare("DELETE FROM events WHERE game_id = ?").bind(gameId),
        db.prepare("DELETE FROM games WHERE id = ?").bind(gameId),
      ]);
      return Response.json({ ok: true });
    }
  }

  // /api/games/:id/events
  const gameEventsMatch = path.match(/^\/api\/games\/(\d+)\/events$/);
  if (gameEventsMatch) {
    const gameId = Number(gameEventsMatch[1]);

    if (method === "GET") {
      const game = await db.prepare("SELECT id, name, type, created_at FROM games WHERE id = ?").bind(gameId).first<GameRow>();
      if (!game) {
        return jsonError("Game not found", 404);
      }

      const rows = await db
        .prepare("SELECT id, game_id, score, timestamp FROM events WHERE game_id = ?")
        .bind(gameId)
        .all<EventRow>();

      const cutoffMs = getCutoffMs(url.searchParams.get("filter"));
      const filtered = rows.results
        .filter((e) => {
          if (cutoffMs === null) return true;
          const ms = Date.parse(e.timestamp);
          return !Number.isNaN(ms) && ms >= cutoffMs;
        })
        .sort((a, b) => {
          if (a.score !== b.score) return b.score - a.score;
          return Date.parse(b.timestamp) - Date.parse(a.timestamp);
        });

      return Response.json({ ok: true, game, events: filtered });
    }

    if (method === "POST") {
      const game = await db.prepare("SELECT id FROM games WHERE id = ?").bind(gameId).first<{ id: number }>();
      if (!game) {
        return jsonError("Game not found", 404);
      }

      const body = (await request.json().catch(() => null)) as { score?: unknown; timestamp?: unknown } | null;
      const score = typeof body?.score === "number" ? body.score : Number(body?.score);
      if (!Number.isInteger(score) || score <= 0) {
        return jsonError("Score must be a positive integer", 400);
      }

      let timestamp: string;
      if (typeof body?.timestamp === "string" && body.timestamp.trim()) {
        const parsedMs = Date.parse(body.timestamp.trim());
        if (Number.isNaN(parsedMs)) {
          return jsonError("Invalid timestamp", 400);
        }
        timestamp = formatIsoNoMillis(new Date(parsedMs));
      } else {
        timestamp = formatIsoNoMillis(new Date());
      }

      const inserted = await db
        .prepare("INSERT INTO events (game_id, score, timestamp) VALUES (?, ?, ?) RETURNING id, game_id, score, timestamp")
        .bind(gameId, score, timestamp)
        .first<EventRow>();

      return Response.json({ ok: true, event: inserted }, { status: 201 });
    }
  }

  // /api/events/:id
  const eventMatch = path.match(/^\/api\/events\/(\d+)$/);
  if (eventMatch) {
    const eventId = Number(eventMatch[1]);

    if (method === "PATCH") {
      const existing = await db.prepare("SELECT id, game_id, score, timestamp FROM events WHERE id = ?").bind(eventId).first<EventRow>();
      if (!existing) {
        return jsonError("Event not found", 404);
      }

      const body = (await request.json().catch(() => null)) as { score?: unknown; timestamp?: unknown } | null;
      let score = existing.score;
      if (body?.score !== undefined) {
        const parsedScore = typeof body.score === "number" ? body.score : Number(body.score);
        if (!Number.isInteger(parsedScore) || parsedScore <= 0) {
          return jsonError("Score must be a positive integer", 400);
        }
        score = parsedScore;
      }

      let timestamp = existing.timestamp;
      if (typeof body?.timestamp === "string" && body.timestamp.trim()) {
        const parsedMs = Date.parse(body.timestamp.trim());
        if (Number.isNaN(parsedMs)) {
          return jsonError("Invalid timestamp", 400);
        }
        timestamp = formatIsoNoMillis(new Date(parsedMs));
      }

      const updated = await db
        .prepare("UPDATE events SET score = ?, timestamp = ? WHERE id = ? RETURNING id, game_id, score, timestamp")
        .bind(score, timestamp, eventId)
        .first<EventRow>();

      return Response.json({ ok: true, event: updated });
    }

    if (method === "DELETE") {
      const existing = await db.prepare("SELECT id FROM events WHERE id = ?").bind(eventId).first<{ id: number }>();
      if (!existing) {
        return jsonError("Event not found", 404);
      }

      await db.prepare("DELETE FROM events WHERE id = ?").bind(eventId).run();
      return Response.json({ ok: true });
    }
  }

  // POST /api/import (accepts JSON { text } or plain text data2.txt lines)
  if (path === "/api/import" && method === "POST") {
    const contentType = request.headers.get("content-type") ?? "";
    let rawText = "";
    if (contentType.includes("application/json")) {
      const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
      rawText = typeof body?.text === "string" ? body.text : "";
    } else {
      rawText = await request.text();
    }

    const lines = rawText.split(/\r?\n/);
    const parsedEntries: Array<{ name: string; score: number; timestamp: string; epochMs: number }> = [];
    const errors: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;
      const parsed = parseImportLine(trimmed);
      if (!parsed) {
        errors.push(`Line ${i + 1}: invalid format (${trimmed})`);
        continue;
      }
      parsedEntries.push(parsed);
    }

    if (parsedEntries.length === 0) {
      return jsonError(errors[0] ?? "No valid entries found to import", 400);
    }

    const uniqueNames = Array.from(new Set(parsedEntries.map((e) => e.name)));
    const insertGameStmts = uniqueNames.map((name) =>
      db.prepare("INSERT OR IGNORE INTO games (name) VALUES (?)").bind(name)
    );
    await runBatched(db, insertGameStmts);

    const gamesResult = await db.prepare("SELECT id, name FROM games").all<{ id: number; name: string }>();
    const gameIdByName = new Map<string, number>();
    for (const g of gamesResult.results) {
      gameIdByName.set(g.name, g.id);
    }

    const existingEventsResult = await db
      .prepare("SELECT id, game_id, score, timestamp FROM events")
      .all<EventRow>();

    const existingEventByKey = new Map<string, { id: number; score: number }>();
    for (const ev of existingEventsResult.results) {
      const ms = Date.parse(ev.timestamp);
      const timeKey = Number.isNaN(ms) ? ev.timestamp : String(ms);
      existingEventByKey.set(`${ev.game_id}\0${timeKey}`, { id: ev.id, score: ev.score });
    }

    const mutationStmts: D1PreparedStatement[] = [];
    let created = 0;
    let updated = 0;
    let unchanged = 0;

    for (const entry of parsedEntries) {
      const gameId = gameIdByName.get(entry.name);
      if (gameId === undefined) continue;

      const key = `${gameId}\0${entry.epochMs}`;
      const existing = existingEventByKey.get(key);
      if (existing) {
        if (existing.id > 0 && existing.score !== entry.score) {
          mutationStmts.push(
            db.prepare("UPDATE events SET score = ? WHERE id = ?").bind(entry.score, existing.id)
          );
          existing.score = entry.score;
          updated++;
        } else {
          unchanged++;
        }
      } else {
        mutationStmts.push(
          db
            .prepare("INSERT INTO events (game_id, score, timestamp) VALUES (?, ?, ?)")
            .bind(gameId, entry.score, entry.timestamp)
        );
        existingEventByKey.set(key, { id: -1, score: entry.score });
        created++;
      }
    }

    await runBatched(db, mutationStmts);

    const counts = await db
      .prepare("SELECT (SELECT COUNT(*) FROM games) AS gamesCount, (SELECT COUNT(*) FROM events) AS eventsCount")
      .first<{ gamesCount: number; eventsCount: number }>();

    return Response.json({
      ok: true,
      created,
      updated,
      unchanged,
      errors,
      gamesCount: counts?.gamesCount ?? 0,
      eventsCount: counts?.eventsCount ?? 0,
    });
  }

  // GET /api/export
  if (path === "/api/export" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT g.name AS name, e.score AS score, e.timestamp AS timestamp
         FROM events e
         JOIN games g ON g.id = e.game_id
         ORDER BY g.name ASC, e.timestamp ASC`
      )
      .all<{ name: string; score: number; timestamp: string }>();

    const body = rows.results.map((r) => `${r.name},${r.score},${r.timestamp}\n`).join("");
    return new Response(body, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": 'attachment; filename="data2.txt"',
      },
    });
  }

  return jsonError("API route not found", 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      if (!env.DB) {
        return Response.json(
          {
            ok: false,
            message: "D1 database is not bound",
            db: "not_bound",
          },
          { status: 503 }
        );
      }

      try {
        return await handleApi(request, env.DB);
      } catch (err) {
        return Response.json(
          {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          },
          { status: 500 }
        );
      }
    }

    const assetResponse = await env.ASSETS.fetch(request);
    if (
      request.method === "GET" &&
      (assetResponse.headers.get("content-type") ?? "").includes("text/html")
    ) {
      const headers = new Headers(assetResponse.headers);
      headers.set("Cache-Control", "no-store");
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }
    return assetResponse;
  },
};
