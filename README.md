# yidisrael.com

The Yiddish Israel-politics news site at https://yidisrael.com.

It is a static site served by the Cloudflare Worker `calm-smoke-d48d`
(see `wrangler.jsonc`). Everything the site serves is in `public/`.
When this repo is linked to the Worker in Cloudflare (Workers Builds),
every push to the production branch goes live automatically.

## Adding a news page

1. Put the new page in `public/news/`, named `<slug>-<YYYY-MM-DD>.html`
   (copy an existing page there as a starting point).
2. Link it from `public/news.html` and from the home page, `public/index.html`.
3. Commit and push. Cloudflare builds and deploys it in a minute or two.

Images go in `public/assets/`.
