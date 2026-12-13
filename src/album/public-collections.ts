import { BASE_URL } from '@/app/config';
import { absolutePathForAlbum, absolutePathForPhoto } from '@/app/path';
import { KEY_ALBUMS, KEY_PHOTOS } from '@/cache';
import { PROGRAMMATIC_QUERY_OPTIONS } from '@/feed';
import {
  FEED_PHOTO_WIDTH_LARGE,
  FEED_PHOTO_WIDTH_MEDIUM,
  FEED_PHOTO_WIDTH_SMALL,
  generateFeedMedia,
} from '@/feed/programmatic';
import { convertOklchToCss } from '@/photo/color/client';
import { getPhotosCached } from '@/photo/cache';
import { sql } from '@/platforms/postgres';
import { safelyParseFormattedHtml } from '@/utility/html';
import { unstable_cache } from 'next/cache';
import { ensureAlbumCollectionSchema } from './query';

export const PUBLIC_API_CACHE_CONTROL =
  'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400';

export const PUBLIC_API_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const publicDescriptionHtml = (description?: string | null) => {
  const trimmed = description?.trim();
  if (!trimmed) { return null; }
  const siteBase = (BASE_URL || 'https://photos.cigatang.xyz').replace(/\/+$/, '');
  return safelyParseFormattedHtml(trimmed)
    .replace(/href=(['"])\/album\//g, `href=$1${siteBase}/album/`)
    .replace(/target=(['"])_blank\1/g, 'target="_blank" rel="noopener noreferrer"');
};

const formatLocationLabel = (location: any): string | null => {
  if (!location) { return null; }
  if (typeof location === 'string') { return location.trim() || null; }
  if (typeof location === 'object') {
    const label = location.nameFormatted ?? location.name;
    return typeof label === 'string' && label.trim() ? label.trim() : null;
  }
  return null;
};

const photoCover = (photo: any) => ({
  id: photo.id,
  title: photo.title,
  url: absolutePathForPhoto({ photo }),
  src: {
    small: generateFeedMedia(photo, FEED_PHOTO_WIDTH_SMALL),
    medium: generateFeedMedia(photo, FEED_PHOTO_WIDTH_MEDIUM),
    large: generateFeedMedia(photo, FEED_PHOTO_WIDTH_LARGE),
  },
  aspectRatio: photo.aspectRatio,
  ...(photo.colorData?.average && {
    dominantColor: convertOklchToCss(photo.colorData.average),
  }),
});

const coverFor = async (album: any) => {
  const options = {
    ...PROGRAMMATIC_QUERY_OPTIONS,
    album,
    albumSortOrder: true,
    limit: 1,
  };
  const specified = album.coverPhotoId
    ? await getPhotosCached({
      ...PROGRAMMATIC_QUERY_OPTIONS,
      photoIds: [album.coverPhotoId],
      limit: 1,
    }).catch(() => [])
    : [];
  const photo = specified[0] ?? (await getPhotosCached(options).catch(() => []))[0];
  return photo ? photoCover(photo) : null;
};

export interface PublicCollectionTreeResult {
  collections: any[]
  lastUpdatedMs: number
}

const buildPublicCollectionsTree = async (): Promise<PublicCollectionTreeResult> => {
  await ensureAlbumCollectionSchema();

  const { rows } = await sql<any>`
    SELECT a.*, count(DISTINCT p.id)::int AS photo_count,
      MIN(p.taken_at_naive) AS date_start, MAX(p.taken_at_naive) AS date_end
    FROM albums a
    LEFT JOIN albums child ON child.parent_album_id = a.id
    LEFT JOIN album_photo ap ON ap.album_id = COALESCE(child.id, a.id)
    LEFT JOIN photos p ON p.hidden IS NOT TRUE
      AND p.exclude_from_feeds IS NOT TRUE
      AND (
        p.id = ap.photo_id
        OR (
          NULLIF(TRIM(COALESCE(child.source_tag, CASE WHEN child.id IS NULL THEN a.source_tag ELSE NULL END)), '') IS NOT NULL
          AND LOWER(TRIM(COALESCE(child.source_tag, CASE WHEN child.id IS NULL THEN a.source_tag ELSE NULL END))) = ANY(p.tags)
        )
      )
    WHERE a.parent_album_id IS NULL
    GROUP BY a.id
    ORDER BY MAX(p.taken_at) DESC NULLS LAST, a.sort_order ASC, a.title ASC, a.slug ASC
  `;

  const publicParents = rows.filter(row => Number(row.photo_count) > 0);
  if (publicParents.length === 0) {
    return { collections: [], lastUpdatedMs: 0 };
  }

  const parentIdsLiteral = `{${publicParents.map(row => row.id).join(',')}}`;
  const { rows: allRawChildRows } = await sql<any>`
    SELECT c.*, COUNT(DISTINCT p.id)::int AS photo_count,
      MIN(p.taken_at_naive) AS date_start, MAX(p.taken_at_naive) AS date_end
    FROM albums c
    LEFT JOIN album_photo ap ON ap.album_id = c.id
    LEFT JOIN photos p ON p.hidden IS NOT TRUE
      AND p.exclude_from_feeds IS NOT TRUE
      AND (
        p.id = ap.photo_id
        OR (
          NULLIF(TRIM(c.source_tag), '') IS NOT NULL
          AND LOWER(TRIM(c.source_tag)) = ANY(p.tags)
        )
      )
    WHERE c.parent_album_id = ANY(${parentIdsLiteral}::uuid[])
    GROUP BY c.id
    ORDER BY c.sort_order ASC, c.title ASC, c.slug ASC
  `;

  const childrenByParent = new Map<string, any[]>();
  for (const child of allRawChildRows) {
    if (Number(child.photo_count) <= 0) { continue; }
    const list = childrenByParent.get(child.parent_album_id) ?? [];
    list.push(child);
    childrenByParent.set(child.parent_album_id, list);
  }

  const collections = await Promise.all(publicParents.map(async parent => {
    const childRows = childrenByParent.get(parent.id) ?? [];
    const children = await Promise.all(childRows.map(async child => {
      const album = {
        ...child,
        id: child.id,
        coverPhotoId: child.cover_photo_id,
        sourceTag: child.source_tag,
      };
      const cover = await coverFor(album);
      return {
        id: child.id,
        slug: child.slug,
        title: child.title,
        titleEn: child.title_en ?? null,
        subhead: child.subhead ?? null,
        subheadEn: child.subhead_en ?? null,
        description: child.description ?? null,
        descriptionEn: child.description_en ?? null,
        descriptionHtml: publicDescriptionHtml(child.description),
        descriptionHtmlEn: publicDescriptionHtml(child.description_en),
        location: formatLocationLabel(child.location) ?? child.location,
        locationEn: child.location_en ?? null,
        stageKey: child.stage_key ?? null,
        stageTitle: child.stage_title ?? null,
        stageTitleEn: child.stage_title_en ?? null,
        photoCount: Number(child.photo_count),
        sortOrder: Number(child.sort_order),
        url: absolutePathForAlbum(child.slug),
        dateRange: child.date_start && child.date_end
          ? {
            start: String(child.date_start).slice(0, 10),
            end: String(child.date_end).slice(0, 10),
          }
          : null,
        cover,
        albums: [],
      };
    }));

    const childIds = childRows.map(child => child.id);
    const { rows: aggregateRows } = childIds.length
      ? await sql<any>`
        SELECT COUNT(DISTINCT p.id)::int AS photo_count,
          MIN(p.taken_at_naive) AS date_start, MAX(p.taken_at_naive) AS date_end
        FROM albums c
        LEFT JOIN album_photo ap ON ap.album_id = c.id
        LEFT JOIN photos p ON p.hidden IS NOT TRUE
          AND p.exclude_from_feeds IS NOT TRUE
          AND (
            p.id = ap.photo_id
            OR (
              NULLIF(TRIM(c.source_tag), '') IS NOT NULL
              AND LOWER(TRIM(c.source_tag)) = ANY(p.tags)
            )
          )
        WHERE c.id = ANY(${`{${childIds.join(',')}}`}::uuid[])
      `
      : { rows: [] };

    const aggregate = aggregateRows[0] ?? parent;
    const firstChild = children[0];
    const parentCover = await coverFor({
      ...parent,
      coverPhotoId: parent.cover_photo_id,
      sourceTag: parent.source_tag,
    }) ?? firstChild?.cover ?? null;

    return {
      id: parent.id,
      slug: parent.slug,
      title: parent.title,
      titleEn: parent.title_en ?? null,
      subhead: parent.subhead ?? null,
      subheadEn: parent.subhead_en ?? null,
      description: parent.description ?? null,
      descriptionEn: parent.description_en ?? null,
      descriptionHtml: publicDescriptionHtml(parent.description),
      descriptionHtmlEn: publicDescriptionHtml(parent.description_en),
      location: formatLocationLabel(parent.location) ?? parent.location,
      locationEn: parent.location_en ?? null,
      stageKey: parent.stage_key ?? null,
      stageTitle: parent.stage_title ?? null,
      stageTitleEn: parent.stage_title_en ?? null,
      photoCount: Number(aggregate.photo_count),
      durationDays: parent.duration_days,
      distanceKm: parent.distance_km === null ? null : Number(parent.distance_km),
      sortOrder: Number(parent.sort_order),
      dateRange: aggregate.date_start && aggregate.date_end
        ? {
          start: String(aggregate.date_start).slice(0, 10),
          end: String(aggregate.date_end).slice(0, 10),
        }
        : null,
      cover: parentCover,
      albums: children,
    };
  }));

  const lastUpdatedMs = [...rows, ...allRawChildRows].reduce(
    (maxVal, row) => Math.max(maxVal, row.updated_at ? new Date(row.updated_at).getTime() : 0),
    0,
  );

  return { collections, lastUpdatedMs };
};

export const getPublicCollectionsTreeCached = unstable_cache(
  buildPublicCollectionsTree,
  [KEY_PHOTOS, KEY_ALBUMS, 'public-collections-tree-v2'],
  { tags: [KEY_PHOTOS, KEY_ALBUMS], revalidate: 3600 },
);
