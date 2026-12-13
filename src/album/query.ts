import { safelyQuery } from '@/db/query';
import { query, sql } from '@/platforms/postgres';
import { generateManyToManyValues } from '@/db';
import { Album, Albums, normalizeSourceTag, parseAlbumFromDb } from '.';

export const createAlbumsTable = () =>
  sql`
    CREATE TABLE IF NOT EXISTS albums (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title VARCHAR(255) NOT NULL,
      title_en VARCHAR(255),
      slug VARCHAR(255) UNIQUE NOT NULL,
      subhead TEXT,
      subhead_en TEXT,
      description TEXT,
      description_en TEXT,
      location JSONB,
      location_en VARCHAR(255),
      parent_album_id uuid REFERENCES albums(id) ON DELETE SET NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      cover_photo_id VARCHAR(8) REFERENCES photos(id) ON DELETE SET NULL,
      duration_days INTEGER,
      distance_km NUMERIC,
      source_tag VARCHAR(255),
      stage_key VARCHAR(64),
      stage_title VARCHAR(255),
      stage_title_en VARCHAR(255),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `;

export const createAlbumPhotoTable = () =>
  sql`
    CREATE TABLE IF NOT EXISTS album_photo (
      album_id uuid NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
      photo_id VARCHAR(8) NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
      sort_order SMALLINT NOT NULL DEFAULT 0,
      PRIMARY KEY (album_id, photo_id)
    )
  `;

export const insertAlbum = async (album: Omit<Album, 'id'>) => {
  await ensureAlbumCollectionSchema();
  return safelyQuery(() => sql`
    INSERT INTO albums (
      title,
      title_en,
      slug,
      subhead,
      subhead_en,
      description,
      description_en,
      location, location_en, parent_album_id, sort_order, cover_photo_id, duration_days, distance_km, source_tag,
      stage_key, stage_title, stage_title_en
    ) VALUES (
      ${album.title},
      ${album.titleEn ?? null},
      ${album.slug},
      ${album.subhead},
      ${album.subheadEn ?? null},
      ${album.description},
      ${album.descriptionEn ?? null},
      ${album.location
        ? JSON.stringify(album.location)
        : null},
      ${album.locationEn ?? null},
      ${album.parentAlbumId ?? null}, ${album.sortOrder ?? 0},
      ${album.coverPhotoId ?? null}, ${album.durationDays ?? null}, ${album.distanceKm ?? null},
      ${normalizeSourceTag(album.sourceTag)},
      ${album.stageKey ?? null}, ${album.stageTitle ?? null}, ${album.stageTitleEn ?? null}
    )
    RETURNING id
  `.then(({ rows }) => rows[0]?.id as string)
  , 'insertAlbum');
};

export const upsertAlbumForImport = async (
  album: Omit<Album, 'id'>,
) => {
  await ensureAlbumCollectionSchema();
  return safelyQuery(() => sql<{ id: string }>`
  INSERT INTO albums (
    title,
    slug,
    subhead,
    description,
    location,
    parent_album_id,
    sort_order,
    cover_photo_id,
    duration_days,
    distance_km,
    source_tag
  ) VALUES (
    ${album.title},
    ${album.slug},
    ${album.subhead},
    ${album.description},
    ${album.location ? JSON.stringify(album.location) : null},
    ${album.parentAlbumId ?? null},
    ${album.sortOrder ?? 0},
    ${album.coverPhotoId ?? null},
    ${album.durationDays ?? null},
    ${album.distanceKm ?? null},
    ${normalizeSourceTag(album.sourceTag)}
  )
  ON CONFLICT (slug) DO UPDATE SET
    title=EXCLUDED.title,
    subhead=EXCLUDED.subhead,
    description=EXCLUDED.description,
    location=EXCLUDED.location,
    parent_album_id=EXCLUDED.parent_album_id,
    sort_order=EXCLUDED.sort_order,
    cover_photo_id=COALESCE(EXCLUDED.cover_photo_id, albums.cover_photo_id),
    duration_days=EXCLUDED.duration_days,
    distance_km=EXCLUDED.distance_km,
    source_tag=COALESCE(EXCLUDED.source_tag, albums.source_tag),
    updated_at=CURRENT_TIMESTAMP
  RETURNING id
`.then(({ rows }) => rows[0]?.id)
  , 'upsertAlbumForImport');
};

