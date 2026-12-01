'use server';

import { runAuthenticatedAdminServerAction } from '@/auth/server';
import {
  addPhotoAlbumIds,
  deleteAlbum,
  ensureAlbumCollectionSchema,
  getAlbumFromSlug,
  getAlbumFromId,
  getAlbumsWithMeta,
  albumHasChildren,
  insertAlbum,
  reorderChildAlbums,
  updateAlbum,
} from './query';
import { addTagsToPhotos } from '@/photo/query';
import { filterMissingTaggedPhotoIds, planCollectionChaptersFromTag } from './sync';
import { revalidateAllKeysAndPaths } from '@/cache';
import { redirect } from 'next/navigation';
import { PATH_ROOT, pathForAlbum } from '@/app/path';
import { convertFormDataToAlbum } from './form';
import { Album } from '.';
import { getPhotosCached, getPhotosMetaCached } from '@/photo/cache';
import { titleForPhoto } from '@/photo';
import { sql } from '@/platforms/postgres';
import { getMentionContent } from '@/mention/server';

const validateAlbumParent = async (albumId: string, parentId?: string | null) => {
  if (!parentId) return undefined;
  if (parentId === albumId) return 'An album cannot be its own parent';
  const parent = await getAlbumFromId(parentId);
  if (!parent || parent.parentAlbumId) {
    return 'Choose an existing top-level collection';
  }
  if (albumId && await albumHasChildren(albumId)) {
    return 'A collection with child albums must remain top-level';
  }
  return undefined;
};

export const updateAlbumAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const album = convertFormDataToAlbum(formData);
    const validationError = await validateAlbumParent(album.id, album.parentAlbumId);
    if (validationError) return { error: validationError };
    const coverError = await validateAlbumCover(album.id, album.coverPhotoId, album.sourceTag);
    if (coverError) return { error: coverError };
    await updateAlbum(album);
    revalidateAllKeysAndPaths();
  });

export const getAlbumDescriptionPreviewAction = async (description: string) =>
  runAuthenticatedAdminServerAction(() => getMentionContent(description));

export const reorderChildAlbumsAction = async (
  parentId: string,
  orderedAlbumIds: string[],
  _formData: FormData,
) => runAuthenticatedAdminServerAction(async () => {
  const parent = await getAlbumFromId(parentId);
  if (!parent || parent.parentAlbumId) return;

  const albums = await getAlbumsWithMeta();
  const currentIds = albums
    .filter(({ album }) => album.parentAlbumId === parentId)
    .map(({ album }) => album.id);
  const requested = new Set(orderedAlbumIds);
  if (
    requested.size !== orderedAlbumIds.length ||
    currentIds.length !== orderedAlbumIds.length ||
    currentIds.some(id => !requested.has(id))
  ) {
    return;
  }

  await reorderChildAlbums(parentId, orderedAlbumIds);
  revalidateAllKeysAndPaths();
});

export const createAlbumAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const album = convertFormDataToAlbum(formData);
    const validationError = await validateAlbumParent('', album.parentAlbumId);
    if (validationError) return { error: validationError };
    const coverError = await validateAlbumCover('', album.coverPhotoId, album.sourceTag);
    if (coverError) return { error: coverError };
    const existing = await getAlbumFromSlug(album.slug);
    if (existing) {
      return { error: 'An album with this name already exists' };
    }
    await insertAlbum({
      title: album.title,
      slug: album.slug,
      subhead: album.subhead,
      description: album.description,
      location: album.location,
      parentAlbumId: album.parentAlbumId,
      sortOrder: album.sortOrder,
      coverPhotoId: album.coverPhotoId,
      durationDays: album.durationDays,
      distanceKm: album.distanceKm,
      sourceTag: album.sourceTag,
    });

    revalidateAllKeysAndPaths();
  });

