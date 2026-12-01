'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PATH_ADMIN_ALBUM_NEW } from '@/app/path';
import {
  applyTagToCollectionPhotosAction,
  previewSyncCollectionFromTagAction,
  reorderChildAlbumsAction,
  syncCollectionChaptersFromTagAction,
} from '@/album/actions';
import type { CollectionTagSyncPlan } from '@/album/sync';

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
  parentSlug,
  parentTitle,
  sourceTag,
  availableTags = [],
  chapters,
}: {
  parentId: string;
  parentSlug: string;
  parentTitle: string;
  sourceTag?: string | null;
  availableTags?: { tag: string; count: number }[];
  chapters: AlbumChapterPreview[];
}) {
  const router = useRouter();
  const [selectedTag, setSelectedTag] = useState(sourceTag ?? parentSlug);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncPlan, setSyncPlan] = useState<CollectionTagSyncPlan | null>(null);
  const [syncMessage, setSyncMessage] = useState('');
  const [syncError, setSyncError] = useState('');

  const ordered = [...chapters].sort((a, b) =>
    a.sortOrder - b.sortOrder || a.title.localeCompare(b.title) || a.slug.localeCompare(b.slug),
  );

  const handlePreview = async () => {
    setIsSyncing(true);
    setSyncError('');
    setSyncMessage('');
    try {
      const result = await previewSyncCollectionFromTagAction(parentId, selectedTag);
      if ('error' in result && result.error) {
        setSyncError(result.error);
        setSyncPlan(null);
      } else if ('plan' in result && result.plan) {
        setSyncPlan(result.plan);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleApplySync = async () => {
    setIsSyncing(true);
    setSyncError('');
    setSyncMessage('');
    try {
      const result = await syncCollectionChaptersFromTagAction(parentId, selectedTag);
      if ('error' in result && result.error) {
        setSyncError(result.error);
      } else if ('plan' in result && result.plan) {
        setSyncPlan(result.plan);
        const addedPhotos = result.plan.assignmentsToExisting.reduce(
          (sum, item) => sum + item.photoIds.length,
          0,
        );
        const newChapterPhotos = result.plan.newChapters.reduce(
          (sum, item) => sum + item.photoIds.length,
          0,
        );
        setSyncMessage(
          `Synced "${result.plan.tag}": added ${addedPhotos} photo(s) to existing chapters and created ${result.plan.newChapters.length} new date chapter(s) (${newChapterPhotos} photo(s)).`,
        );
        router.refresh();
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleBackfillTag = async () => {
    setIsSyncing(true);
    setSyncError('');
    setSyncMessage('');
    try {
      const response = await applyTagToCollectionPhotosAction(parentId, selectedTag);
      if ('error' in response && response.error) {
        setSyncError(response.error);
      } else if ('result' in response && response.result) {
        const { tag, totalPhotos, newlyTaggedCount } = response.result;
        setSyncMessage(
          `Tagged "${tag}" across ${totalPhotos} collection photo(s) (${newlyTaggedCount} newly tagged).`,
        );
        router.refresh();
      }
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <section className="mt-10 space-y-5 border-t pt-8">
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

      <div className="rounded-xl border p-4 space-y-3 bg-neutral-50/60 dark:bg-neutral-900/40">
        <div>
          <h3 className="text-sm font-semibold">Sync chapters from tag by capture date</h3>
          <p className="text-xs text-dim mt-1">
            Batch-assign public photos with a tag (for example <code>g318</code>) into matching date chapters while keeping all existing chapter titles, stories, and splits intact. New dates become new chapters automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            list="organizer-sync-tag-options"
            value={selectedTag}
            onChange={event => {
              setSelectedTag(event.target.value);
              setSyncError('');
              setSyncMessage('');
            }}
            placeholder="Tag slug, e.g. g318"
            className="min-w-[200px] flex-1"
          />
          <datalist id="organizer-sync-tag-options">
            {availableTags.map(({ tag, count }) => (
              <option key={tag} value={tag}>{`${tag} (${count})`}</option>
            ))}
          </datalist>
          <button
            type="button"
            className="button"
            disabled={isSyncing || !selectedTag.trim()}
            onClick={() => void handleBackfillTag()}
          >
            Tag existing photos
          </button>
          <button
            type="button"
            className="button"
            disabled={isSyncing || !selectedTag.trim()}
            onClick={() => void handlePreview()}
          >
            {isSyncing ? 'Checking…' : 'Preview sync'}
          </button>
          <button
            type="button"
            className="button primary"
            disabled={isSyncing || !selectedTag.trim()}
            onClick={() => void handleApplySync()}
          >
            {isSyncing ? 'Syncing…' : 'Sync chapters by date'}
          </button>
        </div>
        {syncError && <p className="text-xs text-red-600">{syncError}</p>}
        {syncMessage && <p className="text-xs text-emerald-700 dark:text-emerald-400">{syncMessage}</p>}
        {syncPlan && (
          <div className="rounded-lg border p-3 text-xs space-y-1.5 bg-white/70 dark:bg-black/30">
            <p className="font-medium">
              Tag <code>{syncPlan.tag}</code>: {syncPlan.totalTaggedPhotos} public photo(s) · {syncPlan.alreadyAssignedCount} already in chapters · {syncPlan.assignmentsToExisting.reduce((s, x) => s + x.photoIds.length, 0)} to match existing date chapters · {syncPlan.newChapters.length} new date chapter(s)
            </p>
            {syncPlan.assignmentsToExisting.length > 0 && (
              <ul className="list-disc pl-4 text-dim">
                {syncPlan.assignmentsToExisting.map(item => (
                  <li key={item.chapterId}>
                    {item.chapterTitle}: +{item.photoIds.length} photo(s)
                  </li>
                ))}
              </ul>
            )}
            {syncPlan.newChapters.length > 0 && (
              <ul className="list-disc pl-4 text-dim">
                {syncPlan.newChapters.map(item => (
                  <li key={item.slug}>
                    New chapter {item.title} (<code>{item.slug}</code>): {item.photoIds.length} photo(s)
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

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
