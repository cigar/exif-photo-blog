import { AnnotatedTag, FieldSetType } from '@/photo/form';
import { Album, Albums, normalizeSourceTag } from '.';
import { formatCount, formatCountDescriptive } from '@/utility/string';

export const ALBUM_FORM_META: {
  key: keyof Album
  label?: string
  type: FieldSetType
  required?: boolean
  readOnly?: boolean
}[] = [
  { key: 'id', type: 'hidden', readOnly: true },
  { key: 'title', type: 'text', required: true },
  { key: 'titleEn', label: 'Title (English)', type: 'text' },
  { key: 'slug', type: 'text', required: true, readOnly: true },
  { key: 'subhead', type: 'text' },
  { key: 'subheadEn', label: 'Subhead (English)', type: 'text' },
  { key: 'description', type: 'textarea' },
  { key: 'descriptionEn', label: 'Description (English)', type: 'textarea' },
  { key: 'locationEn', label: 'Location (English)', type: 'text' },
  { key: 'stageKey', label: 'Stage key (optional TOC group)', type: 'text' },
  { key: 'stageTitle', label: 'Stage title (ZH)', type: 'text' },
  { key: 'stageTitleEn', label: 'Stage title (EN)', type: 'text' },
  { key: 'sortOrder', label: 'Sort order', type: 'text' },
  { key: 'durationDays', label: 'Duration in days', type: 'text' },
  { key: 'distanceKm', label: 'Distance in km', type: 'text' },
];

const cleanOptionalText = (value: FormDataEntryValue | null) => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed ? trimmed : null;
};

export const convertFormDataToAlbum = (formData: FormData): Album => {
  const locationString = formData.get('location') as string | undefined;
  return {
    id: formData.get('id') as string,
    title: formData.get('title') as string,
    titleEn: cleanOptionalText(formData.get('titleEn')),
    slug: formData.get('slug') as string,
    subhead: formData.get('subhead') as string,
    subheadEn: cleanOptionalText(formData.get('subheadEn')),
    description: formData.get('description') as string,
    descriptionEn: cleanOptionalText(formData.get('descriptionEn')),
    locationEn: cleanOptionalText(formData.get('locationEn')),
    parentAlbumId: (formData.get('parentAlbumId') as string) || null,
    sortOrder: Number(formData.get('sortOrder') || 0),
    coverPhotoId: (formData.get('coverPhotoId') as string) || null,
    durationDays: formData.get('durationDays') ? Number(formData.get('durationDays')) : null,
    distanceKm: formData.get('distanceKm') ? Number(formData.get('distanceKm')) : null,
    sourceTag: normalizeSourceTag(formData.get('sourceTag') as string | undefined),
    stageKey: cleanOptionalText(formData.get('stageKey')),
    stageTitle: cleanOptionalText(formData.get('stageTitle')),
    stageTitleEn: cleanOptionalText(formData.get('stageTitleEn')),
    ...locationString && { location: JSON.parse(locationString) },
  };
};

export const convertAlbumsToAnnotatedTags = (
  albums: Albums = [],
): AnnotatedTag[] =>
  albums
    .sort((a, b) => a.album.title.localeCompare(b.album.title))
    .map(({ album, count }) => ({
      value: album.title,
      annotation: formatCount(count),
      annotationAria: formatCountDescriptive(count),
    }));

export const getAlbumTitlesFromFormData = (formData: FormData) =>
  formData.get('albums')?.toString().split(',').filter(Boolean) ?? [];
