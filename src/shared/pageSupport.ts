const QD_CHINA_HOST = /(?:^|\.)qd-china\.com$/i;
const QD_NEWS_DETAIL_PATH = /^\/zh\/news\/detail\/[^/]+\/?$/i;

function parseUrl(value?: string): URL | null {
  try {
    return value ? new URL(value) : null;
  } catch {
    return null;
  }
}

export function isQdChinaUrl(value?: string): boolean {
  const url = parseUrl(value);
  return Boolean(url && (url.protocol === "http:" || url.protocol === "https:") && QD_CHINA_HOST.test(url.hostname));
}

export function isQdChinaNewsDetailUrl(value?: string): boolean {
  const url = parseUrl(value);
  return Boolean(isQdChinaUrl(value) && url && QD_NEWS_DETAIL_PATH.test(url.pathname));
}

export function isFocussendUrl(value?: string): boolean {
  const url = parseUrl(value);
  return Boolean(url && url.protocol === "https:" && (url.hostname.toLowerCase() === "main.focussend.com" || url.hostname.toLowerCase().endsWith(".focussend.com")));
}

export function isSupportedExtensionPage(value?: string): boolean {
  return isQdChinaUrl(value) || isFocussendUrl(value);
}
