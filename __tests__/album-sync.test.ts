/** @jest-environment node */

jest.mock('camelcase-keys', () => (obj: any) => obj);

import {
  filterMissingTaggedPhotoIds,
  planCollectionChaptersFromTag,
} from '../src/album/sync';
import {
  getJoinsFromOptions,
  getOrderByFromOptions,
  getWheresFromOptions,
} from '../src/db';

describe('planCollectionChaptersFromTag', () => {
  test('matches unassigned tagged photos to existing date-range chapters while preserving manual splits', () => {
    const plan = planCollectionChaptersFromTag({
      parentSlug: 'g318',
      tag: 'G318',
      existingChapters: [
        {
          id: 'ch-1',
          slug: 'g318-day-01',
          title: 'Day 01: Chengdu',
          sortOrder: 10,
          dateStart: '2015-07-12 08:00:00',
          dateEnd: '2015-07-12 20:00:00',
          assignedPhotoIds: ['p1'],
        },
        {
          id: 'ch-2',
          slug: 'g318-day-02-morning',
          title: 'Day 02 Morning',
          sortOrder: 20,
          dateStart: '2015-07-13 08:00:00',
          dateEnd: '2015-07-13 11:00:00',
          assignedPhotoIds: ['p2'],
        },
        {
          id: 'ch-3',
          slug: 'g318-day-02-afternoon',
          title: 'Day 02 Afternoon',
          sortOrder: 30,
          dateStart: '2015-07-13 14:00:00',
          dateEnd: '2015-07-13 19:00:00',
          assignedPhotoIds: ['p3'],
        },
      ],
      taggedPhotos: [
        { id: 'p1', takenAtNaive: '2015-07-12 09:00:00' },
        { id: 'p2', takenAtNaive: '2015-07-13 09:00:00' },
        // p3 was manually assigned to ch-3 even though ch-2 covers the same day -> must stay untouched
        { id: 'p3', takenAtNaive: '2015-07-13 15:00:00' },
        // p4 is unassigned on 2015-07-12 -> matches ch-1
        { id: 'p4', takenAtNaive: '2015-07-12 18:00:00' },
        // p5 & p6 are unassigned on 2015-07-14 -> creates a new dated chapter
        { id: 'p5', takenAtNaive: '2015-07-14 07:30:00' },
        { id: 'p6', takenAtNaive: '2015-07-14 16:45:00' },
      ],
      allExistingSlugs: ['g318', 'g318-day-01', 'g318-day-02-morning', 'g318-day-02-afternoon'],
    });

    expect(plan.tag).toBe('g318');
    expect(plan.totalTaggedPhotos).toBe(6);
    expect(plan.alreadyAssignedCount).toBe(3);
    expect(plan.assignmentsToExisting).toEqual([
      {
        chapterId: 'ch-1',
        chapterTitle: 'Day 01: Chengdu',
        chapterSlug: 'g318-day-01',
        photoIds: ['p4'],
      },
    ]);
    expect(plan.newChapters).toEqual([
      {
        slug: 'g318-2015-07-14',
        title: '2015-07-14',
        sortOrder: 40,
        date: '2015-07-14',
        photoIds: ['p5', 'p6'],
      },
    ]);
  });

  test('avoids colliding with existing slugs and places mid-trip dates between chapters', () => {
    const plan = planCollectionChaptersFromTag({
      parentSlug: 'g318',
      tag: 'g318',
      existingChapters: [
        {
          id: 'ch-1',
          slug: 'g318-day-01',
          title: 'Day 01',
          sortOrder: 10,
          dateStart: '2015-07-12',
          dateEnd: '2015-07-12',
          assignedPhotoIds: ['p1'],
        },
        {
          id: 'ch-3',
          slug: 'g318-day-03',
          title: 'Day 03',
          sortOrder: 30,
          dateStart: '2015-07-14',
          dateEnd: '2015-07-14',
          assignedPhotoIds: ['p3'],
        },
      ],
      taggedPhotos: [
        { id: 'p2', takenAtNaive: '2015-07-13 10:00:00' },
      ],
      allExistingSlugs: ['g318', 'g318-day-01', 'g318-day-03', 'g318-2015-07-13'],
    });

    expect(plan.newChapters).toEqual([
      {
        slug: 'g318-2015-07-13-2',
        title: '2015-07-13',
        sortOrder: 20,
        date: '2015-07-13',
        photoIds: ['p2'],
      },
    ]);
  });
});

describe('sourceTag SQL query generation', () => {
  test('uses EXISTS without album_photo JOIN when album has sourceTag', () => {
    const album = {
      id: 'alb-1',
      title: 'Kyoto',
      slug: 'kyoto',
      sourceTag: 'Kyoto',
    };
    expect(getJoinsFromOptions({ album })).toBeUndefined();
    const { wheres, wheresValues } = getWheresFromOptions({ album });
    expect(wheres).toContain('=ANY(p.tags)');
    expect(wheres).toContain('EXISTS (SELECT 1 FROM album_photo ap_match');
    expect(wheresValues).toEqual(['kyoto', 'alb-1']);
    expect(getOrderByFromOptions({ album, albumSortOrder: true })).toBe(
      'ORDER BY p.taken_at ASC, p.id ASC',
    );
  });

  test('preserves standard album_photo JOIN when album has no sourceTag', () => {
    const album = {
      id: 'alb-2',
      title: 'Taiwan',
      slug: 'taiwan',
      sourceTag: null,
    };
    expect(getJoinsFromOptions({ album })).toBe('JOIN album_photo ap ON ap.photo_id = p.id');
    const { wheres, wheresValues } = getWheresFromOptions({ album });
    expect(wheres).toContain('album_id=$1');
    expect(wheresValues).toEqual(['alb-2']);
    expect(getOrderByFromOptions({ album, albumSortOrder: true })).toBe(
      'ORDER BY ap.sort_order ASC, p.taken_at ASC, p.id ASC',
    );
  });

  test('filterMissingTaggedPhotoIds identifies photos lacking target tag case-insensitively', () => {
    const missing = filterMissingTaggedPhotoIds([
      { id: 'p1', tags: ['mountains', 'g318'] },
      { id: 'p2', tags: ['mountains'] },
      { id: 'p3', tags: null },
      { id: 'p4', tags: ['G318 '] },
    ], 'g318');
    expect(missing).toEqual(['p2', 'p3']);
  });
});
