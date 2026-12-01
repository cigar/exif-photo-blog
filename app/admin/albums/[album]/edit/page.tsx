import AdminPage from '@/admin/AdminPage';
import { redirect } from 'next/navigation';
import { getPhotosCached, getPhotosMetaCached, getUniqueTagsCached } from '@/photo/cache';
import {
  PARAM_REDIRECT,
  PATH_ADMIN,
  PATH_ADMIN_ALBUMS,
  pathForAlbum,
} from '@/app/path';
import PhotoLightbox from '@/photo/PhotoLightbox';
import {
  getAlbumFromSlug,
  getAlbumsWithMeta,
  getPublicAlbumSummary,
} from '@/album/query';
import AdminAlbumBadge from '@/admin/AdminAlbumBadge';
import AdminAlbumForm from '@/admin/AdminAlbumForm';
import AlbumCollectionOrganizer from '@/admin/AlbumCollectionOrganizer';
import { HAS_LOCATION_SERVICES } from '@/app/config';

const MAX_PHOTO_TO_SHOW = 6;

interface Props {
  params: Promise<{ album: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function AlbumPageEdit({
  params,
  searchParams,
}: Props) {
  const { album: albumFromParams } = await params;
  const redirectPath = (await searchParams)[PARAM_REDIRECT];

  const albumSlug = decodeURIComponent(albumFromParams);

  const album = await getAlbumFromSlug(albumSlug);

  if (!album) { redirect(PATH_ADMIN); }
  
  const [
    { count },
    photos,
    albumSummary,
    allAlbums,
    tags,
  ] = await Promise.all([
    getPhotosMetaCached({ album }),
    getPhotosCached({ album, limit: MAX_PHOTO_TO_SHOW }),
    getPublicAlbumSummary(album.id),
    getAlbumsWithMeta().catch(() => []),
    getUniqueTagsCached().catch(() => []),
  ]);

  const chapterAlbums = !album.parentAlbumId
    ? allAlbums
      .filter(({ album: candidate }) => candidate.parentAlbumId === album.id)
      .sort((a, b) => (a.album.sortOrder ?? 0) - (b.album.sortOrder ?? 0) || a.album.title.localeCompare(b.album.title))
    : [];
  const chapters = await Promise.all(chapterAlbums.map(async ({ album: child }) => {
    const [summary, coverPhotos] = await Promise.all([
      getPhotosMetaCached({ album: child, hidden: 'exclude', excludeFromFeeds: true }),
      getPhotosCached({
        album: child,
        hidden: 'exclude',
        excludeFromFeeds: true,
        albumSortOrder: true,
        limit: 1,
      }),
    ]);
    return {
      id: child.id,
      title: child.title,
      slug: child.slug,
      description: child.description,
      sortOrder: child.sortOrder ?? 0,
      photoCount: summary.count,
      coverUrl: coverPhotos[0]?.url,
      dateRange: summary.dateRange,
    };
  }));

  return (
    <AdminPage
      backPath={PATH_ADMIN_ALBUMS}
      backLabel="Albums"
      breadcrumb={<AdminAlbumBadge {...{ album, count, hideBadge: true }} />}
    >
      <div className="space-y-8">
        <AdminAlbumForm {...{
          album,
          hasLocationServices: HAS_LOCATION_SERVICES,
          redirectPath: typeof redirectPath === 'string'
            ? redirectPath
            : undefined,
          publicPhotoCount: albumSummary.photoCount,
          publicAlbumCount: albumSummary.nonEmptyAlbumCount,
          topLevelAlbums: allAlbums
            .map(({ album: available }) => available)
            .filter(available => !available.parentAlbumId && available.id !== album.id),
          mentionAlbums: allAlbums,
          mentionTags: tags,
          canChangeParent: !allAlbums.some(({ album: child }) =>
            child.parentAlbumId === album.id),
        }}>
          {photos.length > 0 &&
            <PhotoLightbox
              {...{ count, photos, album }}
              maxPhotosToShow={MAX_PHOTO_TO_SHOW}
              moreLink={pathForAlbum(album)}
            />}
        </AdminAlbumForm>
        {!album.parentAlbumId && (
          <AlbumCollectionOrganizer
            parentId={album.id}
            parentSlug={album.slug}
            parentTitle={album.title}
            sourceTag={album.sourceTag}
            availableTags={tags.map(({ tag, count }) => ({ tag, count }))}
            chapters={chapters}
          />
        )}
      </div>
    </AdminPage>
  );
};
