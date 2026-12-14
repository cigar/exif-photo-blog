// Kept free of storage SDK imports so client components can parse urls
const R2_DEV_ORIGIN_PATTERN = /^https:\/\/pub-[a-f0-9]{32}\.r2\.dev$/i;

const normalizeR2PublicDomain = (raw?: string) => {
  const cleaned = raw?.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!cleaned || /\.r2\.dev$/i.test(cleaned)) { return undefined; }
  return `https://${cleaned}`;
};

export const rewriteLegacyR2UrlBase = (urlBase: string) => {
  if (!urlBase || !R2_DEV_ORIGIN_PATTERN.test(urlBase)) { return urlBase; }
  const customBase = normalizeR2PublicDomain(
    process.env.NEXT_PUBLIC_CLOUDFLARE_R2_CDN_DOMAIN ||
    process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN,
  );
  return customBase ?? urlBase;
};

export const rewriteLegacyR2PhotoUrl = (url: string) => {
  if (!url) { return url; }
  const slashIndex = url.lastIndexOf('/');
  if (slashIndex <= 0) { return url; }
  const rawBase = url.slice(0, slashIndex);
  const nextBase = rewriteLegacyR2UrlBase(rawBase);
  return nextBase === rawBase
    ? url
    : `${nextBase}${url.slice(slashIndex)}`;
};

export const getFileNamePartsFromStorageUrl = (url: string) => {
  const [
    _,
    rawUrlBase = '',
    fileName = '',
    fileNameBase = '',
    fileId = '',
    fileModifier = '',
    fileExtension = '',
  ] = url.match(
    /^(.+)\/((-*[a-z0-9]+-*([a-z0-9]+)-*([a-z0-9]+)*)\.([a-z]{1,4}))$/i,
  ) ?? [];
  const urlBase = rewriteLegacyR2UrlBase(rawUrlBase);
  return {
    urlBase,
    fileName,
    fileNameBase,
    fileId,
    fileModifier,
    fileExtension,
  };
};
