// Version every CSS and JS link in site/ by the file's contents (`landing.css?v=1a2b3c4d`), so a
// returning visitor never pairs a new page with a cached old file. A `_headers` rule cannot do this:
// runcastle.dev's zone raises any shorter max-age on CSS and JS to 4 hours.
// Usage: node scripts/stamp-site.mjs            rewrite the links
//        node scripts/stamp-site.mjs --check    fail if any link is out of date
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const LINK = /\b(href|src)="(?![a-z]+:|\/\/)([^"?#]+\.(?:css|js))(?:\?[^"#]*)?"/g;

// Line endings are ignored, so a Windows checkout stamps the same value.
const version = (file) => createHash('sha256').update(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 8);

/** Returns the pages whose links were out of date; rewrites them unless `check`. */
export function stampSite({ check = false } = {}) {
  const stale = [];
  for (const page of fs.readdirSync(SITE, { recursive: true }).filter((f) => f.endsWith('.html'))) {
    const file = path.join(SITE, page);
    const before = fs.readFileSync(file, 'utf8');
    const after = before.replace(LINK, (_, attr, url) => {
      const target = path.join(url.startsWith('/') ? SITE : path.dirname(file), url);
      return `${attr}="${url}?v=${version(target)}"`;
    });
    if (after === before) continue;
    stale.push(page);
    if (!check) fs.writeFileSync(file, after);
  }
  return stale;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const stale = stampSite({ check });
  if (check && stale.length) {
    console.error(`out-of-date CSS/JS links in site/: ${stale.join(', ')}\nrun: node scripts/stamp-site.mjs`);
    process.exit(1);
  }
  console.log(check ? 'site links are up to date' : `stamped ${stale.length} pages`);
}
