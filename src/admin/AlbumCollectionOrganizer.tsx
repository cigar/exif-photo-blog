'use client';

import Link from 'next/link';
import { PATH_ADMIN_ALBUM_NEW } from '@/app/path';
import { reorderChildAlbumsAction } from '@/album/actions';

export interface AlbumChapterPreview {
  id: string;
  title: string;
  slug: string;
  description?: string | null;
  sortOrder: number;
  photoCount: number;
  coverUrl?: string;
  dateRange?: { start: string; end: string };
}

function formatDateRange(range?: AlbumChapterPreview['dateRange']) {
  if (!range?.start) return '';
  const format = (value: string) => new Intl.DateTimeFormat('en', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
  const start = format(range.start);
  const end = range.end ? format(range.end) : '';
  return end && end !== start ? `${start} – ${end}` : start;
}

export default function AlbumCollectionOrganizer({
  parentId,
  parentTitle,
  chapters,
}: {
  parentId: string;
  parentTitle: string;
  chapters: AlbumChapterPreview[];
}) {
  const ordered = [...chapters].sort((a, b) =>
    a.sortOrder - b.sortOrder || a.title.localeCompare(b.title) || a.slug.localeCompare(b.slug),
  );

  return (
    <section className="mt-10 space-y-4 border-t pt-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-dim">Collection chapters</p>
          <h2 className="mt-1 text-xl font-semibold">{parentTitle}</h2>
          <p className="mt-1 text-sm text-dim">These albums appear as ordered story sections on the public collection page.</p>
        </div>
        <Link
          href={`${PATH_ADMIN_ALBUM_NEW}?parent=${encodeURIComponent(parentId)}`}
          className="button primary"
        >
          Add chapter album
        </Link>
      </header>

      {ordered.length === 0 ? (
        <div className="rounded-xl border border-dashed p-6 text-sm text-dim">
          No public chapters yet. Create a child album, assign its photos, and add a short story to turn this album into a collection.
        </div>
      ) : (
        <ol className="space-y-3">
          {ordered.map((chapter, index) => {
            const moveTo = (targetIndex: number) => {
              const nextOrder = [...ordered];
              [nextOrder[index], nextOrder[targetIndex]] = [nextOrder[targetIndex], nextOrder[index]];
              return reorderChildAlbumsAction.bind(null, parentId, nextOrder.map(item => item.id));
            };
            const dateLabel = formatDateRange(chapter.dateRange);

            return (
              <li key={chapter.id} className="grid gap-3 rounded-xl border p-3 sm:grid-cols-[150px_minmax(0,1fr)_auto] sm:items-center">
                <div className="relative aspect-[1.6] overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-900">
                  {chapter.coverUrl
                    ? <img src={chapter.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                    : <div className="grid h-full place-items-center text-xs text-dim">No cover</div>}
                  <span className="absolute left-2 top-2 rounded-full bg-black/65 px-2 py-1 text-xs font-semibold text-white">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                </div>
                <div className="min-w-0">
                  <h3 className="truncate font-semibold">{chapter.title}</h3>
                  <p className="mt-1 text-sm text-dim">
                    {[dateLabel, `${chapter.photoCount.toLocaleString()} public photos`].filter(Boolean).join(' · ')}
                  </p>
                  {chapter.description && <p className="mt-2 line-clamp-2 text-sm">{chapter.description.replace(/<[^>]*>/g, ' ')}</p>}
                  <Link href={`/admin/albums/${encodeURIComponent(chapter.slug)}/edit`} className="mt-2 inline-block text-sm underline underline-offset-4">
                    Edit chapter content
                  </Link>
                </div>
                <div className="flex items-center gap-2 sm:flex-col">
                  <form action={index > 0 ? moveTo(index - 1) : undefined}>
                    <button
                      type="submit"
                      className="button"
                      aria-label={`Move ${chapter.title} up`}
                      title="Move up"
                      disabled={index === 0}
                    >
                      ↑
                    </button>
                  </form>
                  <form action={index < ordered.length - 1 ? moveTo(index + 1) : undefined}>
                    <button
                      type="submit"
                      className="button"
                      aria-label={`Move ${chapter.title} down`}
                      title="Move down"
                      disabled={index === ordered.length - 1}
                    >
                      ↓
                    </button>
                  </form>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
