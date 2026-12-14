import { defineCollection } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { z } from 'astro/zod';

// File name (without .json) is the id, so ids stay stable across renames of fields.
const idFromFile = ({ entry }: { entry: string }) => entry.replace(/\.json$/, '');

const slot = z.enum(['jacket', 'layer', 'shirt', 'pants', 'socks', 'shoes', 'bag']);

const products = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/data/products', generateId: idFromFile }),
  schema: z.object({
    g: z.enum(['m', 'w', 'u']), // u = fits both wardrobes (most bags)
    slot,
    color: z.string().min(1),
    name: z.string().min(1),
    hex: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'hex must look like #a1b2c3'),
    price: z.number().nonnegative(),
    url: z.string().regex(/^https:\/\/(www\.)?quince\.com\//, 'url must be a quince.com link'),
    f: z.number().int().min(1).max(5),
    sea: z.string().regex(/^[wmc]{1,3}$/, 'sea uses the letters w, m, c'),
    fam: z.enum(['n', 'e', 'b', 'r', 'g']),
    bare: z.boolean().default(false),
    catLink: z.boolean().default(false),
    status: z.enum(['active', 'unavailable', 'draft']).default('active'),
    // Optional photo you have the rights to use: an https URL, or a path under public/ such as images/x.jpg.
    // Without one, the site uses the generated illustration at /img/<id>.svg.
    image: z.string().regex(/^(https:\/\/|images\/)/, 'image must be an https URL or a path under public/images/').optional(),
    source: z.string().default('manual'),
    lastSeen: z.string().default(''),
    updated: z.string().default(''),
  }),
});

const looks = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/data/looks', generateId: idFromFile }),
  schema: z.object({
    name: z.string().min(1),
    g: z.enum(['m', 'w']),
    o: z.string(),
    w: z.enum(['w', 'm', 'c']),
    p: z.string().default('a'),
    ids: z.object({
      jacket: z.string().nullable().default(null),
      layer: z.string().nullable().default(null),
      shirt: z.string().nullable().default(null),
      pants: z.string().nullable().default(null),
      socks: z.string().nullable().default(null),
      shoes: z.string().nullable().default(null),
      bag: z.string().nullable().default(null),
    }),
    created: z.string().default(''),
  }),
});

const sync = defineCollection({
  loader: file('./src/data/sync-report.json', { parser: (text) => [{ id: 'report', ...JSON.parse(text) }] }),
  schema: z.object({
    lastRun: z.string().nullable(),
    checked: z.number().default(0),
    priceChanges: z.number().default(0),
    flagged: z.number().default(0),
    restocked: z.number().default(0),
    added: z.number().default(0),
    unreadable: z.number().default(0),
    note: z.string().default(''),
  }),
});

export const collections = { products, looks, sync };
