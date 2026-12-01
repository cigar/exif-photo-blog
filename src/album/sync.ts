export interface SyncExistingChapter {
  id: string;
  slug: string;
  title: string;
  sortOrder: number;
  dateStart?: string | null;
  dateEnd?: string | null;
  assignedPhotoIds: string[];
}

export interface SyncTaggedPhoto {
  id: string;
  takenAtNaive: string;
}

export interface ChapterAssignmentPlan {
  chapterId: string;
  chapterTitle: string;
  chapterSlug: string;
  photoIds: string[];
}

export interface NewChapterPlan {
  slug: string;
  title: string;
  sortOrder: number;
  date: string;
  photoIds: string[];
}

export interface CollectionTagSyncPlan {
  tag: string;
  totalTaggedPhotos: number;
  alreadyAssignedCount: number;
  assignmentsToExisting: ChapterAssignmentPlan[];
  newChapters: NewChapterPlan[];
}

export function filterMissingTaggedPhotoIds(
  photos: { id: string; tags?: string[] | null }[],
  rawTag: string,
): string[] {
  const normalizedTag = rawTag.trim().toLowerCase();
  if (!normalizedTag) return [];
  return photos
    .filter((photo) => !(photo.tags ?? []).some((t) => t.trim().toLowerCase() === normalizedTag))
    .map((photo) => photo.id);
}

const normalizeDay = (value?: string | null) =>
  value ? value.trim().slice(0, 10) : '';

const nextUniqueSlug = (baseSlug: string, usedSlugs: Set<string>) => {
  if (!usedSlugs.has(baseSlug)) {
    usedSlugs.add(baseSlug);
    return baseSlug;
  }
  let suffix = 2;
  while (usedSlugs.has(`${baseSlug}-${suffix}`)) {
    suffix += 1;
  }
  const unique = `${baseSlug}-${suffix}`;
  usedSlugs.add(unique);
  return unique;
};

/**
 * Plan incremental synchronization from tagged photos into date-ordered chapters
 * under a parent collection, preserving all existing chapter splits and edits.
 */
export function planCollectionChaptersFromTag({
  parentSlug,
  tag,
  existingChapters,
  taggedPhotos,
  allExistingSlugs,
}: {
  parentSlug: string;
  tag: string;
  existingChapters: SyncExistingChapter[];
  taggedPhotos: SyncTaggedPhoto[];
  allExistingSlugs: Iterable<string>;
}): CollectionTagSyncPlan {
  const normalizedTag = tag.trim().toLowerCase();
  const usedSlugs = new Set(allExistingSlugs);
  const alreadyAssigned = new Set<string>();
  existingChapters.forEach((chapter) => {
    chapter.assignedPhotoIds.forEach((id) => alreadyAssigned.add(id));
  });

  const orderedChapters = [...existingChapters].sort((a, b) =>
    a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug),
  );
  const sortedPhotos = [...taggedPhotos].sort((a, b) =>
    a.takenAtNaive.localeCompare(b.takenAtNaive) || a.id.localeCompare(b.id),
  );

  const assignmentMap = new Map<string, string[]>();
  const unmatchedByDate = new Map<string, string[]>();
  let alreadyAssignedCount = 0;

  for (const photo of sortedPhotos) {
    if (alreadyAssigned.has(photo.id)) {
      alreadyAssignedCount += 1;
      continue;
    }

    const day = normalizeDay(photo.takenAtNaive) || 'undated';
    const matchingChapter = orderedChapters.find((chapter) => {
      const start = normalizeDay(chapter.dateStart);
      const end = normalizeDay(chapter.dateEnd) || start;
      return Boolean(start && day !== 'undated' && day >= start && day <= end);
    });

    if (matchingChapter) {
      const list = assignmentMap.get(matchingChapter.id) ?? [];
      list.push(photo.id);
      assignmentMap.set(matchingChapter.id, list);
    } else {
      const list = unmatchedByDate.get(day) ?? [];
      list.push(photo.id);
      unmatchedByDate.set(day, list);
    }
  }

  const assignmentsToExisting: ChapterAssignmentPlan[] = orderedChapters
    .filter((chapter) => assignmentMap.has(chapter.id))
    .map((chapter) => ({
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      chapterSlug: chapter.slug,
      photoIds: assignmentMap.get(chapter.id)!,
    }));

  const maxSortOrder = orderedChapters.reduce(
    (max, chapter) => Math.max(max, chapter.sortOrder),
    0,
  );
  const sortedDates = Array.from(unmatchedByDate.keys()).sort();

  const newChapters: NewChapterPlan[] = sortedDates.map((date, idx) => {
    const slug = nextUniqueSlug(`${parentSlug}-${date}`, usedSlugs);
    const firstChapterAfter = orderedChapters.find((chapter) => {
      const start = normalizeDay(chapter.dateStart);
      return Boolean(start && date !== 'undated' && start > date);
    });
    const prevChaptersBefore = orderedChapters.filter((chapter) => {
      const start = normalizeDay(chapter.dateStart);
      return Boolean(start && date !== 'undated' && start <= date);
    });
    const prevChapter = prevChaptersBefore[prevChaptersBefore.length - 1];

    let sortOrder: number;
    if (prevChapter && firstChapterAfter && firstChapterAfter.sortOrder - prevChapter.sortOrder > 1) {
      sortOrder = Math.floor((prevChapter.sortOrder + firstChapterAfter.sortOrder) / 2);
    } else {
      sortOrder = maxSortOrder + (idx + 1) * 10;
    }

    return {
      slug,
      title: date === 'undated' ? `${parentSlug} · Undated` : date,
      sortOrder,
      date,
      photoIds: unmatchedByDate.get(date)!,
    };
  });

  return {
    tag: normalizedTag,
    totalTaggedPhotos: sortedPhotos.length,
    alreadyAssignedCount,
    assignmentsToExisting,
    newChapters,
  };
}
