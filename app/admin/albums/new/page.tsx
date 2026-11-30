import AdminAlbumCreateClient from '@/admin/AdminAlbumCreateClient';
import { HAS_LOCATION_SERVICES } from '@/app/config';
import { getAlbumsWithMeta } from '@/album/query';
import { getUniqueTagsCached } from '@/photo/cache';

export default async function AdminAlbumCreatePage(props: {
  searchParams: Promise<{ parent?: string | string[] }>
}) {
  const requestedParent = (await props.searchParams).parent;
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
  return (
    <AdminAlbumCreateClient
      hasLocationServices={HAS_LOCATION_SERVICES}
      mentionAlbums={albums}
      mentionTags={tags}
      topLevelAlbums={topLevelAlbums}
      defaultParentAlbumId={defaultParentAlbumId}
    />
  );
}
