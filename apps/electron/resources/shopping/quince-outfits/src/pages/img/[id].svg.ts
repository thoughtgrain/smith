// One generated illustration per product, written as a static file at build:
// /img/<product id>.svg. Products with their own `image` still get one, so the
// builder can fall back to it if the photo fails to load.
import type { APIRoute, GetStaticPaths } from 'astro';
import { loadProducts } from '../../lib/data';
import { illustrate } from '../../lib/illustrate';
import type { Product } from '../../lib/types';

export const getStaticPaths: GetStaticPaths = async () =>
  (await loadProducts()).map((p) => ({ params: { id: p.id }, props: { p } }));

export const GET: APIRoute = ({ props }) =>
  new Response(illustrate(props.p as Product), { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' } });