export const updateAlbum = async (album: Album) => {
  await ensureAlbumCollectionSchema();
  return safelyQuery(() => sql`
    UPDATE albums SET
      title=${album.title},
      title_en=${album.titleEn ?? null},
      slug=${album.slug},
      subhead=${album.subhead},
      subhead_en=${album.subheadEn ?? null},
      description=${album.description},
      description_en=${album.descriptionEn ?? null},
      location=${album.location
        ? JSON.stringify(album.location)
        : null},
      location_en=${album.locationEn ?? null},
      parent_album_id=${album.parentAlbumId ?? null},
      sort_order=${album.sortOrder ?? 0},
      cover_photo_id=${album.coverPhotoId ?? null},
      duration_days=${album.durationDays ?? null},
      distance_km=${album.distanceKm ?? null},
      source_tag=${normalizeSourceTag(album.sourceTag)},
      stage_key=${album.stageKey ?? null},
      stage_title=${album.stageTitle ?? null},
      stage_title_en=${album.stageTitleEn ?? null},
      updated_at=${(new Date()).toISOString()}
    WHERE id=${album.id}
  `, 'updateAlbum');
};

export const getAlbumFromSlug = (slug: string) =>
  safelyQuery(() => sql<Album>`
    SELECT * FROM albums WHERE slug=${slug}
  `.then(({ rows }) => rows[0] ? parseAlbumFromDb(rows[0]) : undefined)
  , 'getAlbumFromSlug');

export const getAlbumFromId = (id: string) =>
  safelyQuery(() => sql<Album>`
    SELECT * FROM albums WHERE id=${id}
  `.then(({ rows }) => rows[0] ? parseAlbumFromDb(rows[0]) : undefined)
  , 'getAlbumFromId');

export const albumHasChildren = (id: string) =>
  safelyQuery(() => sql`
    SELECT EXISTS(SELECT 1 FROM albums WHERE parent_album_id=${id}) AS has_children
  `.then(({ rows }) => Boolean(rows[0]?.has_children))
  , 'albumHasChildren');

export const reorderChildAlbums = (parentId: string, albumIds: string[]) =>
  safelyQuery(() => {
    const values: (string | number)[] = [parentId];
    const cases = albumIds.map((id, index) => {
      values.push(id, (index + 1) * 10);
      const idParam = values.length - 1;
      const orderParam = values.length;
      return `WHEN id=$${idParam} THEN $${orderParam}`;
    });
    const idsArray = `{${albumIds.join(',')}}`;
    values.push(idsArray);
    const idsParam = values.length;
    return query(`
      UPDATE albums
      SET sort_order=CASE ${cases.join(' ')} ELSE sort_order END,
          updated_at=CURRENT_TIMESTAMP
      WHERE parent_album_id=$1 AND id=ANY($${idsParam}::uuid[])
    `, values);
  }, 'reorderChildAlbums');

export const getPublicAlbumSummary = async (id: string) => {
  await ensureAlbumCollectionSchema();
  return safelyQuery(() => sql`
    SELECT
      COUNT(DISTINCT p.id)::int AS photo_count,
      COUNT(DISTINCT COALESCE(child.id, a.id)) FILTER (WHERE p.id IS NOT NULL)::int AS non_empty_album_count
    FROM albums a
    LEFT JOIN albums child ON child.parent_album_id=a.id
    LEFT JOIN album_photo ap ON ap.album_id=COALESCE(child.id, a.id)
    LEFT JOIN photos p ON p.hidden IS NOT TRUE AND p.exclude_from_feeds IS NOT TRUE
      AND (
        p.id = ap.photo_id
        OR (
          NULLIF(TRIM(COALESCE(child.source_tag, CASE WHEN child.id IS NULL THEN a.source_tag ELSE NULL END)), '') IS NOT NULL
          AND LOWER(TRIM(COALESCE(child.source_tag, CASE WHEN child.id IS NULL THEN a.source_tag ELSE NULL END))) = ANY(p.tags)
        )
      )
    WHERE a.id=${id}
  `.then(({ rows }) => ({
    photoCount: Number(rows[0]?.photo_count ?? 0),
    nonEmptyAlbumCount: Number(rows[0]?.non_empty_album_count ?? 0),
  }))
  , 'getPublicAlbumSummary');
};

