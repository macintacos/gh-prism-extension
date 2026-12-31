import { el } from "./dom";

/** Loads `href` in the page through a link, so GitHub's router can take it without a reload. */
export function followLink(doc: Document, href: string): void {
  let url: URL;
  try {
    url = new URL(href, doc.baseURI);
  } catch {
    return;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return;

  // In <body>, outside GitHub's React app: a link inside the app reloads the page.
  const link = el(doc, "a", "");
  link.href = url.href;
  doc.body.append(link);
  link.click();
  link.remove();
}
