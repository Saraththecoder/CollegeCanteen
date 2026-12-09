import { handleApiRequest } from '../../server/apiHandler.ts';

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const normalizedPath = url.pathname.replace(/^\/\.netlify\/functions\/api/, '/api') || '/api';

  const headers: Record<string, string | undefined> = {};
  req.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  let parsedBody: unknown = undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const rawText = await req.text();
    if (rawText) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        return new Response(JSON.stringify({ error: 'Invalid JSON request body.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }
  }

  const result = await handleApiRequest({
    method: req.method.toUpperCase(),
    path: normalizedPath,
    headers,
    body: parsedBody,
  });

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}
