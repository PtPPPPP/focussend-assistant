export function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function slugify(value: string): string {
  const slug = normalizeText(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "article";
}

export function sanitizeFilename(value: string, fallback = "image"): string {
  const cleaned = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/[. ]+$/g, "")
    .trim();
  return cleaned || fallback;
}

export function extensionFromUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const match = pathname.match(/\.([a-z0-9]{2,5})$/i);
    return match?.[1]?.toLowerCase() ?? "jpg";
  } catch {
    return "jpg";
  }
}

export function createImageFilename(index: number, title: string, src: string): string {
  return `${String(index).padStart(2, "0")}-${slugify(title)}.${extensionFromUrl(src)}`;
}

export function textForHtml(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  return normalizeText(template.content.textContent ?? "");
}
