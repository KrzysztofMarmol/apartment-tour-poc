# Hosting for $0

`npm run build` writes a fully static site to `dist/`. URLs are relative, so the same build works at a domain root and under `/repo-name/`. No server, database, API key or paid service is involved.

## Which host

Limits checked on 29 December 2026 in each provider's own documentation. They change, so check again before you rely on them.

| Host | Free allowance | Commercial listings? | Use it for |
|---|---|---|---|
| **[Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/)** | [Unlimited static requests](https://developers.cloudflare.com/pages/functions/pricing/), 20,000 files, **25 MiB per file**, 500 builds a month | No restriction in the pages we read | **Real listings** |
| [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) | 1 GB site, 100 GB a month (soft limit), public repository on the Free plan | **No**: "not intended for or allowed to be used as a free web-hosting service to run your online business" | This demo |
| [Netlify Free](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) | 300 credits a month with a hard limit. At 20 credits per GB that is at most 15 GB of traffic | No restriction in the pages we read | Low traffic |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby) | 100 GB a month | **No**: Hobby is for ["personal or non-commercial use"](https://vercel.com/legal/terms) | Private experiments |

## Cloudflare Pages

From your computer:

```sh
npx wrangler login            # once, opens the browser
npm run deploy:cloudflare     # builds and uploads dist/
```

You get `https://<project>.pages.dev`. The project name is in [`wrangler.toml`](../wrangler.toml).

Or connect the Git repository in the dashboard: build command `npm run build`, output directory `dist`, environment variable `NODE_VERSION=24`.

## GitHub Pages

The included [workflow](../.github/workflows/pages.yml) tests, builds and deploys every push to `main`. In a fork, set *Settings → Pages → Source* to **GitHub Actions**. Do not commit homes you have no permission to show: the repository is public, and so is its history.

## Netlify or Vercel

Build command `npm run build`, publish directory `dist`, Node 24. `public/_headers` also works on Netlify.

## Bandwidth

| | Download, compressed |
|---|---|
| Embedded tour before the visitor taps | about 0.1 MB |
| Walkable tour (measured model) | about 0.35 MB |
| Photo layer | about 1 MB of code + the splat file |

A 15 MB splat viewed 1,000 times is 15 GB: nothing on Cloudflare, 15% of the GitHub allowance, a whole month on Netlify. Keep each splat under 25 MiB, or Cloudflare Pages rejects it.

## Custom domain

1. Cloudflare: *Workers & Pages → project → Custom domains*, e.g. `spacery.twoja-agencja.pl`. GitHub: *Settings → Pages → Custom domain*.
2. Add the `CNAME` record the host shows you. The certificate is automatic and free; the domain itself is the only cost.
3. Build with `SITE_URL=https://spacery.twoja-agencja.pl npm run build`, so link previews in WhatsApp and Facebook get an absolute image URL.

## Embedding

**Share → Embed code** in the viewer gives a ready snippet:

```html
<iframe src="https://example.pages.dev/?tour=demo&amp;embed=1" title="Virtual tour"
  loading="lazy" allow="fullscreen; clipboard-write" style="width:100%;height:min(75vh,640px);border:0"></iframe>
```

The embed shows a still image and loads 3D only after a tap. Do not add `X-Frame-Options` or a restrictive `frame-ancestors` on the host. Many listing portals strip iframes: use the plain link there.

| Parameter | Values |
|---|---|
| `tour` | folder name in `public/tours/` |
| `mode` | `walk`, `orbit`, `top` |
| `room` | room id to start in |
| `lang` | `pl`, `en` |
| `embed`, `autostart` | `1` = embed with tap-to-start; add `autostart=1` to skip the tap |
| `layer` | `model` = never load the photo layer |

## Taking a tour down

Delete `public/tours/<id>/` and redeploy. On GitHub the files stay in the repository history.
