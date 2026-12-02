# yidisrael.com

The Yiddish Israel-politics news site at https://yidisrael.com.

It is served by the Cloudflare Worker `calm-smoke-d48d` (see `wrangler.jsonc`).
Every page the site shows is a ready-made file in `public/`; the Worker code in
`src/worker.js` only runs for the editor (`/edit`, `/api/...`), so normal visits
cost nothing. Cloudflare Workers Builds deploys every push to `main`.

## Editing on the site

Go to https://yidisrael.com/edit, type the editor password, and you see the
real site with a toolbar on top. Click any text and type. The toolbar does
bold, sizes, fonts, colors, links, lists, pictures (upload, resize, wrap,
drag up and down, credit line), YouTube, Vimeo or Google Drive videos, page settings,
site design (light and dark colors, fonts) and new pages. **שפארן** saves:
the Worker writes the change to this GitHub repo, and Cloudflare puts it
live a minute or two later.

After saving, the Save button turns green ("✓ Saved") and a green line under
the toolbar says so. **✕ Done** closes the editor and shows the normal page; until
Cloudflare has the new version live, the owner sees the saved copy there (from
`/edit/view`) with a green bar. Tapping a link while editing opens that page in
the editor. On the normal site the owner gets a "✎ Edit this page" button, and
`yidisrael.com/edit/<page>` (for example `/edit/news`) opens any page in the editor.

New pages start as drafts (not listed, hidden from search) until you
publish them when you save.

### One-time setup

The Worker needs two secrets (Cloudflare dashboard → Workers → `calm-smoke-d48d`
→ Settings → Variables and Secrets → Add, type "Secret"):

- `EDITOR_PASSWORD`: the password for `/edit`.
- `GITHUB_TOKEN`: a GitHub fine-grained token with access to only this repo
  and the permission **Contents: Read and write**.

Saving only works on yidisrael.com itself. On a preview link the editor runs
is locked and saves nothing. Nobody can edit until the password is set.

Optional: set the Build command (Settings → Build) to `node tools/build.mjs`.
Then every deploy also refreshes the side columns and the header and footer on
every page. Without it, the editor refreshes the page you saved and the lists.

## Sending videos (yidisrael.com/upload)

https://yidisrael.com/upload is a private page for the owner (same password as
the editor, not linked anywhere, noindex). Pick one or more videos of any size,
write what each one is, press Send. The page cuts each video into pieces (8 MB,
smaller on a bad connection), retries failed pieces, and remembers progress in
the phone, so choosing the same video again carries on where it stopped.

The Worker passes each piece straight to GitHub as a blob and checks its git id.
When all pieces are in, one commit puts them on the separate branch
`video-uploads` (never `main`, so uploads don't touch the live site), in
`incoming/<id>/` with `part0001...`, `info.txt`, `info.json`, plus a line in
`index.txt`. Claude's toolkit script `fetch-upload.py` joins them again.

## How the files work

- Each page in `public/` has a `<!--meta {...}-->` line (type, date, order)
  and its own text between `<!--content-->` and `<!--/content-->`. Everything
  else on the page (header, menu, footer, side column, lists) is filled in by
  `tools/site.mjs`.
- `site/site.json`: site name, menu, footer, WhatsApp link.
- `public/site/theme.css`: colors and fonts for light and dark.
- `public/site/manifest.json`: the list of all pages (made by the build).
- Types: `home`, `news`, `article`, `news-list`, `flash-list`, `article-list`, `page`.
  A news page with `"flash": true` is a flash update (בליץ נייעס): it shows in
  the side column and on `/flash`, not in the main news list. `date` can carry
  the WhatsApp time, New York time: `"2026-11-29T18:34"`.
  A news page can point to an explainer article with `"article": "/courts"`.

After changing files by hand, run:

```
node tools/build.mjs
```

### Adding a news page by hand

1. Copy a page in `public/news/` to `<slug>-<YYYY-MM-DD>.html`.
2. Change the meta line (date, and `n` one higher than the newest) and the
   text between the content markers. The first picture becomes the card picture.
3. Run `node tools/build.mjs`, commit and push.

Pages written in the old hand-made format can be converted, word for word, with
`node tools/import-old-news.mjs [old news.html]`, then a build.

Old links still work: `/news/....html`, `/guides` and `/guides.html` go to
`/articles`, and the other `.html` addresses go to the same pages without it.
