import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Link previews (WhatsApp, Facebook) need absolute URLs. Hosts tell us theirs at build time.
const site = (process.env.SITE_URL || process.env.CF_PAGES_URL || process.env.DEPLOY_PRIME_URL || '').replace(/\/*$/, '/');

export default defineConfig({
  base: './', // relative URLs: one build works at a domain root and under /repo-name/
  server: { host: '127.0.0.1', port: 5199 },
  preview: { host: '127.0.0.1', port: 5199 },
  build: {
    target: ['es2022', 'safari16.4'],
    chunkSizeWarningLimit: 2900, // the photo renderer; loaded only by tours with a splat
    rolldownOptions: { input: { tour: resolve(import.meta.dirname, 'index.html'), listing: resolve(import.meta.dirname, 'listing.html') } },
  },
  plugins: [{
    name: 'site-url',
    transformIndexHtml: (html) => html.replace('<!--site-url-->', site === '/' ? '' : `<meta property="og:url" content="${site}" />\n    <meta property="og:image" content="${site}tours/demo/poster.webp" />`),
  }],
});
