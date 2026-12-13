import { SITE_FEEDS_ENABLED } from '@/app/config';
import { getAlbumFromSlugCached } from '@/album/cache';
import {
  PUBLIC_API_CACHE_CONTROL,
  PUBLIC_API_CORS_HEADERS,
} from '@/album/public-collections';
import { PROGRAMMATIC_QUERY_OPTIONS } from '@/feed';
import { formatPhotoForFeedJson } from '@/feed/json';
import { getPhotosNearIdCached } from '@/photo/cache';

export const revalidate = 3600;

export async function OPTIONS() {
  return new Response(null, { headers: PUBLIC_API_CORS_HEADERS });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!SITE_FEEDS_ENABLED) {
    return Response.json(
      { error: 'Feeds disabled' },
      { status: 404, headers: PUBLIC_API_CORS_HEADERS },
    );
  }

  const { id: rawId } = await params;
  const photoId = decodeURIComponent(rawId ?? '').trim();
  if (!photoId) {
    return Response.json(
      { error: 'Missing photo ID' },
      { status: 400, headers: PUBLIC_API_CORS_HEADERS },
    );
  }

  const url = new URL(request.url);
  const tagParam = url.searchParams.get('tag')?.trim() || undefined;
  const albumParam = url.searchParams.get('album')?.trim() || undefined;
  const rawWindow = Number.parseInt(url.searchParams.get('window') ?? '9', 10);
  const windowLimit = Math.max(
    3,
    Math.min(Number.isFinite(rawWindow) ? rawWindow : 9, 21),
  );

  const album = albumParam
    ? await getAlbumFromSlugCached(albumParam)
    : undefined;
  if (albumParam && !album) {
    return Response.json(
      { error: 'Album not found' },
      { status: 404, headers: PUBLIC_API_CORS_HEADERS },
    );
  }

  const nearResult = await getPhotosNearIdCached(photoId, {
    ...PROGRAMMATIC_QUERY_OPTIONS,
    limit: windowLimit,
    ...(tagParam && { tag: tagParam }),
    ...(album && { album, albumSortOrder: true }),
  }).catch(() => undefined);

  if (!nearResult?.photo) {
    return Response.json(
      { error: 'Photo not found' },
      { status: 404, headers: PUBLIC_API_CORS_HEADERS },
    );
  }

  const formattedNeighbors = nearResult.photos.map(formatPhotoForFeedJson);
  const currentIdx = formattedNeighbors.findIndex(
    item => item.id === nearResult.photo!.id,
  );
  const photo = currentIdx >= 0
    ? formattedNeighbors[currentIdx]
    : formatPhotoForFeedJson(nearResult.photo);
  const prevPhoto = currentIdx > 0 ? formattedNeighbors[currentIdx - 1] : null;
  const hasNext =
    currentIdx >= 0 && currentIdx < formattedNeighbors.length - 1;
  const nextPhoto = hasNext ? formattedNeighbors[currentIdx + 1] : null;

  const updatedMs = new Date(nearResult.photo.updatedAt).getTime();

  return Response.json(
    {
      photo,
      prevPhoto,
      nextPhoto,
      neighbors: formattedNeighbors,
      indexNumber: nearResult.indexNumber ?? null,
    },
    {
      headers: {
        ...PUBLIC_API_CORS_HEADERS,
        'Cache-Control': PUBLIC_API_CACHE_CONTROL,
        ETag: `"photo-${photo.id}-${updatedMs}"`,
      },
    },
  );
}
