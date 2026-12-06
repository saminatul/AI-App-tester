import type { Request } from 'express';
import {
  money,
  priceOf,
  type CartLine,
  type Draft,
  type Order,
  type Product,
  type User,
  products,
  services,
} from './store';

export function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });
}

const css = `
:root {
  --ink: #161616;
  --muted: #5c656c;
  --line: #e3e6e8;
  --bg: #f5f6f7;
  --card: #ffffff;
  --accent: #1f6b4a;
  --accent-dark: #174f37;
  --sale: #9a3b2f;
  --radius: 8px;
  --shadow: 0 1px 2px rgba(22, 22, 22, 0.06), 0 8px 24px rgba(22, 22, 22, 0.04);
}
* { box-sizing: border-box; }
a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
body { margin: 0; color: var(--ink); background: var(--bg); font-family: "DM Sans", "Segoe UI", sans-serif; font-size: 16px; line-height: 1.5; }
a { color: inherit; text-decoration: none; }
img { max-width: 100%; display: block; }
button, input, select, textarea { font: inherit; color: inherit; }
.sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); border: 0; }
.wrap { width: min(1160px, calc(100% - 32px)); margin: 0 auto; }
header.bar {
  position: sticky; top: 0; z-index: 20; background: #fff; border-bottom: 1px solid var(--line);
  height: 64px; display: flex; align-items: center;
}
.bar-inner { display: flex; align-items: center; gap: 24px; width: min(1160px, calc(100% - 32px)); margin: 0 auto; }
.logo { font-weight: 700; letter-spacing: -0.03em; font-size: 18px; margin-right: 8px; }
.nav { display: flex; gap: 4px; align-items: center; }
.nav a, .tools a { padding: 8px 10px; border-radius: 6px; font-size: 14px; font-weight: 500; }
.nav a:hover, .tools a:hover, .icon-btn:hover { background: var(--bg); }
.tools { margin-left: auto; display: flex; align-items: center; gap: 4px; }
.glyph { display: none; width: 20px; height: 20px; }
.nav .only-menu { display: none; }
.bag-count { display: inline-block; min-width: 18px; margin-left: 4px; padding: 0 5px; border-radius: 6px; background: var(--ink); color: #fff; font-size: 12px; text-align: center; }
.menu-toggle, .menu-btn { display: none; }
main { padding: 24px 0 64px; }
h1 { font-size: 32px; line-height: 1.15; letter-spacing: -0.03em; margin: 0 0 8px; font-weight: 700; }
h2 { font-size: 22px; letter-spacing: -0.02em; margin: 0 0 12px; }
.muted { color: var(--muted); }
.hero { display: grid; grid-template-columns: 0.9fr 1.1fr; gap: 24px; align-items: stretch; background: #fff; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; box-shadow: var(--shadow); }
.hero-copy { padding: 40px 36px; display: flex; flex-direction: column; justify-content: center; }
.hero-copy p { margin: 0 0 20px; max-width: 38ch; color: var(--muted); }
.hero img { width: 100%; height: 460px; object-fit: cover; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border-radius: 6px; padding: 10px 16px; border: 1px solid transparent; background: var(--accent); color: #fff; font-weight: 600; cursor: pointer; }
.menu-btn { display: none; }
.btn:hover { background: var(--accent-dark); }
.btn.secondary { background: #fff; color: var(--ink); border-color: var(--line); }
.btn.secondary:hover { background: var(--bg); }
.btn.quiet { background: #fff; color: var(--ink); border-color: var(--line); font-weight: 500; }
.btn.danger { background: #fff; color: var(--sale); border-color: #f0d2ce; }
section.block { margin-top: 40px; }
.cats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
.cat { background: #fff; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; box-shadow: var(--shadow); }
.cat img { height: 180px; width: 100%; object-fit: cover; }
.cat span { display: block; padding: 12px 14px 14px; font-weight: 600; }
.grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; box-shadow: var(--shadow); display: flex; flex-direction: column; }
.card .photo { aspect-ratio: 3/4; background: #eef1f2; overflow: hidden; }
.card .photo img { width: 100%; height: 100%; object-fit: cover; }
.card .body { padding: 12px 12px 14px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
.card h3 { margin: 0; font-size: 15px; font-weight: 600; }
.price { font-weight: 600; }
.price s { color: var(--muted); font-weight: 500; margin-right: 6px; }
.price .now { color: var(--sale); }
.stars { color: var(--muted); font-size: 13px; }
.card .row { display: flex; gap: 8px; margin-top: auto; align-items: stretch; }
.card .row form:first-child { flex: 1; }
.card .row form:first-child .btn { width: 100%; }
.card .row .btn { padding: 8px 10px; font-size: 14px; }
.wish { width: 42px; padding: 8px; }
.wish svg { width: 18px; height: 18px; }
.promo { margin-top: 40px; display: grid; grid-template-columns: 1.4fr 1fr; gap: 16px; }
.promo article { background: #fff; border: 1px solid var(--line); border-radius: var(--radius); padding: 24px; box-shadow: var(--shadow); }
.shop-layout { display: grid; grid-template-columns: 220px 1fr; gap: 24px; align-items: start; }
.filters, .panel, .summary { background: #fff; border: 1px solid var(--line); border-radius: var(--radius); padding: 16px; box-shadow: var(--shadow); }
.filters h2 { font-size: 14px; margin: 12px 0 8px; }
.filters label, .field label { display: block; font-size: 14px; font-weight: 600; margin-bottom: 4px; }
.filters .choice { display: flex; gap: 8px; align-items: center; font-weight: 500; margin: 6px 0; }
.toolbar { display: flex; gap: 8px; margin-bottom: 16px; }
.toolbar input, .field input, .field textarea, .field select, .filters input[type="number"], .filters select {
  width: 100%; border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; background: #fff;
}
.toolbar input { flex: 1; }
.field { margin-bottom: 12px; }
.split { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 32px; }
.gallery { display: grid; gap: 8px; }
.gallery .main { background: #fff; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
.gallery .main img { width: 100%; aspect-ratio: 3/4; object-fit: cover; background: #eef1f2; }
.thumbs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.thumbs img { height: 84px; width: 100%; object-fit: cover; border-radius: 6px; border: 1px solid var(--line); background: #eef1f2; }
.swatches, .sizes { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 16px; }
.swatches label, .sizes label { position: relative; border: 1px solid var(--line); border-radius: 6px; padding: 8px 12px; cursor: pointer; background: #fff; }
.swatches input, .sizes input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.swatches input:focus-visible + span, .sizes input:focus-visible + span { outline: 2px solid var(--accent); }
.swatches input:checked + span, .sizes input:checked + span { font-weight: 700; }
.swatches label:has(input:checked), .sizes label:has(input:checked) { border-color: var(--ink); }
.qty { width: 88px; }
.bag-line { display: grid; grid-template-columns: 96px 1fr auto; gap: 16px; padding: 16px 0; border-bottom: 1px solid var(--line); }
.bag-line img { width: 96px; height: 120px; object-fit: cover; border-radius: 6px; background: #eef1f2; }
.bag-layout { display: grid; grid-template-columns: 1.4fr 0.7fr; gap: 24px; align-items: start; }
.steps { display: flex; gap: 8px; list-style: none; padding: 0; margin: 0 0 20px; }
.steps li { flex: 1; font-size: 13px; font-weight: 600; color: var(--muted); padding-bottom: 8px; border-bottom: 2px solid var(--line); }
.steps li.on { color: var(--ink); border-color: var(--accent); }
.alert { background: #fdf2f0; color: #6d2a22; border: 1px solid #f0d2ce; border-radius: 6px; padding: 10px 12px; margin-bottom: 12px; }
.account { display: grid; grid-template-columns: 200px 1fr; gap: 24px; }
.side a { display: block; padding: 8px 10px; border-radius: 6px; font-weight: 500; }
.side a.on, .side a:hover { background: #fff; }
.order { background: #fff; border: 1px solid var(--line); border-radius: var(--radius); padding: 16px; margin-bottom: 12px; }
.status { font-size: 12px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--accent-dark); }
.services { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }
.service { display: grid; grid-template-columns: 160px 1fr; background: #fff; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
.service img { width: 160px; height: 100%; object-fit: cover; min-height: 140px; }
.service div { padding: 16px; }
.looks { display: grid; grid-template-columns: 1.2fr 1fr 1fr; grid-auto-rows: 220px; gap: 8px; }
.looks img { width: 100%; height: 100%; object-fit: cover; border-radius: var(--radius); }
.looks img.wide { grid-row: span 2; height: 100%; }
footer.site { background: #fff; border-top: 1px solid var(--line); padding: 28px 0; }
.foot { display: flex; justify-content: space-between; gap: 16px; font-size: 14px; color: var(--muted); }
footer a { color: var(--ink); font-weight: 600; }
pre { white-space: pre-wrap; background: #161616; color: #f5f6f7; padding: 16px; border-radius: 8px; font-size: 13px; }
.empty { background: #fff; border: 1px dashed var(--line); border-radius: var(--radius); padding: 32px; text-align: center; }
@media (max-width: 1024px) {
  .grid { grid-template-columns: repeat(2, 1fr); }
  .cats { grid-template-columns: repeat(2, 1fr); }
  .hero img { height: 360px; }
}
.filter-toggle { position: absolute; opacity: 0; pointer-events: none; }
.filter-btn { display: none; margin: 0 0 12px; }
@media (max-width: 800px) {
  header.bar { height: auto; }
  .bar-inner { flex-wrap: wrap; row-gap: 4px; padding: 10px 0; }
  .logo { white-space: nowrap; font-size: 16px; }
  .glyph { display: block; }
  .tool-label, .login-desktop { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }
  .nav .only-menu { display: block; }
  .tools a { padding: 8px; }
  .menu-btn { display: inline-flex; }
  .menu-toggle { position: absolute; opacity: 0; }
  .nav { display: none; position: absolute; top: 100%; left: 0; right: 0; background: #fff; border-bottom: 1px solid var(--line); padding: 8px 16px 16px; flex-direction: column; align-items: stretch; }
  .menu-toggle:checked ~ .nav { display: flex; }
  .tools { margin-left: auto; }
  .hero, .split, .bag-layout, .shop-layout, .account, .promo, .service { grid-template-columns: 1fr; }
  .toolbar { display: grid; grid-template-columns: 1fr auto; }
  .toolbar input { grid-column: 1 / -1; width: 100%; }
  .toolbar select { width: 100%; }
  .filter-btn { display: inline-flex; }
  .filters { display: none; }
  .filter-toggle:checked ~ .filters { display: block; }
  .service img { width: 100%; height: 180px; }
  .looks { grid-template-columns: 1fr 1fr; grid-auto-rows: 160px; }
  .looks img.wide { grid-row: auto; }
  .hero-copy { padding: 24px 20px; }
  .hero img { height: 280px; }
  .bag-line { grid-template-columns: 72px 1fr; }
  .bag-line > :nth-child(3) { grid-column: 2; }
}
`;

