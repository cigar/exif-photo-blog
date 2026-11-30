import { auth } from '@/auth/server';
import {
  addPhotoAlbumIds,
  ensureAlbumCollectionSchema,
  getAlbumFromSlug,
  upsertAlbumForImport,
} from '@/album/query';
import { revalidateAllKeysAndPaths } from '@/cache';
import { sql } from '@/platforms/postgres';
import { z } from 'zod';

export const runtime = 'nodejs';

const slug = z.string()
  .min(1)
  .max(255)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const albumSchema = z.object({
  slug,
  title: z.string().min(1).max(255),
  subhead: z.string().max(1_000).optional(),
  description: z.string().max(30_000).optional(),
  sortOrder: z.number().int().min(-10_000).max(10_000).default(0),
  durationDays: z.number().int().positive().max(10_000).optional(),
  distanceKm: z.number().nonnegative().max(1_000_000).optional(),
});

const schema = z.object({
  collection: albumSchema.extend({
    coverPhotoId: z.string().length(8).optional(),
  }),
  chapters: z.array(albumSchema.extend({
    photoIds: z.array(z.string().length(8)).max(500).optional(),
  })).max(100),
});

export async function POST(request: Request) {
  if (!(await auth())?.user) {
    return new Response('Unauthorized', { status: 401 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    return Response.json(
      { error: 'Invalid collection', issues: result.error.issues },
      { status: 400 },
    );
  }

  const { collection, chapters } = result.data;
  const { coverPhotoId, ...collectionFields } = collection;
  const requestedSlugs = [collection.slug, ...chapters.map(({ slug }) => slug)];
  if (new Set(requestedSlugs).size !== requestedSlugs.length) {
    return new Response('Collection and chapter slugs must be unique', {
      status: 400,
    });
  }

  await ensureAlbumCollectionSchema();
  const existing = await Promise.all(requestedSlugs.map(getAlbumFromSlug));
  const existingCollection = existing[0];
  if (existingCollection?.parentAlbumId) {
    return new Response('Collection slug belongs to a child album', {
      status: 409,
    });
  }
  const collectionId = await upsertAlbumForImport({
    ...collectionFields,
    parentAlbumId: null,
  });
  if (!collectionId) {
    return new Response('Unable to create collection', { status: 422 });
  }

  const conflictingChapter = existing.slice(1).find(album =>
    album && album.parentAlbumId && album.parentAlbumId !== collectionId);
  if (conflictingChapter) {
    const message = 'Chapter slug already belongs to another collection: ' +
      conflictingChapter.slug;
    return new Response(
      message,
      { status: 409 },
    );
  }

  const chapterRows = [];
  for (const chapter of chapters) {
    const { photoIds, ...chapterFields } = chapter;
    const id = await upsertAlbumForImport({
      ...chapterFields,
      parentAlbumId: collectionId,
    });
    if (!id) {
      return new Response(`Unable to create chapter: ${chapter.slug}`, {
        status: 422,
      });
    }
    if (photoIds?.length) {
      await addPhotoAlbumIds(photoIds, [id]);
    }
    chapterRows.push({ id, slug: chapter.slug });
  }

  if (coverPhotoId) {
    const { rows } = await sql`
      SELECT 1
      FROM album_photo ap
      JOIN albums a ON a.id=ap.album_id
      JOIN photos p ON p.id=ap.photo_id
      WHERE ap.photo_id=${coverPhotoId}
        AND (ap.album_id=${collectionId} OR a.parent_album_id=${collectionId})
        AND p.hidden IS NOT TRUE
        AND p.exclude_from_feeds IS NOT TRUE
      LIMIT 1
    `;
    if (!rows.length) {
      return new Response('Cover photo is not public in this collection', {
        status: 400,
      });
    }
    await upsertAlbumForImport({
      ...collection,
      parentAlbumId: null,
    });
  }

  await revalidateAllKeysAndPaths();
  return Response.json({
    collection: { id: collectionId, slug: collection.slug },
    chapters: chapterRows,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
