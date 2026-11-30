const allowedOrigins = new Set([
  "https://anno-giftson.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);

Deno.serve((request: Request) => {
  const origin = request.headers.get("origin");
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };

  if (origin && allowedOrigins.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  } else if (origin) {
    return new Response(JSON.stringify({ ok: false, error: "Origin is not allowed." }), {
      status: 403,
      headers: { ...headers, "Content-Type": "application/json" },
    });
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  return new Response(
    JSON.stringify({ ok: false, error: "Notifications are handled by Google Apps Script." }),
    {
      status: 410,
      headers: { ...headers, "Content-Type": "application/json" },
    },
  );
});
