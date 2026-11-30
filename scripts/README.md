# Photo import

Requires Node >= 22 and Vercel Blob, S3, Cloudflare R2, or MinIO storage
(Vercel Blob uploads load `@vercel/blob` from this repo's installed
dependencies). The script signs
in with the site's admin credentials, read from `ADMIN_EMAIL` and
`ADMIN_PASSWORD` in the environment (the same values set on the server), and
sends the resulting Auth.js session cookie with each `/api/import/*` and
`/api/photos/list` request. Without an admin session, these endpoints return
401.

```sh
export ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=...

node scripts/photo-import.mjs \
  --base https://photos.example.com \
  upload /path/to/photo.jpg --title 'Photo title'

node scripts/photo-import.mjs \
  --base https://photos.example.com list
```

`--visibility` uses the same options as the admin photo form: `private`
(Private, visible only to admins), `default` (Default, viewable everywhere), or
`exclude` (Hide from feeds). Unlike admin uploads, which default to Default,
imports default to `private` so they can be reviewed before publishing.
Upload output is one JSON line; `title` is the supplied override, or `null`
when the existing server pipeline selects the title from EXIF/AI.
List output is JSON with each photo's `visibility`, up to 10,000 photos,
including private ones; `list --visibility` filters by one option.
Accepted file types are the same as admin uploads
(jpg, jpeg, png).
Image bytes go directly to storage, avoiding the serverless request body limit
of 4.5 MB: a presigned PUT for S3, R2, or MinIO, or for Vercel Blob a
`@vercel/blob/client` upload with a client token from the admin upload endpoint
(`/api/storage/vercel-blob`). The session cookie is sent only to the site, never
to storage. Existing photo processing limits still apply.
Uploads are not idempotent: use `list` before retrying an uncertain upload.

## Collection import

The collection importer signs in once, upserts a top-level collection and its
ordered chapter albums, then uploads every curated file through the same EXIF
and image-variant pipeline used by the admin uploader. A local state file makes
completed uploads resumable.

```sh
node scripts/photo-collection-import.mjs \
  --base https://photos.example.com \
  --manifest /path/to/selection.json \
  --source /path/to/photos \
  --visibility default \
  --state /tmp/photo-collection-import-state.json
```

The manifest contains `collection`, optional `prologue`/`epilogue`, and
`chapters`. Every section needs a stable `slug`, a `title`, and a `files`
array. `collection.coverFile` may name one selected file to use as the public
collection hero after all photos have uploaded.

Sign-in uses the standard Auth.js credentials flow: `GET /api/auth/csrf`, then
`POST /api/auth/callback/credentials` with `csrfToken`, `email`, and `password`.
Wrong credentials produce no session cookie and the script exits with an error.
To keep credentials off plain HTTP, `--base` must use `https://`, except for
`localhost`, `127.0.0.1`, and `[::1]`.

For proxies, Node 24 supports `HTTPS_PROXY` with `node --use-env-proxy`.
