# Quince outfit builder

I built this to put together full outfits from Quince's catalog, from socks and shoes up to jackets and a bag. It's an independent tool with its own look, not a copy of Quince's site, from socks and shoes up through pants, shirts, sweaters and jackets. It's a static Astro site on GitHub Pages. The catalog, the shared looks and the sync results are all plain JSON files in this repo, so every change is a commit I can read in a diff, and every deploy rebuilds the site from them.

## How it fits together

```
src/data/products/<id>.json   one file per product (the catalog)
src/data/looks/<id>.json      shared saved looks
src/data/sync-report.json     summary of the last sync, shown on the Catalog page
src/content.config.ts         zod schemas: a malformed file fails the build
src/lib/stylist.ts            outfit scoring and picking
src/lib/looks.ts              "does this look still have all its pieces?"
src/lib/illustrate.ts         generated product illustrations (one SVG per product)
src/pages/img/[id].svg.ts     writes them to /img/<id>.svg at build
src/pages/                    Build (/), Saved looks (/looks/), Catalog (/catalog/)
scripts/catalog.mjs           CLI for adding, editing, stocking and removing products
scripts/sync.mjs              compares the catalog with quince.com
scripts/check-looks.mjs       runs before every build and flags broken looks
.github/workflows/deploy.yml  push to main → tests → check → build → Pages
```

GitHub Pages only serves static files, so there's no server and no live database. I treat the repo as the database: the site reads it at build time, and I write to it with the CLI, the sync, or GitHub's web editor.

## Setup

```sh
npm install
npm run dev        # http://localhost:4321
npm test           # sync parser tests
npm run build      # check + build into dist/
```

To deploy, push to a GitHub repo and open **Settings → Pages → Source: GitHub Actions**. The workflow sets the base path to `/<repo-name>/`. If I use a custom domain or a `<user>.github.io` repo, I change `BASE_PATH` to `/` in `.github/workflows/deploy.yml`.

The workflow also passes the repo name to the site. That's what turns on the **Edit**, **Remove** and **Create file on GitHub** buttons, so I can manage the catalog from a phone without a terminal.

## The builder

The look shows as one styled flat-lay. Selecting a piece, either on the flat-lay or in the row of piece tabs under it, opens its tray:

- **Color swatches:** the other colors of that same product.
- **Alternatives:** a swipeable row of other options, ranked for this look.
- **Actions:** Shuffle, Lock, Remove (for optional pieces) and View on Quince.

"More ways to wear it" shows four alternate looks built from the same settings, keeping anything I've locked. On a phone, the total and the Shuffle and Save buttons stay docked at the bottom.

## How the outfit picking works

Each slot is filled in a set order: pants, top, mid layer, outer layer, shoes, socks, bag. The pants anchor the look, and the socks need to know the shoes. For every slot, each in-stock product gets a score:

- **Occasion fit**: each product has a dressiness from 1 (lounge) to 5 (dressy). Lounge targets 1, office targets 4, dinner targets 4.5, and the further a piece is from the target, the lower it scores.
- **Weather**: `sea` lists the weather a piece suits (`w`, `m`, `c`). Off-season pieces only get used if nothing else fits.
- **Color**: each piece has a family: neutral, earth, blue, red or green. The scorer allows one color story, penalizes a second, and rewards light/dark contrast between the top and the pants so looks don't go muddy.
- **Bags**: size follows the day. Weekenders and duffles go with travel, totes with the office, and small crossbodies with dinners and weekends. Leather bags score higher when they echo the shoes. Lounge looks skip the bag.
- **Socks**: with dress shoes (dressiness 4+), the sock matches the trousers so the leg reads as one line. With casual shoes, it matches the shoe. Ballet flats, drivers and sandals are marked `bare` and get no socks.

The pick is weighted-random among the top six, so **Build** gives variety without ever choosing a bad pairing.

## Keeping the catalog current

### How products get from Quince into the repo

Quince has no public product API, so the sync reads the same pages a browser does:

1. **Existing products.** It fetches each product's own page and reads the price. A 404, or a redirect away from the product, means the product is gone and gets marked `unavailable`. If a page that was gone loads again, the product is restocked.
2. **New products.** It fetches the department pages in `scripts/sync.config.json` and collects every product + color link. Any link that isn't in the catalog yet gets its page read. It's added as a **draft**, with a swatch, color family, dressiness and weather guessed from the names.
3. **Socks** are skipped. Quince's listings don't link to individual socks, so I check those by hand.

