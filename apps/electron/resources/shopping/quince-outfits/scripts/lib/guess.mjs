// First guesses for products found by the sync. They land as drafts, so a
// person checks them before the builder ever uses them. The guesses only need
// to be close: swatch and family drive color harmony, f drives occasion fit.

// Checked longest-first so "heather charcoal" beats "charcoal".
const COLORS = [
  ['midnight black', '#151516', 'n'], ['true black', '#19191a', 'n'], ['bold black', '#1a1a1a', 'n'], ['black', '#1a1a1b', 'n'],
  ['bright white', '#f7f7f5', 'n'], ['classic white', '#f6f6f4', 'n'], ['white', '#f5f4f0', 'n'], ['ivory', '#ece6d6', 'n'], ['cream', '#ece4d2', 'n'], ['bone', '#e3dccb', 'n'], ['ecru', '#e6dcc4', 'n'], ['oatmeal', '#d6cbb6', 'e'],
  ['heather charcoal', '#46474a', 'n'], ['dark charcoal', '#333436', 'n'], ['charcoal', '#3d3d3f', 'n'], ['graphite', '#55565a', 'n'], ['slate', '#5b6168', 'n'], ['steel grey', '#6f7377', 'n'], ['light grey', '#c5c5c2', 'n'], ['heather grey', '#9e9d9a', 'n'], ['grey', '#8e8e8c', 'n'], ['gray', '#8e8e8c', 'n'], ['fog', '#c9c6bd', 'n'], ['stone', '#c8c0ae', 'n'],
  ['deep navy', '#1f2a44', 'n'], ['dark navy', '#1d2740', 'n'], ['true navy', '#1f2a46', 'n'], ['atlas navy', '#22304d', 'n'], ['navy', '#232c46', 'n'], ['midnight', '#22304a', 'n'],
  ['espresso', '#3b2b24', 'e'], ['chocolate', '#4a3022', 'e'], ['coffee', '#3b2a22', 'e'], ['cocoa', '#6a5446', 'e'], ['brown', '#5a3d2b', 'e'], ['tobacco', '#6b4325', 'e'], ['cognac', '#94532a', 'e'], ['whiskey', '#8a5428', 'e'], ['caramel', '#b0814f', 'e'], ['camel', '#b88a57', 'e'], ['tan', '#b98a5c', 'e'], ['teak', '#8a6143', 'e'], ['pecan', '#8a5d3a', 'e'], ['peanut', '#a7743f', 'e'],
  ['khaki', '#b5a47c', 'e'], ['sand', '#cdbb96', 'e'], ['beige', '#d3c3a6', 'e'], ['flax', '#d8c9a8', 'e'], ['wheat', '#d9c49b', 'e'], ['latte', '#c7ae92', 'e'], ['dune', '#c9b18e', 'e'], ['olive', '#5d5c3c', 'e'],
  ['indigo', '#3f5070', 'b'], ['denim', '#4f6f93', 'b'], ['chambray', '#8aa2c0', 'b'], ['sky', '#a9c3dc', 'b'], ['pale blue', '#b9cde3', 'b'], ['light blue', '#b5c9dc', 'b'], ['storm blue', '#4a5d70', 'b'], ['ocean', '#3f5f7a', 'b'], ['teal', '#4f7a7c', 'b'], ['blue', '#4f6f93', 'b'],
  ['burgundy', '#5c1f2a', 'r'], ['wine', '#5b1f27', 'r'], ['merlot', '#5b1f27', 'r'], ['garnet', '#6b1a24', 'r'], ['brick', '#8a3326', 'r'], ['rust', '#9a4a2a', 'r'], ['red', '#a3232a', 'r'], ['pink', '#e0a0b0', 'r'], ['blush', '#e9c3bf', 'r'], ['rose', '#c98a8f', 'r'],
  ['forest', '#2f3d2e', 'g'], ['spruce', '#2f423b', 'g'], ['sage', '#9aa58c', 'g'], ['moss', '#5f6b45', 'g'], ['seaweed', '#4a5238', 'g'], ['green', '#4f6a4a', 'g'],
];

export function guessColor(colorName) {
  const c = colorName.toLowerCase();
  for (const [k, hex, fam] of COLORS) if (c.includes(k)) return { hex, fam, matched: k };
  return { hex: '#888888', fam: 'n', matched: null };
}

export function guessSlot(name, fallback) {
  const n = name.toLowerCase();
  if (/\bsocks?\b/.test(n)) return 'socks';
  if (/\b(tote|crossbody|duffle|weekender|backpack|clutch|satchel|belt bag|handbag|shoulder bag)\b/.test(n)) return 'bag';
  if (/sneaker|loafer|boot|sandal|mule|ballet flat|huarache|trainer|slipper|clog|runner|derby|oxford shoe|\bflats?\b/.test(n)) return 'shoes';
  if (/parka|puffer|\bcoat\b|overcoat|bomber|barn jacket|rain jacket|shirt jacket|trucker|faux fur|leather .*jacket|jacket/.test(n) && !/overshirt jacket/.test(n)) return 'jacket';
  if (/overshirt|cardigan|hoodie|half[- ]zip|full[- ]zip|sweatshirt|fleece crew|crewneck sweater|cable|turtleneck sweater|v-neck sweater/.test(n)) return 'layer';
  if (/pants|jeans|chinos?|trousers?|joggers?|shorts|skirt/.test(n)) return 'pants';
  if (/tee|t-shirt|shirt|polo|henley|blouse|tank|top|turtleneck|sweater/.test(n)) return 'shirt';
  return fallback || null;
}

export function guessFormality(name) {
  const n = name.toLowerCase();
  if (/full[- ]zip|quarter[- ]zip|half[- ]zip|hoodie|fisherman|chunky|boyfriend/.test(n)) return 2;
  if (/short sleeve sweater polo|rugby|fitted .*t-shirt|tee\b|t-shirt/.test(n)) return /cashmere tee|brushed cashmere/.test(n) ? 3 : 2;
  if (/dress shirt|dress pants|wool dress|overcoat|penny loafer|block heel|kitten heel|silk palazzo|wrap coat/.test(n)) return 5;
  if (/silk|blouse|chiffon/.test(n)) return 4;
  if (/cashmere (crewneck|polo|sweater)|trouser|technical|heeled|chelsea|ballet flat|non-iron|merino.*sweater/.test(n)) return 4;
  if (/oxford|chino|button|polo|loafer|tailored|turtleneck|cocoon|bomber|suede/.test(n)) return 3;
  if (/jogger|sweatpant|hoodie|fleece|lounge|slipper|pajama|sandal|performance|tee|rain boot/.test(n)) return 1;
  return 2;
}

export function guessSeasons(name) {
  const n = name.toLowerCase();
  if (/short sleeve sweater/.test(n)) return 'wm';
  if (/linen|short sleeve|sandal|camp shirt|shorts|tank|huarache/.test(n)) return 'w';
  if (/parka|puffer|down|shearling|overcoat|wool coat|ski|base layer|faux fur|alpaca|yak/.test(n)) return 'c';
  if (/cashmere|wool|corduroy|flannel|fleece|boot|sweater/.test(n)) return 'mc';
  return 'wmc';
}

export const guessBare = (name, slot) => slot === 'shoes' && /ballet flat|huarache|driver|driving loafer|sandal|kitten heel mule|\bflats?\b/i.test(name);

export function titleCase(s) {
  return s.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(And|Or|Of|The)\b/g, (m) => m.toLowerCase());
}
