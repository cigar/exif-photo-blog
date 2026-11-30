import { readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { upload } from '@vercel/blob/client';
import { signIn } from './photo-import.mjs';

const usage = 'Usage: node scripts/photo-collection-import.mjs ' +
  '--base URL --manifest FILE --source DIRECTORY ' +
  '[--state FILE] [--visibility private|default|exclude] [--concurrency 1-4]';

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));

const main = async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      base: { type: 'string' },
      manifest: { type: 'string' },
      source: { type: 'string' },
      state: { type: 'string' },
      visibility: { type: 'string', default: 'private' },
      concurrency: { type: 'string', default: '2' },
    },
  });
  if (
    positionals.length ||
    !values.base ||
    !values.manifest ||
    !values.source ||
    !['private', 'default', 'exclude'].includes(values.visibility)
  ) {
    throw new Error(usage);
  }
  const concurrency = Number.parseInt(values.concurrency, 10);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4) {
    throw new Error('--concurrency must be between 1 and 4');
  }

  const manifestPath = resolve(values.manifest);
  const sourceDirectory = resolve(values.source);
  const statePath = resolve(
    values.state ?? `${manifestPath}.import-state.json`,
  );
  const manifest = await readJson(manifestPath);
  if (!manifest.collection?.slug || !manifest.collection?.title) {
    throw new Error('Manifest requires collection.slug and collection.title');
  }
  const sections = [
    manifest.prologue,
    ...(manifest.chapters ?? []),
    manifest.epilogue,
  ].filter(Boolean).map((section, index) => ({
    ...section,
    sortOrder: section.sortOrder ?? (index + 1) * 10,
    subhead: section.subhead ?? section.date ?? (
      section.dateRange
        ? `${section.dateRange.start} – ${section.dateRange.end}`
        : undefined
    ),
  }));
  if (!sections.length || sections.some(section =>
    !section.slug || !section.title || !Array.isArray(section.files))) {
    throw new Error('Every section requires slug, title, and files');
  }
  const files = sections.flatMap(section => section.files.map(file => ({
    file,
    chapterSlug: section.slug,
  })));
  if (new Set(files.map(({ file }) => file)).size !== files.length) {
    throw new Error('A source file appears in more than one section');
  }

  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD');
  }
  const cookie = await signIn(values.base, ADMIN_EMAIL, ADMIN_PASSWORD);
  const request = async (method, path, data) => {
    const response = await fetch(new URL(path, values.base), {
      method,
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      ...data !== undefined && { body: JSON.stringify(data) },
    });
    if (!response.ok) {
      throw new Error(
        `${method} ${path}: HTTP ${response.status} ${await response.text()}`,
      );
    }
    return response.json();
  };

  const albumPayload = coverPhotoId => ({
    collection: {
      ...manifest.collection,
      ...coverPhotoId && { coverPhotoId },
    },
    chapters: sections.map(({
      slug,
      title,
      subhead,
      description,
      sortOrder,
      durationDays,
      distanceKm,
    }) => ({
      slug,
      title,
      subhead,
      description,
      sortOrder,
      durationDays,
      distanceKm,
    })),
  });
  const albums = await request(
    'POST',
    '/api/import/collection',
    albumPayload(),
  );
  const albumIds = new Map(albums.chapters.map(chapter =>
    [chapter.slug, chapter.id]));

  let state;
  try {
    state = await readJson(statePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = {
      version: 1,
      base: values.base,
      collectionSlug: manifest.collection.slug,
      imported: {},
    };
  }
  if (
    state.base !== values.base ||
    state.collectionSlug !== manifest.collection.slug
  ) {
    throw new Error('State file belongs to a different site or collection');
  }

  let persistQueue = Promise.resolve();
  const persist = () => {
    persistQueue = persistQueue.then(async () => {
      const temporaryPath = `${statePath}.tmp`;
      await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`);
      await rename(temporaryPath, statePath);
    });
    return persistQueue;
  };

  const uploadPhoto = async ({ file, chapterSlug }) => {
    if (state.imported[file]) {
      console.log(JSON.stringify({ file, status: 'skipped' }));
      return;
    }
    const albumId = albumIds.get(chapterSlug);
    if (!albumId) throw new Error(`Missing chapter album: ${chapterSlug}`);
    const filePath = resolve(sourceDirectory, file);
    if (dirname(filePath) !== sourceDirectory) {
      throw new Error(`File must be directly inside source directory: ${file}`);
    }
    const bytes = await readFile(filePath);
    const presign = await request('POST', '/api/import/presign', {
      extension: extname(file).slice(1),
    });
    let uploadUrl = presign.uploadUrl;
    if (presign.handleUploadUrl) {
      ({ url: uploadUrl } = await upload(presign.pathname, bytes, {
        access: 'public',
        contentType: presign.contentType,
        handleUploadUrl: new URL(presign.handleUploadUrl, values.base).href,
        headers: { Cookie: cookie },
      }));
    } else {
      const response = await fetch(presign.putUrl, {
        method: 'PUT',
        headers: { 'Content-Type': presign.contentType },
        body: bytes,
      });
      if (!response.ok) {
        throw new Error(`Storage PUT: HTTP ${response.status}`);
      }
    }
    const photo = await request('POST', '/api/import/add', {
      uploadUrl,
      visibility: values.visibility,
      albumIds: [albumId],
      skipAiGeneration: true,
    });
    state.imported[file] = {
      id: photo.id,
      url: photo.url,
      chapterSlug,
    };
    await persist();
    console.log(JSON.stringify({
      file,
      id: photo.id,
      chapterSlug,
      status: 'imported',
    }));
  };

  let cursor = 0;
  const worker = async () => {
    while (cursor < files.length) {
      const item = files[cursor++];
      await uploadPhoto(item);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  await persistQueue;

  const coverPhotoId = state.imported[manifest.collection.coverFile]?.id;
  if (manifest.collection.coverFile && !coverPhotoId) {
    throw new Error(
      `Cover file was not imported: ${manifest.collection.coverFile}`,
    );
  }
  if (coverPhotoId) {
    await request(
      'POST',
      '/api/import/collection',
      albumPayload(coverPhotoId),
    );
  }
  console.log(JSON.stringify({
    status: 'complete',
    collection: manifest.collection.slug,
    photos: files.length,
    state: statePath,
  }));
};

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