Quince's pages don't carry structured product data (no JSON-LD or price meta tags), so `scripts/lib/quince.mjs` reads the HTML defensively:

- It takes the first visible `$` price that isn't labelled "originally" or "was".
- If there isn't one, it falls back to price fields in embedded page state.
- If it still can't find a price, it reports the page as unreadable and leaves the product alone. It never guesses.

### The routine

```sh
npm run sync                     # dry run: prints every change, writes nothing
npm run sync -- --write          # apply it
npm run catalog -- list --status draft
npm run catalog -- edit <id> --hex "#3d3d3f" --fam n --f 3   # fix any bad guesses
npm run catalog -- publish <id>  # or: publish --all-drafts
npm run check                    # which shared looks now need a swap
git add -A && git commit -m "Sync catalog" && git push
```

The sync has two guards against a bad run:

- It writes nothing without `--write`.
- If more than 40% of products look gone at once, it refuses to write. That pattern means I've been blocked or the site changed, not that Quince dropped half its line. `--force` overrides it.

If Quince changes its markup and pages start coming back unreadable, I run `npm run sync -- --save-html .sync-html`, look at a saved page, adjust `readProduct` or `readListing`, and add the page as a test case in `scripts/test/`.

I keep the sync manual and slow on purpose: two requests at a time with a pause between them. It's a personal catalog check, not a crawler, and I don't want to hammer someone else's store.

### Changing products by hand

```sh
npm run catalog -- add --g m --slot shoes --color "White" --name "Italian Leather Everyday Sneaker" \
  --url "https://www.quince.com/unisex/100-leather-low-top-sneaker?color=white&gender=men" --price 100
npm run catalog -- edit <id> --price 89.9
npm run catalog -- stock <id> out      # or: in
npm run catalog -- remove <id>
npm run catalog -- show <id>
```

`add` guesses anything I leave out. I prefer `stock <id> out` over `remove`, because a saved look can still show what used to be in that slot.

The Catalog page has an **Add a product** form too. It produces the file contents, a matching CLI command and, on the deployed site, a link that opens GitHub's new-file page already filled in.

## Product images

Every product gets an original illustration, generated at build time from its own data:

- The **cut** comes from keywords in the name. Polo, hoodie, half-zip, oxford, camp shirt, parka, overcoat, chino, jeans, jogger, wide leg, loafer, sneaker, boot and ballet flat each have their own shape and details, like collars, plackets, pockets, laces and soles.
- The **color** comes from the swatch `hex`.
- The **fabric** texture comes from name and color words: knit rib, cable, denim twill, corduroy wale, linen slub, herringbone, plaid and stripe patterns, quilting, puffer baffles, fur, heathering and leather sheen.

Drafts from the sync get an illustration automatically, so a new product never shows up without an image. If one looks wrong, the fix is usually the product's `hex`, or a keyword in `src/lib/illustrate.ts`.

### Generated product shots

On top of the illustrations, I generated an original studio-style shot for all 253 products with Figma AI. Each one came from a text prompt I wrote from the product's name, cut, fabric and `hex`. None of them were made from Quince's photos, so they're safe to publish. The originals live in the Figma file "Outfit Builder product shots".

The workspace I built this in can't reach figma.com, so the images aren't in the repo yet. `scripts/images/manifest.tsv` lists which generated image belongs to which product, and one command pulls them in:

```sh
npm install        # installs sharp, which converts the images
npm run images     # downloads, converts and links every image
git add public/images/products src/data/products && git commit -m "Add product shots"
```

- **What it does:** `scripts/images/download.mjs` fetches each PNG four at a time, resizes it to 800px wide, saves it as WebP (about 30–60 KB each) in `public/images/products/<id>.webp`, and sets `"image": "images/products/<id>.webp"` in the product's JSON file.
- **Re-running:** it skips images that are already downloaded, so it's safe to run again after a network hiccup. `--force` downloads everything again.
- **The links expire.** Figma keeps each generated-image link alive for 7 days, so these stop working around **December 20, 2026**. After that, the script reports them as expired. The images are still in the Figma file, so I can export them from there, name each one `<id>.png`, and point the catalog at it with `npm run catalog -- edit <id> --image images/products/<id>.png`.
- **Undo:** `npm run images -- --unlink` removes the `image` field from every product that points at `images/products/`, so they go back to the illustrations.
- **Shared images:** ten women's socks are the same item as a men's sock, so they share its image.
- **New products:** a product added later has no shot, so it shows its illustration until I generate one and add a line to the manifest.