export const getPublicAlbumCoverChoicesAction = async (
  albumId: string,
  offset: number,
) => runAuthenticatedAdminServerAction(async () => {
  const album = await getAlbumFromId(albumId);
  if (!album) return { photos: [], total: 0 };
  const [photos, summary] = await Promise.all([
    getPhotosCached({
      album,
      excludeFromFeeds: true,
      hidden: 'exclude',
      sortBy: 'takenAt',
      sortWithPriority: false,
      albumSortOrder: true,
      limit: 30,
      offset: Math.max(0, offset),
    }),
    getPhotosMetaCached({
      album,
      excludeFromFeeds: true,
      hidden: 'exclude',
    }),
  ]);
  return {
    photos: photos.map(photo => ({
      id: photo.id,
      title: titleForPhoto(photo),
      takenAt: photo.takenAt.toISOString(),
    })),
    total: summary.count,
  };
});

const validateAlbumCover = async (
  albumId: string,
  coverPhotoId?: string | null,
  sourceTag?: string | null,
) => {
  if (!coverPhotoId) return undefined;
  const normalizedTag = sourceTag?.trim().toLowerCase() || null;
  const { rows } = await sql`
    SELECT 1 FROM photos p
    WHERE p.id=${coverPhotoId}
      AND p.hidden IS NOT TRUE AND p.exclude_from_feeds IS NOT TRUE
      AND (
        EXISTS (
          SELECT 1 FROM album_photo ap
          WHERE ap.album_id=${albumId || '00000000-0000-0000-0000-000000000000'}
            AND ap.photo_id=p.id
        )
        OR (${normalizedTag}::text IS NOT NULL AND ${normalizedTag}::text = ANY(p.tags))
      )
    LIMIT 1
  `;
  return rows.length ? undefined : 'Choose a public photo assigned to this album';
};

async function buildCollectionTagSyncPlan(parentId: string, rawTag: string) {
  await ensureAlbumCollectionSchema();
  const tag = rawTag.trim().toLowerCase();
  if (!tag) {
    return { error: 'Choose a source tag to sync' as const };
  }
  const parent = await getAlbumFromId(parentId);
  if (!parent || parent.parentAlbumId) {
    return { error: 'Top-level collection not found' as const };
  }

  const [{ rows: allSlugRows }, { rows: childRows }, { rows: taggedRows }] = await Promise.all([
    sql<{ slug: string }>`SELECT slug FROM albums`,
    sql<{
      id: string
      slug: string
      title: string
      sort_order: number
      date_start: string | null
      date_end: string | null
      photo_ids: string[] | null
    }>`
      SELECT
        c.id,
        c.slug,
        c.title,
        c.sort_order,
        MIN(p.taken_at_naive)::text AS date_start,
        MAX(p.taken_at_naive)::text AS date_end,
        COALESCE(
          ARRAY_AGG(DISTINCT ap.photo_id) FILTER (WHERE ap.photo_id IS NOT NULL),
          '{}'
        ) AS photo_ids
      FROM albums c
      LEFT JOIN album_photo ap ON ap.album_id = c.id
      LEFT JOIN photos p ON p.id = ap.photo_id
        AND p.hidden IS NOT TRUE AND p.exclude_from_feeds IS NOT TRUE
      WHERE c.parent_album_id = ${parentId}
      GROUP BY c.id
      ORDER BY c.sort_order ASC, c.title ASC, c.slug ASC
    `,
    sql<{ id: string; taken_at_naive: string }>`
      SELECT id, taken_at_naive::text AS taken_at_naive
      FROM photos
      WHERE hidden IS NOT TRUE
        AND exclude_from_feeds IS NOT TRUE
        AND ${tag} = ANY(tags)
      ORDER BY taken_at ASC, id ASC
    `,
  ]);

  const plan = planCollectionChaptersFromTag({
    parentSlug: parent.slug,
    tag,
    existingChapters: childRows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      sortOrder: Number(row.sort_order ?? 0),
      dateStart: row.date_start,
      dateEnd: row.date_end,
      assignedPhotoIds: row.photo_ids ?? [],
    })),
    taggedPhotos: taggedRows.map((row) => ({
      id: row.id,
      takenAtNaive: row.taken_at_naive,
    })),
    allExistingSlugs: allSlugRows.map((row) => row.slug),
  });

  return { parent, plan };
}

