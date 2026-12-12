import DOMPurify from 'dompurify';
import type { Article } from '../shared/game';
// External HTML never enters the app DOM unsanitized. Game links are re-created.
export function articleFragment(article: Article): DocumentFragment {
  const fragment =
    DOMPurify.sanitize(article.html, {
      RETURN_DOM_FRAGMENT: true,
      USE_PROFILES: { html: true },
      ALLOW_DATA_ATTR: false,
      FORBID_TAGS: [
        'style',
        'form',
        'input',
        'button',
        'iframe',
        'video',
        'audio',
        'source',
        'link',
        'meta',
        'object',
        'embed',
        'svg',
        'math',
      ],
      FORBID_ATTR: ['style', 'srcset', 'id', 'name', 'autofocus', 'tabindex'],
    }) ?? document.createDocumentFragment();
  const links = new Set(article.links);
  for (const node of fragment.querySelectorAll(
    '.mw-editsection,.noprint,.ambox,.metadata,.mw-empty-elt',
  ))
    node.remove();
  for (const anchor of fragment.querySelectorAll('a')) {
    const href = anchor.getAttribute('href') ?? '';
    anchor.removeAttribute('target');
    anchor.removeAttribute('ping');
    anchor.removeAttribute('download');
    anchor.removeAttribute('id');
    if (href.startsWith('#')) {
      anchor.replaceWith(...anchor.childNodes);
      continue;
    }
    let title: string | null = null;
    try {
      const url = new URL(href, 'https://ja.wikipedia.org');
      if (url.hostname === 'ja.wikipedia.org' && url.pathname.startsWith('/wiki/'))
        title = decodeURIComponent(url.pathname.slice(6)).replaceAll('_', ' ');
      else if (
        url.hostname === 'ja.wikipedia.org' &&
        url.pathname === '/w/index.php' &&
        url.searchParams.get('action') === null
      )
        title = url.searchParams.get('title')?.replaceAll('_', ' ') ?? null;
    } catch {
      /* Invalid links become plain text. */
    }
    if (title && links.has(title)) {
      anchor.href = '#';
      anchor.dataset.wikiTitle = title;
      anchor.title = title;
      anchor.classList.add('wiki-link');
    } else anchor.replaceWith(...anchor.childNodes);
  }
  for (const img of fragment.querySelectorAll('img')) {
    try {
      const url = new URL(img.getAttribute('src') ?? '', 'https://ja.wikipedia.org');
      if (
        url.protocol !== 'https:' ||
        !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname)
      ) {
        img.remove();
        continue;
      }
      img.src = url.toString();
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
    } catch {
      img.remove();
    }
  }
  return fragment;
}