function stars(rating: number): string {
  return `${rating.toFixed(1)} / 5`;
}

function photo(product: Product): string {
  if (product.broken) {
    return `<img src="${product.image}" alt="${esc(product.name)}" />`;
  }
  return `<img src="${product.image}" alt="${esc(product.name)}" />`;
}

export function productCard(product: Product, wished: boolean): string {
  const price = product.salePrice
    ? `<span class="price"><s>${money(product.price)}</s><span class="now">${money(product.salePrice)}</span></span>`
    : `<span class="price">${money(product.price)}</span>`;
  return `<article class="card">
    <a class="photo" href="/shop/${product.sku}">${photo(product)}</a>
    <div class="body">
      <a href="/shop/${product.sku}"><h3>${esc(product.name)}</h3></a>
      ${price}
      <p class="stars">${stars(product.rating)}</p>
      ${product.stock === false ? '<p class="muted">Sold out</p>' : ''}
      <div class="row">
        <form method="post" action="/bag">
          <input type="hidden" name="sku" value="${product.sku}" />
          <input type="hidden" name="qty" value="1" />
          <input type="hidden" name="size" value="${esc(product.sizes[0])}" />
          <input type="hidden" name="colour" value="${esc(product.colours[0])}" />
          <button class="btn" type="submit">Quick add</button>
        </form>
        <form method="post" action="/wishlist">
          <input type="hidden" name="sku" value="${product.sku}" />
          <button class="btn quiet wish" type="submit" aria-label="${wished ? 'Saved' : 'Save'} ${esc(product.name)}" aria-pressed="${wished ? 'true' : 'false'}">
            <svg viewBox="0 0 24 24" fill="${wished ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 4.6-7 9-7 9z"/></svg>
          </button>
        </form>
      </div>
    </div>
  </article>`;
}

