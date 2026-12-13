import { getUniqueTagsCached } from '@/photo/cache';
import { SITE_FEEDS_ENABLED } from '@/app/config';
import {
  PUBLIC_API_CACHE_CONTROL,
  PUBLIC_API_CORS_HEADERS,
} from '@/album/public-collections';

// Cache for 1 hour
export const revalidate = 3600;

export async function OPTIONS() {
  return new Response(null, { headers: PUBLIC_API_CORS_HEADERS });
}

export async function GET() {
  if (!SITE_FEEDS_ENABLED) {
    return new Response('Feeds disabled', { status: 404 });
  }

  const uniqueTags = await getUniqueTagsCached().catch(() => []);

  // Transform to match API response format
  const tags = uniqueTags.map(({ tag, count }) => ({
    name: tag,
    count,
  }));

  const etag = `"tags-${tags.length}"`;

  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': PUBLIC_API_CACHE_CONTROL,
    'ETag': etag,
    ...PUBLIC_API_CORS_HEADERS,
  };

  return new Response(JSON.stringify({ tags }), { headers });
}