### Private photos, on my computer only

When I want to see the real products while I'm styling, I use private photo mode:

```sh
npm run photos          # collects photo addresses into .private/photos.json
npm run dev             # the site now shows Quince's photos, with a blue banner saying so
npm run photos -- --clear   # back to illustrations
```

- **How it works:** `npm run photos` saves photo addresses, not image files. They come from the product cards on the department pages, which show the right color, or from the product page when a card has no photo. The file sits in `.private/`, which is gitignored. My browser then loads each photo straight from quince.com, the same as browsing their site, with no referrer.
- **Why it stays private:** the site only reads that file under `npm run dev` or a local build with `PRIVATE_PHOTOS=1`. It never reads it on CI, so the GitHub Pages deploy always ships the illustrations. The one way to leak the photos is to build with `PRIVATE_PHOTOS=1` and upload that `dist/` by hand, so I don't do that.
- **Missing or wrong photos:** socks have no product pages, so they keep their illustrations. If a photo shows the wrong color, I fix that line in `.private/photos.json`.

### Using real product photos on the public site

I don't pull Quince's product photos into the site. They're Quince's copyrighted photography, and this site is public. If you get permission, for example through Quince's affiliate program on impact.com, which provides approved creative assets, add the photo to a product:

```sh
npm run catalog -- edit <id> --image "https://…approved-image-url…"
# or drop a file in public/images/ and point at it:
npm run catalog -- edit <id> --image images/m-shoes-white-sneaker.jpg
npm run catalog -- edit <id> --no-image   # back to the illustration
```

A product with an `image` shows that photo everywhere. If the photo fails to load, the page falls back to the illustration.

## Saved looks

- **This browser:** the Save look button keeps a look in localStorage, so it's private to that browser.
- **Shared:** a look becomes shared when its file is in `src/data/looks/`. The Share to repo button on the Saved looks page gives me the file, or opens GitHub with it filled in.

On every deploy, `scripts/check-looks.mjs` lists the shared looks that point at an unavailable or removed product, and the Saved looks page shows them flagged. **Fix with replacements** opens the look in the builder with the good pieces locked and the missing ones re-picked to match. Adding `--strict` to the check in the workflow blocks deploys until every look is fixed.

## Product file format

```jsonc
{
  "g": "m",                 // m, w, or u (both wardrobes, e.g. most bags)
  "slot": "shoes",          // jacket | layer | shirt | pants | socks | shoes | bag
  "color": "White",
  "name": "Italian Leather Everyday Sneaker",
  "hex": "#f4f3ef",         // swatch, approximate
  "price": 100,
  "url": "https://www.quince.com/…",
  "f": 2,                   // dressiness 1–5
  "sea": "wmc",             // warm / mild / cold
  "fam": "n",               // n neutral, e earth, b blue, r red, g green
  "bare": false,            // shoes worn without socks
  "catLink": false,         // true when url is a department page (socks)
  "status": "active",       // active | unavailable | draft
  "source": "seed",         // seed | sync | manual
  "lastSeen": "2026-12-12", // last time the sync saw it live
  "updated": "2026-12-12"
}
```

The id is the file name, built from wardrobe, slot, color and name. It stays the same if I later rename the product, so saved looks don't break.

## Notes

- The catalog has 253 products. The first 165 came from Quince's department pages on 2026-12-12. On 2026-12-13 I added 88 more: bags, women's tops and sweaters, and men's sweaters, through `node scripts/import-list.mjs scripts/import/2026-12-13.txt --write`. It's still roughly the first page of each department, not the whole store.
- Several department paths in `scripts/sync.config.json` are marked `"verified": false`. They're my best guesses at where sweaters, jackets and tops live. The sync warns and moves on if one 404s, and fixing a path there is all it takes.
- This project isn't affiliated with Quince. Prices change, so check the product page before buying.
