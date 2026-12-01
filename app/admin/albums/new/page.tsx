import AdminAlbumCreateClient from '@/admin/AdminAlbumCreateClient';
import { HAS_LOCATION_SERVICES } from '@/app/config';
import { getAlbumsWithMeta } from '@/album/query';
import { getUniqueTagsCached } from '@/photo/cache';

export default async function AdminAlbumCreatePage(props: {
  searchParams: Promise<{ parent?: string | string[]; sourceTag?: string | string[] }>
}) {
  const resolvedSearchParams = await props.searchParams;
  const requestedParent = resolvedSearchParams.parent;
  const requestedSourceTag = resolvedSearchParams.sourceTag;
  const [albums, tags] = await Promise.all([
    getAlbumsWithMeta().catch(() => []),
    getUniqueTagsCached().catch(() => []),
  ]);
  const topLevelAlbums = albums
    .map(({ album }) => album)
    .filter(album => !album.parentAlbumId);
  const defaultParentAlbumId = typeof requestedParent === 'string' &&
    topLevelAlbums.some(album => album.id === requestedParent)
    ? requestedParent
    : undefined;
  const defaultSourceTag = typeof requestedSourceTag === 'string' && requestedSourceTag.trim()
    ? requestedSourceTag.trim().toLowerCase()
    : undefined;
  return (
    <AdminAlbumCreateClient
      hasLocationServices={HAS_LOCATION_SERVICES}
      mentionAlbums={albums}
      mentionTags={tags}
      topLevelAlbums={topLevelAlbums}
      defaultParentAlbumId={defaultParentAlbumId}
      defaultSourceTag={defaultSourceTag}
    />
  );
}