let ensureSchemaPromise: Promise<void> | null = null;

export const ensureAlbumCollectionSchema = () => {
  if (!ensureSchemaPromise) {
    ensureSchemaPromise = safelyQuery(async () => {
      try {
        await sql`SELECT parent_album_id, source_tag, title_en, stage_key FROM albums LIMIT 0`;
      } catch {
        await sql`
          ALTER TABLE albums
          ADD COLUMN IF NOT EXISTS parent_album_id UUID REFERENCES albums(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS cover_photo_id VARCHAR(8) REFERENCES photos(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS duration_days INTEGER,
          ADD COLUMN IF NOT EXISTS distance_km NUMERIC,
          ADD COLUMN IF NOT EXISTS source_tag VARCHAR(255),
          ADD COLUMN IF NOT EXISTS title_en VARCHAR(255),
          ADD COLUMN IF NOT EXISTS subhead_en TEXT,
          ADD COLUMN IF NOT EXISTS description_en TEXT,
          ADD COLUMN IF NOT EXISTS location_en VARCHAR(255),
          ADD COLUMN IF NOT EXISTS stage_key VARCHAR(64),
          ADD COLUMN IF NOT EXISTS stage_title VARCHAR(255),
          ADD COLUMN IF NOT EXISTS stage_title_en VARCHAR(255)
        `;
      }
    }, 'ensureAlbumCollectionSchema').catch((error) => {
      ensureSchemaPromise = null;
      throw error;
    });
  }
  return ensureSchemaPromise;
};

export const deleteAlbum = (id: string) =>
  safelyQuery(() => sql`
    DELETE FROM albums WHERE id=${id}
  `, 'deleteAlbum');

export const getAlbumsWithMeta = async () => {
  await ensureAlbumCollectionSchema();
  return safelyQuery(() => sql`
    SELECT 
      a.*,
      (
        SELECT COUNT(DISTINCT p.id)
        FROM photos p
        WHERE p.hidden IS NOT TRUE
          AND (
            EXISTS (
              SELECT 1 FROM album_photo ap
              WHERE ap.album_id = a.id AND ap.photo_id = p.id
            )
            OR (
              NULLIF(TRIM(a.source_tag), '') IS NOT NULL
              AND LOWER(TRIM(a.source_tag)) = ANY(p.tags)
            )
          )
      ) AS count
    FROM albums a
    ORDER BY a.created_at DESC
  `.then(({ rows }): Albums => rows.map(({
      count,
      ...album
    }) => ({
      album: parseAlbumFromDb(album),
      count: parseInt(count, 10),
      lastModified: album.updated_at as Date,
    })))
  , 'getAlbumsWithMeta');
};

export const clearPhotoAlbumIds = (photoId: string) =>
  safelyQuery(() => sql`
    DELETE FROM album_photo WHERE photo_id=${photoId}
  `, 'clearPhotoAlbumIds');

export const addPhotoAlbumIds = (photoIds: string[], albumIds: string[]) => {
  if (photoIds.length > 0 && albumIds.length > 0) {
    const {
      valueString,
      values,
    } = generateManyToManyValues(albumIds, photoIds);
    return safelyQuery(() => query(`
      INSERT INTO album_photo (album_id, photo_id)
      ${valueString}
      ON CONFLICT (album_id, photo_id) DO NOTHING
    `, values)
    , 'addPhotoAlbumIds');
  }
};

export const addPhotoAlbumId = (photoId: string, albumId: string) =>
  addPhotoAlbumIds([photoId], [albumId]);

export const getAlbumTitlesForPhoto = (photoId: string) =>
  safelyQuery(() => sql<{ title: string }>`
    SELECT a.title FROM albums a
    JOIN album_photo ap ON a.id = ap.album_id
    WHERE ap.photo_id=${photoId}
  `.then(({ rows }) => rows.map(({ title }) => title))
  , 'getAlbumTitlesForPhoto');

export const getTagsForAlbum = (albumId: string) =>
  safelyQuery(() => sql`
    SELECT DISTINCT unnest(p.tags) as tag
    FROM photos p
    LEFT JOIN album_photo ap ON p.id = ap.photo_id
    WHERE album_id=${albumId}
  `.then(({ rows }) => rows.map(({ tag }) => tag))
  , 'getTagsForAlbum');
