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

export async function GET(
  _: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  if (!SITE_FEEDS_ENABLED) {
    return Response.json(
      { error: 'Feeds disabled' },
      { status: 404, headers: PUBLIC_API_CORS_HEADERS },
    );
  }

  const { slug: rawSlug } = await params;
  const slug = decodeURIComponent(rawSlug ?? '').trim();
  if (!slug) {
    return Response.json(
      { error: 'Missing collection slug' },
      { status: 400, headers: PUBLIC_API_CORS_HEADERS },
    );
  }

  const { collections, lastUpdatedMs } = await getPublicCollectionsTreeCached();

  for (const parent of collections) {
    if (parent.slug === slug) {
      return Response.json(
        { collection: parent, parent: null },
        {
          headers: {
            ...PUBLIC_API_CORS_HEADERS,
            'Cache-Control': PUBLIC_API_CACHE_CONTROL,
            ETag: `"collection-${slug}-${lastUpdatedMs}"`,
          },
        },
      );
    }

    const child = (parent.albums ?? []).find((item: any) => item.slug === slug);
    if (child) {
      // Trim sibling album cover payloads inside `parent.albums` so chapter
      // prev/next navigation remains complete while payload size stays minimal.
      const lightweightParent = {
        ...parent,
        albums: (parent.albums ?? []).map((sibling: any) => ({
          id: sibling.id,
          slug: sibling.slug,
          title: sibling.title,
          titleEn: sibling.titleEn ?? null,
          subhead: sibling.subhead ?? null,
          subheadEn: sibling.subheadEn ?? null,
          sortOrder: sibling.sortOrder,
          photoCount: sibling.photoCount,
          dateRange: sibling.dateRange ?? null,
          stageKey: sibling.stageKey ?? null,
          stageTitle: sibling.stageTitle ?? null,
          stageTitleEn: sibling.stageTitleEn ?? null,
          albums: [],
        })),
      };

      return Response.json(
        { collection: child, parent: lightweightParent },
        {
          headers: {
            ...PUBLIC_API_CORS_HEADERS,
            'Cache-Control': PUBLIC_API_CACHE_CONTROL,
            ETag: `"collection-${slug}-${lastUpdatedMs}"`,
          },
        },
      );
    }
  }

  return Response.json(
    { error: 'Collection not found' },
    { status: 404, headers: PUBLIC_API_CORS_HEADERS },
  );
}
