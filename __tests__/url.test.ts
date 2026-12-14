import { makeUrlAbsolute, removeUrlProtocol, shortenUrl } from '@/utility/url';
import {
  getFileNamePartsFromStorageUrl,
  rewriteLegacyR2PhotoUrl,
} from '@/platforms/storage/url';

const URL_LONG_1  = 'https://www.example.com/';
const URL_LONG_2  = 'https://www.example.com';
const URL_LONG_3  = 'https://example.com/';
const URL_LONG_4  = 'http://example.com/';
const URL_LONG_5  = 'https://example.com';
const URL_LONG_6  = 'https://example.com/final-path';
const URL_LONG_7  = 'https://example.com/final-path/';

const URL_SHORT_1 = 'example.com';
const URL_SHORT_2 = 'example.com/';
const URL_SHORT_3 = 'example.com/final-path';
const URL_SHORT_4 = 'www.example.com';

describe('URL', () => {
  it('can be shortened', () => {
    expect(shortenUrl(URL_LONG_1)).toBe(URL_SHORT_1);
    expect(shortenUrl(URL_LONG_2)).toBe(URL_SHORT_1);
    expect(shortenUrl(URL_LONG_3)).toBe(URL_SHORT_1);
    expect(shortenUrl(URL_LONG_4)).toBe(URL_SHORT_1);
    expect(shortenUrl(URL_SHORT_1)).toBe(URL_SHORT_1);
    expect(shortenUrl(URL_LONG_6)).toBe(URL_SHORT_3);
    expect(shortenUrl(URL_LONG_7)).toBe(URL_SHORT_3);
  });
  it('can have protocol removed', () => {
    expect(removeUrlProtocol(URL_LONG_1)).toBe(URL_SHORT_4);
    expect(removeUrlProtocol(URL_LONG_2)).toBe(URL_SHORT_4);
    expect(removeUrlProtocol(URL_LONG_4)).toBe(URL_SHORT_1);
    expect(removeUrlProtocol(URL_LONG_5)).toBe(URL_SHORT_1);
    expect(removeUrlProtocol(URL_LONG_6)).toBe(URL_SHORT_3);
    expect(removeUrlProtocol(URL_LONG_7)).toBe(URL_SHORT_3);
  });
  it('can be made absolute', () => {
    expect(makeUrlAbsolute(URL_SHORT_1)).toBe(URL_LONG_5);
    expect(makeUrlAbsolute(URL_SHORT_2)).toBe(URL_LONG_5);
  });
  it('rewrites legacy r2.dev base URL when custom CDN domain is set', () => {
    const sampleUrl =
      'https://pub-18b7333ecb1340e2ae85f898a7df4e64.r2.dev/' +
      'photo-CzCQ5cwiH1DhgKl7.jpg';
    const prevCdn = process.env.NEXT_PUBLIC_CLOUDFLARE_R2_CDN_DOMAIN;
    const prevPub = process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN;
    try {
      delete process.env.NEXT_PUBLIC_CLOUDFLARE_R2_CDN_DOMAIN;
      process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN =
        'pub-18b7333ecb1340e2ae85f898a7df4e64.r2.dev';
      expect(getFileNamePartsFromStorageUrl(sampleUrl).urlBase)
        .toBe('https://pub-18b7333ecb1340e2ae85f898a7df4e64.r2.dev');

      process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN =
        'img.cigatang.space';
      expect(getFileNamePartsFromStorageUrl(sampleUrl).urlBase)
        .toBe('https://img.cigatang.space');
      expect(rewriteLegacyR2PhotoUrl(sampleUrl))
        .toBe('https://img.cigatang.space/photo-CzCQ5cwiH1DhgKl7.jpg');
    } finally {
      if (prevCdn === undefined) {
        delete process.env.NEXT_PUBLIC_CLOUDFLARE_R2_CDN_DOMAIN;
      } else {
        process.env.NEXT_PUBLIC_CLOUDFLARE_R2_CDN_DOMAIN = prevCdn;
      }
      if (prevPub === undefined) {
        delete process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN;
      } else {
        process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN = prevPub;
      }
    }
  });
});