export function layout(title: string, body: string, user: User | null, bagCount: number): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)} · Vale &amp; Thread</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>${css}</style>
</head>
<body>
  <header class="bar">
    <div class="bar-inner">
      <a class="logo" href="/">Vale &amp; Thread</a>
      <input class="menu-toggle" id="menu" type="checkbox" />
      <label class="menu-btn btn quiet" for="menu">Menu</label>
      <nav class="nav">
        <a href="/shop">Shop</a>
        <a href="/collections">Collections</a>
        <a href="/salon">Salon</a>
        <a href="/lookbook">Lookbook</a>
        <a href="/orders">Orders</a>
        <a class="only-menu" href="/login">Log in</a>
      </nav>
      <div class="tools">
        <a class="icon-btn" href="/shop" aria-label="Search"><svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M16 16l5 5"/></svg><span class="tool-label">Search</span></a>
        <a href="/account" aria-label="${user ? esc(user.name) : 'Account'}"><svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="3.2"/><path d="M5 19c1.4-3 3.8-4.5 7-4.5S17.6 16 19 19"/></svg><span class="tool-label">${user ? esc(user.name.split(' ')[0]) : 'Account'}</span></a>
        <a href="/bag" aria-label="Bag, ${bagCount} items"><svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/></svg><span class="tool-label">Bag</span><span class="bag-count">${bagCount}</span></a>
        <a class="login-desktop" href="/login">Log in</a>
      </div>
    </div>
  </header>
  <main>${body}</main>
  <footer class="site">
    <div class="wrap foot">
      <div>Vale &amp; Thread · fashion and the salon.</div>
      <div><a href="/help/sizing">Size guide</a> · <a href="/place-order">Delivery</a> · <a href="/admin">Staff</a></div>
    </div>
  </footer>