export const previewSyncCollectionFromTagAction = async (
  parentId: string,
  tag: string,
) => runAuthenticatedAdminServerAction(async () => {
  const result = await buildCollectionTagSyncPlan(parentId, tag);
  if ('error' in result) return { error: result.error };
  return { plan: result.plan };
});

export const syncCollectionChaptersFromTagAction = async (
  parentId: string,
  tag: string,
) => runAuthenticatedAdminServerAction(async () => {
  const result = await buildCollectionTagSyncPlan(parentId, tag);
  if ('error' in result) return { error: result.error };

  const { parent, plan } = result;
  for (const assignment of plan.assignmentsToExisting) {
    await addPhotoAlbumIds(assignment.photoIds, [assignment.chapterId]);
  }
  for (const chapter of plan.newChapters) {
    const newId = await insertAlbum({
      title: chapter.title,
      slug: chapter.slug,
      parentAlbumId: parent.id,
      sortOrder: chapter.sortOrder,
    });
    if (newId) {
      await addPhotoAlbumIds(chapter.photoIds, [newId]);
    }
  }
  if (!parent.sourceTag) {
    await updateAlbum({ ...parent, sourceTag: plan.tag });
  }
  revalidateAllKeysAndPaths();
  return { plan, applied: true as const };
});

async function applyTagToCollectionTree(parent: Album, rawTag: string) {
  const tag = rawTag.trim().toLowerCase();
  if (!tag) {
    return { error: 'Choose a tag to apply' as const };
  }
  const { rows: photoRows } = await sql<{ id: string; tags: string[] | null }>`
    SELECT DISTINCT p.id, p.tags
    FROM albums a
    LEFT JOIN albums c ON c.parent_album_id = a.id
    JOIN album_photo ap ON ap.album_id = COALESCE(c.id, a.id)
    JOIN photos p ON p.id = ap.photo_id
    WHERE a.id = ${parent.id}
  `;
  const missingIds = filterMissingTaggedPhotoIds(photoRows, tag);
  if (missingIds.length > 0) {
    await addTagsToPhotos([tag], missingIds);
  }
  if (parent.sourceTag !== tag && !parent.sourceTag) {
    await updateAlbum({ ...parent, sourceTag: tag });
  }
  return {
    slug: parent.slug,
    title: parent.title,
    tag,
    totalPhotos: photoRows.length,
    newlyTaggedCount: missingIds.length,
  };
}

export const applyTagToCollectionPhotosAction = async (
  parentId: string,
  rawTag: string,
) => runAuthenticatedAdminServerAction(async () => {
  await ensureAlbumCollectionSchema();
  const parent = await getAlbumFromId(parentId);
  if (!parent || parent.parentAlbumId) {
    return { error: 'Top-level collection not found' };
  }
  const result = await applyTagToCollectionTree(parent, rawTag);
  if ('error' in result) return result;
  revalidateAllKeysAndPaths();
  return { result };
});

export const backfillTopLevelCollectionTagsAction = async () =>
  runAuthenticatedAdminServerAction(async () => {
    await ensureAlbumCollectionSchema();
    const albums = await getAlbumsWithMeta();
    const topLevel = albums
      .map(({ album }) => album)
      .filter((album) => !album.parentAlbumId);
    const results = [];
    for (const parent of topLevel) {
      const targetTag = (parent.sourceTag || parent.slug).trim().toLowerCase();
      if (!targetTag) continue;
      const res = await applyTagToCollectionTree(parent, targetTag);
      if (!('error' in res) && res.totalPhotos > 0) {
        results.push(res);
      }
    }
    revalidateAllKeysAndPaths();
    return { results };
  });

export const deleteAlbumFormAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const albumId = formData.get('album') as string;
    await deleteAlbum(albumId);
    revalidateAllKeysAndPaths();
  });

export const deleteAlbumAction = async (
  album: Album,
  currentPath?: string,
) =>
  runAuthenticatedAdminServerAction(async () => {
    await deleteAlbum(album.id);
    revalidateAllKeysAndPaths();
    if (currentPath === pathForAlbum(album)) {
      redirect(PATH_ROOT);
    }
  });
