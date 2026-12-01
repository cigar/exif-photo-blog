import AdminBadge from './AdminBadge';
import { Album } from '@/album';
import PhotoAlbum from '@/album/PhotoAlbum';

export default async function AdminAlbumBadge({
  album,
  count,
  hideBadge,
}: {
  album: Album,
  count: number,
  hideBadge?: boolean,
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 min-w-0">
      <AdminBadge
        entity={<PhotoAlbum {...{ album }} hoverType="image" />}
        count={count}
        hideBadge={hideBadge}
      />
      {album.sourceTag && (
        <span className="rounded border px-1.5 py-0.5 text-[11px] font-mono text-dim">
          #{album.sourceTag}
        </span>
      )}
    </div>
  );
}