</body>
</html>`;
}

export function home(wished: string[]): string {
  const featured = products.filter((item) => !item.broken).slice(0, 4);
  return `<div class="wrap">
    <section class="hero">
      <div class="hero-copy">
        <h1>New season, ready to wear.</h1>
        <p>Dresses, tailoring, and a salon appointment when you want one. Designed to be worn, not just looked at.</p>
        <div class="actions">
          <a class="btn" href="/shop">Shop Collection</a>
          <a class="btn secondary" href="/lookbook">Explore Lookbook</a>
        </div>
      </div>
      <img src="/media/hero.jpg" alt="Model in a black coat walking on a city street" />
    </section>
    <section class="block">
      <h2>Shop by category</h2>
      <div class="cats">
        <a class="cat" href="/shop?category=Dresses"><img src="/media/cat-dresses.jpg" alt="" /><span>Dresses</span></a>
        <a class="cat" href="/shop?category=Tops"><img src="/media/cat-tops.jpg" alt="" /><span>Tops</span></a>
        <a class="cat" href="/shop?category=Accessories"><img src="/media/cat-accessories.jpg" alt="" /><span>Accessories</span></a>
        <a class="cat" href="/shop?category=New%20Arrivals"><img src="/media/cat-new.jpg" alt="" /><span>New Arrivals</span></a>
      </div>
    </section>
    <section class="block">
      <h2>Featured collection</h2>
      <div class="grid">${featured.map((item) => productCard(item, wished.includes(item.sku))).join('')}</div>
    </section>
    <section class="promo">
      <article>
        <h2>Complimentary shipping over $200</h2>
        <p class="muted">Orders placed before 2pm leave the studio the same day in Auckland. Everywhere else, allow three to five days.</p>
        <a class="btn" href="/shop">Shop the edit</a>
      </article>
      <article>
        <h2>The salon is open</h2>
        <p class="muted">Cut, colour, and styling with the same team that fits the clothes.</p>
        <a class="btn secondary" href="/salon">View services</a>
      </article>
    </section>
  </div>`;
}

export function shopPage(
  list: Product[],
  query: Record<string, string>,
  selected: { category: string[]; size: string[]; colour: string[] },
  wished: string[],
): string {
  const categories = ['Dresses', 'Tops', 'Accessories', 'New Arrivals'];
  const sizes = ['XS', 'S', 'M', 'L'];
  const colours = ['Black', 'Ivory', 'Sand', 'Blue'];
  const box = (name: 'category' | 'size' | 'colour', value: string) => {
    const checked = selected[name].includes(value) ? 'checked' : '';
    return `<label class="choice"><input type="checkbox" name="${name}" value="${esc(value)}" ${checked} /> ${esc(value)}</label>`;
  };
  return `<div class="wrap">
    <h1>Shop</h1>
    <form class="toolbar" method="get" action="/shop">
      <label class="sr" for="q">Search products</label>
      <input id="q" name="q" value="${esc(query.q || '')}" placeholder="Search products" />
      <label class="sr" for="sort">Sort</label>
      <select id="sort" name="sort">
        ${['featured', 'price-asc', 'price-desc', 'name'].map((item) => `<option value="${item}" ${query.sort === item ? 'selected' : ''}>${item === 'featured' ? 'Featured' : item === 'price-asc' ? 'Price: low to high' : item === 'price-desc' ? 'Price: high to low' : 'Name'}</option>`).join('')}
      </select>
      <button class="btn" type="submit">Apply</button>
    </form>
    <div class="shop-layout">
      <input class="filter-toggle" id="filters" type="checkbox" />
      <label class="btn quiet filter-btn" for="filters">Filters</label>
      <form class="filters" method="get" action="/shop">
        <input type="hidden" name="q" value="${esc(query.q || '')}" />
        <input type="hidden" name="sort" value="${esc(query.sort || '')}" />
        <h2>Category</h2>
        ${categories.map((item) => box('category', item)).join('')}
        <h2>Size</h2>
        ${sizes.map((item) => box('size', item)).join('')}
        <h2>Colour</h2>
        ${colours.map((item) => box('colour', item)).join('')}
        <h2>Price range</h2>
        <label for="min">Minimum</label>
        <input id="min" name="min" type="number" min="0" value="${esc(query.min || '')}" />
        <label for="max">Maximum</label>
        <input id="max" name="max" type="number" min="0" value="${esc(query.max || '')}" />
        <h2>Availability</h2>
        <label class="choice"><input type="checkbox" name="stock" value="1" ${query.stock === '1' ? 'checked' : ''} /> In stock</label>
        <button class="btn" type="submit">Filter</button>
      </form>
      <div>
        ${list.length ? `<div class="grid">${list.map((item) => productCard(item, wished.includes(item.sku))).join('')}</div>` : `<div class="empty"><h2>No pieces match</h2><p class="muted">Try another word, or clear the filters.</p><a class="btn" href="/shop">Clear filters</a></div>`}
      </div>
    </div>
  </div>`;
}

export function collectionsPage(): string {
  const groups = ['Dresses', 'Tops', 'Accessories', 'New Arrivals'] as const;
  return `<div class="wrap">
    <h1>Collections</h1>
    <p class="muted">Four edits from the current floor.</p>
    ${groups.map((group) => `<section class="block"><h2>${group}</h2><div class="grid">${products.filter((item) => item.category === group).map((item) => productCard(item, false)).join('') || '<p class="muted">Nothing in this edit yet.</p>'}</div></section>`).join('')}
  </div>`;
}

export function productPage(product: Product, wished: boolean): string {
  const related = products.filter((item) => item.sku !== product.sku && item.category === product.category).slice(0, 4);
  const price = product.salePrice
    ? `<p class="price"><s>${money(product.price)}</s><span class="now">${money(product.salePrice)}</span></p>`
    : `<p class="price">${money(product.price)}</p>`;
  return `<div class="wrap">
    <div class="split">
      <div class="gallery">
        <div class="main">${photo(product)}</div>
        <div class="thumbs">${[1, 2, 3, 4].map(() => photo(product)).join('')}</div>
      </div>
      <div>
        <p class="muted">${esc(product.category)}</p>
        <h1>${esc(product.name)}</h1>
        <p class="stars">${stars(product.rating)}</p>
        ${price}
        ${product.stock === false ? '<p class="muted">Sold out</p>' : ''}
        <p>${esc(product.blurb)}</p>
        <form method="post" action="/bag">
          <input type="hidden" name="sku" value="${product.sku}" />
          <p><strong>Colour</strong></p>
          <div class="swatches">
            ${product.colours.map((colour, index) => `<label><input type="radio" name="colour" value="${esc(colour)}" ${index === 0 ? 'checked' : ''} /><span>${esc(colour)}</span></label>`).join('')}
          </div>
          <p><strong>Size</strong></p>
          <div class="sizes">
            ${product.sizes.map((size, index) => `<label><input type="radio" name="size" value="${esc(size)}" ${index === 0 ? 'checked' : ''} /><span>${esc(size)}</span></label>`).join('')}
          </div>
          <label for="qty">Quantity</label>
          <input class="qty" id="qty" name="qty" type="number" min="1" max="9" value="1" />
          <div class="actions">
            <button class="btn" type="submit" name="next" value="bag">Add to bag</button>
            <button class="btn secondary" type="submit" name="next" value="checkout">Buy now</button>
          </div>
        </form>
        <form method="post" action="/wishlist">
          <input type="hidden" name="sku" value="${product.sku}" />
          <button class="btn quiet" type="submit">${wished ? 'Saved' : 'Save to wishlist'}</button>
        </form>
        <section class="block"><h2>Description</h2><p>${esc(product.description)}</p></section>
        <section class="block"><h2>Materials</h2><p>${esc(product.materials)}</p></section>
        <section class="block"><h2>Shipping</h2><p>Free over $200. Auckland orders placed before 2pm leave the same day. Other addresses take 3–5 days.</p></section>
        <section class="block"><h2>Returns</h2><p>Unworn items can be returned within 14 days. Earrings are final sale.</p></section>
      </div>
    </div>
    <section class="block">
      <h2>Complete the look</h2>
      <div class="grid">${(related.length ? related : products.filter((item) => item.sku !== product.sku).slice(0, 4)).map((item) => productCard(item, false)).join('')}</div>
    </section>
  </div>`;
}

export function bagPage(lines: { line: CartLine; product: Product }[]): string {
  if (!lines.length) {
    return `<div class="wrap"><h1>Bag</h1><div class="empty"><h2>Your bag is empty</h2><p class="muted">Add a piece from the shop and it will show up here.</p><a class="btn" href="/shop">Shop collection</a></div></div>`;
  }
  const subtotal = lines.reduce((sum, item) => sum + priceOf(item.product) * item.line.qty, 0);
  const shipping = subtotal >= 200 || subtotal === 0 ? 0 : 12;
  return `<div class="wrap">
    <h1>Bag</h1>
    <div class="bag-layout">
      <div class="panel">
        ${lines.map(({ line, product }) => `<div class="bag-line">
          <a href="/shop/${product.sku}">${photo(product)}</a>
          <div>
            <strong>${esc(product.name)}</strong>
            <p class="muted">${esc(line.colour)} · ${esc(line.size)}</p>
            <form method="post" action="/bag/qty">
              <input type="hidden" name="sku" value="${line.sku}" />
              <input type="hidden" name="size" value="${esc(line.size)}" />
              <input type="hidden" name="colour" value="${esc(line.colour)}" />
              <label for="q-${line.sku}-${line.size}">Quantity</label>
              <input id="q-${line.sku}-${line.size}" name="qty" type="number" min="1" max="9" value="${line.qty}" />
              <button class="btn quiet" type="submit">Update</button>
            </form>
          </div>
          <div>
            <strong>${money(priceOf(product) * line.qty)}</strong>
            <form method="post" action="/bag/remove">
              <input type="hidden" name="sku" value="${line.sku}" />
              <input type="hidden" name="size" value="${esc(line.size)}" />
              <input type="hidden" name="colour" value="${esc(line.colour)}" />
              <button class="btn danger" type="submit">Remove</button>
            </form>
          </div>
        </div>`).join('')}
      </div>
      <aside class="summary">
        <h2>Summary</h2>
        <p>Subtotal <strong>${money(subtotal)}</strong></p>
        <p>Shipping <strong>${shipping === 0 ? 'Free' : money(shipping)}</strong></p>
        <p>Estimated total <strong>${money(subtotal + shipping)}</strong></p>
        <a class="btn" href="/place-order?step=contact">Proceed to checkout</a>
      </aside>
    </div>
  </div>`;
}

const steps = ['Contact', 'Delivery', 'Payment', 'Review'] as const;

function stepList(current: number): string {
  return `<ol class="steps">${steps.map((label, index) => `<li class="${index === current ? 'on' : ''}">${index + 1}. ${label}</li>`).join('')}</ol>`;
}

export function checkoutPage(step: number, draft: Draft, error: string, summary: string): string {
  const alert = error ? `<p class="alert" role="alert">${esc(error)}</p>` : '';
  let form = '';
  if (step === 0) {
    form = `<form method="post" action="/place-order">
      <input type="hidden" name="step" value="contact" />
      ${alert}
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" value="${esc(draft.email)}" /></div>
      <div class="field"><label for="phone">Phone</label><input id="phone" name="phone" value="${esc(draft.phone)}" /></div>
      <button class="btn" type="submit">Continue</button>
    </form>`;
  } else if (step === 1) {
    form = `<form method="post" action="/place-order">
      <input type="hidden" name="step" value="delivery" />
      ${alert}
      <div class="field"><label for="name">Full name</label><input id="name" name="name" value="${esc(draft.name)}" /></div>
      <div class="field"><label for="address">Delivery address</label><input id="address" name="address" value="${esc(draft.address)}" /></div>
      <div class="field"><label for="note">Delivery note</label><textarea id="note" name="note">${esc(draft.note)}</textarea></div>
      <button class="btn" type="submit">Continue</button>
    </form>`;
  } else if (step === 2) {
    form = `<form method="post" action="/place-order">
      <input type="hidden" name="step" value="payment" />
      ${alert}
      <div class="field"><label for="card">Card number</label><input id="card" name="card" inputmode="numeric" placeholder="16 digits" value="${esc(draft.card)}" /></div>
      <p class="muted">This demo does not charge a card. The number is checked for length only.</p>
      <button class="btn" type="submit">Continue</button>
    </form>`;
  } else {
    form = `<form method="post" action="/place-order">
      <input type="hidden" name="step" value="review" />
      ${alert}
      ${summary}
      <button class="btn" type="submit">Place order</button>
    </form>`;
  }
  return `<div class="wrap" style="max-width:720px"><h1>Checkout</h1>${stepList(step)}<div class="panel">${form}</div></div>`;
}

export function orderPage(order: Order): string {
  return `<div class="wrap" style="max-width:720px">
    <p class="status">${esc(order.status)}</p>
    <h1>Order confirmed</h1>
    <p>Order number <strong>${order.id}</strong></p>
    <div class="panel">
      <p>${esc(order.item)}${order.size ? ` · ${esc(order.size)} · ${esc(order.colour || '')}` : ''}</p>
      <p>Total ${money(order.total)}</p>
      <p>Deliver to ${esc(order.address)}</p>
      <p>Email ${esc(order.email)}</p>
      <p>Phone ${esc(order.phone)}</p>
      <p>Placed ${esc(order.placedAt)}</p>
      <p>Estimated delivery: 3–5 days.</p>
    </div>
    <p><a class="btn" href="/orders/${order.id}">View order</a> <a class="btn secondary" href="/orders">Order history</a></p>
  </div>`;
}

export function ordersPage(list: Order[], who: string): string {
  const rows = list.length
    ? list.map((order) => `<article class="order">
        <p class="status">${esc(order.status)}</p>
        <h2><a href="/orders/${order.id}">Order ${order.id}</a></h2>
        <p class="muted">${esc(order.placedAt)}</p>
        <p>${esc(order.item)}</p>
        <p>Total ${money(order.total)}</p>
      </article>`).join('')
    : `<div class="empty"><h2>No orders yet</h2><a class="btn" href="/shop">Shop collection</a></div>`;
  return `<div class="wrap"><h1>Orders</h1><p class="muted">Showing orders for ${esc(who)}.</p>${rows}</div>`;
}

export function accountPage(user: User, section: string): string {
  const nav = [
    ['profile', 'Profile'],
    ['orders', 'Orders'],
    ['addresses', 'Addresses'],
    ['payment', 'Payment methods'],
  ] as const;
  let content = '';
  if (section === 'orders') content = `<p><a class="btn" href="/orders">Open order history</a></p>`;
  else if (section === 'addresses') content = `<div class="panel"><h2>Saved address</h2><p>${esc(user.address)}</p></div>`;
  else if (section === 'payment') content = `<div class="panel"><h2>Saved card</h2><p>Visa ···· 4242</p><p class="muted">Shown for the demo account. No charge is made.</p></div>`;
  else content = `<div class="panel"><h2>${esc(user.name)}</h2><p>${esc(user.email)}</p><p>${esc(user.phone)}</p><p>${esc(user.address)}</p></div>`;
  return `<div class="wrap">
    <h1>Account</h1>
    <div class="account">
      <nav class="side">
        ${nav.map(([id, label]) => `<a class="${section === id ? 'on' : ''}" href="/account/${id}">${label}</a>`).join('')}
        <a href="/login">Log in</a>
        <a href="/logout">Log out</a>
      </nav>
      <div>${content}</div>
    </div>
  </div>`;
}

export function loginPage(): string {
  return `<div class="wrap" style="max-width:480px">
    <h1>Log in</h1>
    <div class="panel">
      <form method="post" action="/login">
        <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" /></div>
        <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" /></div>
        <p>Captcha</p>
        <img src="/captcha.png" id="captcha" alt="" width="180" height="64" />
        <p class="muted">Desk code 4821</p>
        <div class="field"><input name="captcha" /></div>
        <button class="btn" type="submit">Log in</button>
        <script>
          document.getElementById('captcha').addEventListener('error', function () {
            document.getElementById('captcha-box').textContent = 'loaded';
          });
        </script>
      </form>
      <p><a href="/login?failed=1">Trouble signing in?</a></p>
      <p class="muted">Maya Vale · maya@vale.test<br />Leo Hart · leo@vale.test<br />Password for both is password123. The captcha is not checked.</p>
    </div>
  </div>`;
}

export function salonPage(): string {
  return `<div class="wrap">
    <h1>Salon</h1>
    <p>Professional styling, tailored to you.</p>
    <div class="services">
      ${services.map((service) => `<article class="service">
        <img src="${service.image}" />
        <div>
          <h2>${esc(service.name)}</h2>
          <p class="muted">${service.minutes} min · ${money(service.price)}</p>
          <p>${esc(service.blurb)}</p>
          <a class="btn" href="/salon/${service.slug}">Book</a>
        </div>
      </article>`).join('')}
    </div>
  </div>`;
}

export function salonBookPage(name: string, slug: string, error: string): string {
  return `<div class="wrap" style="max-width:560px">
    <h1>Book ${esc(name)}</h1>
    <div class="panel">
      ${error ? `<p class="alert" role="alert">${esc(error)}</p>` : ''}
      <form method="post" action="/salon/${esc(slug)}">
        <div class="field"><label for="guest">Your name</label><input id="guest" name="guest" /></div>
        <div class="field"><label for="when">Preferred day</label><input id="when" name="when" type="date" /></div>
        <button class="btn" type="submit">Request booking</button>
      </form>
    </div>
  </div>`;
}

export function bookedPage(name: string, when: string): string {
  return `<div class="wrap" style="max-width:560px"><h1>Booking requested</h1><div class="panel"><p>${esc(name)} · ${esc(when)}</p><p class="muted">The studio will confirm by email. This demo does not send mail.</p><a class="btn" href="/salon">Back to salon</a></div></div>`;
}

export function lookbookPage(): string {
  return `<div class="wrap">
    <h1>Lookbook</h1>
    <p class="muted">The current season, in clothes and in the chair.</p>
    <div class="looks">
      <img class="wide" src="/media/look-1.jpg" alt="Look one" />
      <img src="/media/look-2.jpg" alt="Look two" />
      <img src="/media/look-3.jpg" alt="Look three" />
      <img src="/media/hero.jpg" alt="Look four" />
      <img src="/media/ivory-slip.jpg" alt="Look five" />
    </div>
    <p id="gallery">Loading the looks…</p>
    <p><a class="btn secondary" href="/lookbook/runway">Watch the runway</a></p>
    <script>
      document.getElementById('runway-strip').textContent = 'ready';
    </script>
    <script>
      fetch('/api/reports').then(function (r) { return r.json(); }).then(function () {
        var el = document.getElementById('gallery');
        if (el) el.textContent = 'Looks ready';
      });
    </script>
  </div>`;
}

export function adminPage(list: User[]): string {
  return `<div class="wrap"><h1>Staff</h1><p>Everyone with this address can see the book.</p><div class="panel"><ul>${list.map((user) => `<li>${esc(user.name)} — ${esc(user.email)} — ${esc(user.phone)}</li>`).join('')}</ul><button class="btn danger" type="button">Delete all users</button></div></div>`;
}

export function messagePage(title: string, text: string): string {
  return `<div class="wrap"><h1>${esc(title)}</h1><div class="panel"><p>${text}</p></div></div>`;
}

export function crashPage(stack: string): string {
  return `<div class="wrap"><h1>Something broke</h1><pre>${esc(stack)}</pre></div>`;
}

export function bagCountFor(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.qty, 0);
}

export function readQuery(req: Request): Record<string, string> {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value === 'string') query[key] = value;
    else if (Array.isArray(value) && typeof value[0] === 'string') query[key] = value[0];
  }
  return query;
}
