import { SITE_FEEDS_ENABLED } from '@/app/config';
import {
  getPublicCollectionsTreeCached,
  PUBLIC_API_CACHE_CONTROL,
  PUBLIC_API_CORS_HEADERS,
} from '@/album/public-collections';

export const revalidate = 3600;

export async function OPTIONS() {
  return new Response(null, { headers: PUBLIC_API_CORS_HEADERS });
}

const encodeCursor = (offset: number) =>
  Buffer.from(JSON.stringify({ offset })).toString('base64url');

const decodeCursor = (cursor: string) => {
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    return Number.isInteger(value.offset) && value.offset >= 0
      ? value.offset as number
      : null;
  } catch {
    return null;
  }
};

export async function GET(request: Request) {
  if (!SITE_FEEDS_ENABLED) {
    return Response.json(
      { error: 'Feeds disabled' },
      { status: 404, headers: PUBLIC_API_CORS_HEADERS },
    );
  }
  const url = new URL(request.url);
  const requested = Number.parseInt(url.searchParams.get('limit') ?? '100', 10);
  const limit = Math.max(
    1,
    Math.min(Number.isFinite(requested) ? requested : 100, 200),
  );
  const cursor = url.searchParams.get('cursor');
  const offset = cursor ? decodeCursor(cursor) : 0;
  if (offset === null) {
    return Response.json(
      { error: 'Malformed cursor' },
      { status: 400, headers: PUBLIC_API_CORS_HEADERS },
    );
  }

  const { collections: allCollections, lastUpdatedMs } =
    await getPublicCollectionsTreeCached();
  const collections = allCollections.slice(offset, offset + limit);
  const hasMore = allCollections.length > offset + limit;
  const body = {
    meta: {
      total: allCollections.length,
      hasMore,
      nextCursor: hasMore ? encodeCursor(offset + limit) : null,
    },
    collections,
  };
  const etag = `"collections-${allCollections.length}-${lastUpdatedMs}"`;

  return Response.json(body, {
    headers: {
      ...PUBLIC_API_CORS_HEADERS,
      'Cache-Control': PUBLIC_API_CACHE_CONTROL,
      ETag: etag,
    },
  });
}
