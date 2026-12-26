/**
 * Prepares dist/ for static hosting without rewrites (GitHub Pages):
 * fixed routes get their own index.html, everything else falls back to 404.html.
 */
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(process.argv[2] ?? 'dist');
const index = path.join(dist, 'index.html');
const routes = [
  'services',
  'track',
  'history',
  'book',
  'workshop',
  'workshop/schedule',
  'workshop/overview',
  'workshop/clients',
];

for (const route of routes) {
  fs.mkdirSync(path.join(dist, route), { recursive: true });
  fs.copyFileSync(index, path.join(dist, route, 'index.html'));
}
fs.copyFileSync(index, path.join(dist, '404.html'));
console.log(`Prepared ${routes.length} routes and 404.html`);
