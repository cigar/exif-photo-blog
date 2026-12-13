import { getPhotosCached, getPhotosMetaCached } from '@/photo/cache';
import { SITE_FEEDS_ENABLED } from '@/app/config';
import { formatFeedJson } from '@/feed/json';
import { PROGRAMMATIC_QUERY_OPTIONS } from '@/feed';
import { FEED_PHOTO_MAX_LIMIT, FEED_PHOTO_REQUEST_LIMIT } from '@/feed/programmatic';
import { Buffer } from 'node:buffer';
import { getAlbumFromSlug } from '@/album/query';

// Keep aligned with the public Cache-Control header. Mutations also invalidate
// this route immediately via the shared cache invalidation helpers.
export const revalidate = 3600;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new Response(null, { headers: CORS_HEADERS });
}

const decodeCursor = (cursor?: string): {
  takenAt?: string
  createdAt?: string
  id?: string
  offset?: number
} | null => {
  if (!cursor) return null;
  try {
    const json = Buffer.from(cursor, 'base64').toString('utf8');
    return JSON.parse(json) as {
      takenAt?: string
      createdAt?: string
      id?: string
      offset?: number
    };
  } catch (e) {
    return null;
  }
};

const encodeCursor = (takenAt: string, id: string, offset: number) =>
  Buffer.from(JSON.stringify({ takenAt, id, offset })).toString('base64');

export async function GET(req: Request) {
  if (!SITE_FEEDS_ENABLED) {
    return new Response('Feeds disabled', { status: 404 });
  }

  const url = new URL(req.url);
  const limitParam = url.searchParams.get('limit');
  const offsetParam = url.searchParams.get('offset');
  const cursorParam = url.searchParams.get('cursor');
  const tagParam = url.searchParams.get('tag');
  const albumParam = url.searchParams.get('album');

  const requestedLimit = limitParam ? parseInt(limitParam, 10) : undefined;
  const requestedOffset = offsetParam ? Math.max(0, parseInt(offsetParam, 10)) : undefined;

  const defaultLimit = FEED_PHOTO_REQUEST_LIMIT;
  const maxLimit = FEED_PHOTO_MAX_LIMIT;
  const limit = Math.max(
    1,
    Math.min(Number.isFinite(requestedLimit ?? NaN) ? requestedLimit! : defaultLimit, maxLimit),
  );

  // Prepare options for getPhotosCached
  const album = albumParam ? await getAlbumFromSlug(albumParam) : undefined;
  if (albumParam && !album) {
    return Response.json({ meta: { total: 0, hasMore: false, nextCursor: null }, photos: [] }, { headers: CORS_HEADERS });
  }
  const baseOptions = {
    ...PROGRAMMATIC_QUERY_OPTIONS,
    limit,
    ...(tagParam && { tag: tagParam }),
    ...(album && { album, albumSortOrder: true }),
  } as any;

  // Priority 1: cursor (keyset)
  const decodedCursor = decodeCursor(cursorParam ?? undefined);
  if (cursorParam && !decodedCursor) {
    return Response.json({ error: 'Malformed cursor' }, { status: 400, headers: CORS_HEADERS });
  }
  if (decodedCursor) {
    const decodedOffset = Number(decodedCursor.offset);
    if (album) {
      if (!Number.isInteger(decodedOffset) || decodedOffset < 0) {
        return Response.json({ error: 'Malformed cursor' }, { status: 400, headers: CORS_HEADERS });
      }
      baseOptions.offset = decodedOffset;
    } else {
      const hasValidKey = Boolean(decodedCursor.takenAt || decodedCursor.createdAt) && Boolean(decodedCursor.id);
      if (!hasValidKey ||
        (decodedCursor.offset !== undefined &&
          (!Number.isInteger(decodedOffset) || decodedOffset < 0))) {
        return Response.json({ error: 'Malformed cursor' }, { status: 400, headers: CORS_HEADERS });
      }
      if (Number.isInteger(decodedOffset) && decodedOffset >= 0) {
        baseOptions.offset = decodedOffset;
      } else if (decodedCursor.createdAt) {
        baseOptions.createdBefore = new Date(decodedCursor.createdAt);
        baseOptions.idBefore = decodedCursor.id;
      }
    }
  } else if (requestedOffset !== undefined) {
    // Priority 2: offset-based
    baseOptions.offset = requestedOffset;
  }

  // Fetch photos and total count in parallel
  const [photos, meta] = await Promise.all([
    getPhotosCached(baseOptions).catch(() => []),
    getPhotosMetaCached({ ...(tagParam && { tag: tagParam }), ...(album && { album }) }).catch(() => ({ count: 0 })),
  ]);

  const total = meta.count;
  const responseBody = formatFeedJson(photos);

  // Build nextCursor only if we have at least `limit` items returned (indicating possible next page)
  let nextCursor: string | undefined;
  const currentOffset = decodedCursor
    ? Number((decodedCursor as any).offset ?? limit)
    : (baseOptions.offset ?? 0);
  const hasMore = photos.length > 0 && currentOffset + photos.length < total;

  if (hasMore) {
    const last = photos[photos.length - 1];
    const takenAtStr = (last.takenAt instanceof Date)
      ? last.takenAt.toISOString()
      : String(last.takenAt ?? last.createdAt);
    nextCursor = album
      ? Buffer.from(JSON.stringify({ offset: (baseOptions.offset ?? 0) + photos.length })).toString('base64')
      : encodeCursor(takenAtStr, last.id, currentOffset + photos.length);
  }

  // Append metadata
  (responseBody as any).meta = {
    ...(responseBody as any).meta,
    total,
    hasMore,
    ...(nextCursor && { nextCursor }),
  };

  // Generate ETag from photos data
  const lastUpdated = photos.length > 0
    ? Math.max(...photos.map(p => new Date(p.updatedAt).getTime()))
    : Date.now();
  const etag = `"feed-${total}-${lastUpdated}"`;

  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400',
    'ETag': etag,
    ...CORS_HEADERS,
  };

  return new Response(JSON.stringify(responseBody), { headers });
}
