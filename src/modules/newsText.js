const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', egrave: 'è', eacute: 'é', ecirc: 'ê',
  igrave: 'ì', iacute: 'í', ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ',
  ugrave: 'ù', uacute: 'ú', yacute: 'ý', ndash: '–', mdash: '—', hellip: '…'
};

function stripEmbeddedCode(value) {
  return String(value || '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|noscript|template|svg|canvas|iframe|pre|code)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*$/gi, ' ');
}

function decodeHtmlEntities(value) {
  let text = String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  for (let pass = 0; pass < 3; pass++) {
    text = stripEmbeddedCode(text).replace(/&(#x[\da-f]+|#\d+|[a-z][\da-z]*);/gi, (entity, key) => {
      if (key[0] !== '#') return ENTITIES[key] ?? entity;
      const code = /^#x/i.test(key) ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : '';
    });
  }
  return stripEmbeddedCode(text).replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/\s+/g, ' ').trim();
}

function isTechnicalNoise(text) {
  return /\b(?:window|document|globalThis|googletag|dataLayer|console|localStorage)\s*(?:\.[\w$]+|\[[^\]]+\])\s*(?:\(|=|\.)/i.test(text)
    || /\bfunction\s*[\w$]*\s*\([^)]*\)\s*\{|\b(?:var|const|let)\s+[\w$]+\s*=|=>\s*\{/i.test(text)
    || /(?:^|\s)[.#][\w-]+(?:\s+[.#][\w-]+)*\s*\{\s*[\w-]+\s*:[^}]+\}/.test(text)
    || /^\s*(?:Uncaught\s+)?(?:TypeError|ReferenceError|SyntaxError|Error):|^\s*at\s+(?:[\w$.<>]+\s+\()?[^\n]*:\d+:\d+\)?\s*$/i.test(text)
    || /["']@(?:context|type)["']\s*:|^\s*\{?\s*["'][\w$]+["']\s*:/.test(text)
    || /^\s*(?:[{}()[\];,]+|(?:try|catch|finally)\s*(?:\([^)]*\))?\s*\{?)\s*$/.test(text);
}

function cleanNewsText(value) {
  return stripEmbeddedCode(String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'))
    .replace(/```(?:javascript|js|json|css|html)\b[^\n]*\n[\s\S]*?```/gi, '')
    .split(/\r?\n/)
    .map(decodeHtmlEntities)
    .filter((line) => !isTechnicalNoise(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractArticleText(html) {
  let body = stripEmbeddedCode(html)
    .replace(/<(nav|footer|header|aside|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');

  let matchedContainer = false;
  const container = /<(div|section)\b[^>]*(?:class|id)=["'][^"']*\b(?:fck_detail|singular-content|detail-content|detail__content|article-body|article-content|post-content|entry-content|cms-body|content-detail)\b[^"']*["'][^>]*>/i.exec(body);
  if (container) {
    matchedContainer = true;
    const tags = new RegExp(`<\\/?${container[1]}\\b[^>]*>`, 'gi');
    tags.lastIndex = container.index + container[0].length;
    let depth = 1;
    let tag;
    while ((tag = tags.exec(body))) {
      depth += /^<\//.test(tag[0]) ? -1 : /\/>$/.test(tag[0]) ? 0 : 1;
      if (!depth) {
        body = body.slice(container.index + container[0].length, tag.index);
        break;
      }
    }
  } else {
    const article = body.match(/<article\b[^>]*>([\s\S]*?)<\/article\s*>/i);
    if (article) {
      matchedContainer = true;
      body = article[1];
    }
  }

  const paragraphs = [];
  const seen = new Set();
  const pushParagraph = (rawHtml) => {
    const text = cleanNewsText(rawHtml).replace(/\s+/g, ' ').trim();
    if (
      text.length < 20 ||
      isTechnicalNoise(text) ||
      /Bản quyền thuộc về|Tải ứng dụng|Đăng ký nhận tin|Bạn nghĩ sao về bài viết/i.test(text) ||
      seen.has(text)
    ) {
      return;
    }
    seen.add(text);
    paragraphs.push(text);
  };

  for (const match of body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)) {
    pushParagraph(match[1]);
    if (paragraphs.length >= 20) break;
  }

  if (paragraphs.length === 0 && matchedContainer) {
    for (const match of body.matchAll(/<div\b[^>]*>([^<]*(?:<(?!div\b)[^>]*>[^<]*)*)<\/div\s*>/gi)) {
      pushParagraph(match[1]);
      if (paragraphs.length >= 20) break;
    }
  }

  return paragraphs.join('\n\n').slice(0, 12000);
}

module.exports = {
  decodeHtmlEntities,
  stripEmbeddedCode,
  isTechnicalNoise,
  cleanNewsText,
  extractArticleText
};
