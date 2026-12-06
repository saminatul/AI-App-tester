import crypto from 'node:crypto';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  allocateOrderId,
  carts,
  drafts,
  emptyDraft,
  money,
  orders,
  priceOf,
  productBySku,
  products,
  serviceBySlug,
  sessions,
  users,
  wishlist,
  type CartLine,
  type Draft,
  type User,
} from './store';
import {
  accountPage,
  adminPage,
  bagCountFor,
  bagPage,
  bookedPage,
  checkoutPage,
  collectionsPage,
  crashPage,
  esc,
  home,
  layout,
  loginPage,
  lookbookPage,
  messagePage,
  orderPage,
  ordersPage,
  productPage,
  readQuery,
  salonBookPage,
  salonPage,
  shopPage,
} from './view';

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie || '';
  const match = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function currentUser(req: Request): User | null {
  const token = readCookie(req, 'session');
  if (!token) return null;
  const email = sessions.get(token);
  return users.find((user) => user.email === email) ?? null;
}

function bagId(req: Request, res: Response): string {
  const existing = readCookie(req, 'bag');
  if (existing) {
    if (!carts.has(existing)) carts.set(existing, []);
    if (!drafts.has(existing)) drafts.set(existing, emptyDraft());
    if (!wishlist.has(existing)) wishlist.set(existing, []);
    return existing;
  }
  const id = crypto.randomBytes(8).toString('hex');
  carts.set(id, []);
  drafts.set(id, emptyDraft());
  wishlist.set(id, []);
  res.append('Set-Cookie', `bag=${id}; Path=/`);
  return id;
}

function lines(id: string): CartLine[] {
  return carts.get(id) ?? [];
}

function render(res: Response, title: string, body: string, req: Request): void {
  const id = readCookie(req, 'bag');
  const count = id ? bagCountFor(lines(id)) : 0;
  res.send(layout(title, body, currentUser(req), count));
}

function many(req: Request, key: string): string[] {
  const value = req.query[key];
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string' && value) return [value];
  return [];
}

function filterProducts(req: Request) {
  const query = readQuery(req);
  const category = many(req, 'category');
  const size = many(req, 'size');
  const colour = many(req, 'colour');
  const min = query.min ? Number(query.min) : 0;
  const max = query.max ? Number(query.max) : Number.POSITIVE_INFINITY;
  const q = (query.q || '').trim().toLowerCase();
  let list = products.filter((product) => {
    const price = priceOf(product);
    if (q && !`${product.name} ${product.blurb}`.toLowerCase().includes(q)) return false;
    if (category.length && !category.includes(product.category)) return false;
    if (size.length && !product.sizes.some((item) => size.includes(item))) return false;
    if (colour.length && !product.colours.some((item) => colour.includes(item))) return false;
    if (price < min || price > max) return false;
    if (query.stock === '1' && product.stock === false) return false;
    return true;
  });
  if (query.sort === 'price-asc') list = [...list].sort((a, b) => priceOf(a) - priceOf(b));
  if (query.sort === 'price-desc') list = [...list].sort((a, b) => priceOf(b) - priceOf(a));
  if (query.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
  return { list, query, selected: { category, size, colour } };
}

function wished(req: Request): string[] {
  const id = readCookie(req, 'bag');
  return id ? wishlist.get(id) ?? [] : [];
}

export function createApp() {
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    next();
  });
  app.use('/media', express.static(path.join(__dirname, '../public/media')));

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/openapi.json', (_req, res) => {
    res.json({
      openapi: '3.0.3',
      info: { title: 'Vale & Thread', version: '2.0.0' },
      paths: {
        '/api/orders': { get: { security: [{ cookie: [] }] }, post: { security: [{ cookie: [] }] } },
        '/api/orders/{id}': { get: { security: [{ cookie: [] }] } },
        '/api/account': { get: { security: [{ bearer: [] }] } },
        '/api/reports': { get: {} },
      },
    });
  });

  app.get('/', (req, res) => {
    render(res, 'Home', home(wished(req)), req);
  });

  app.get('/shop', (req, res) => {
    const { list, query, selected } = filterProducts(req);
    render(res, 'Shop', shopPage(list, query, selected, wished(req)), req);
  });

  app.get('/collections', (req, res) => {
    render(res, 'Collections', collectionsPage(), req);
  });

  app.get('/shop/:sku', (req, res) => {
    const service = serviceBySlug(req.params.sku);
    if (service) {
      res.redirect(`/salon/${service.slug}`);
      return;
    }
    const product = productBySku(req.params.sku);
    if (!product) {
      res.status(404).send(layout('Not found', messagePage('Not found', 'That piece is not in the shop.'), currentUser(req), 0));
      return;
    }
    render(res, product.name, productPage(product, wished(req).includes(product.sku)), req);
  });

  app.post('/bag', (req, res) => {
    const sku = String(req.body?.sku || '');
    const product = productBySku(sku);
    if (!product) {
      res.redirect('/shop');
      return;
    }
    const qty = Math.min(9, Math.max(1, Number(req.body?.qty) || 1));
    const size = String(req.body?.size || product.sizes[0]);
    const colour = String(req.body?.colour || product.colours[0]);
    const id = bagId(req, res);
    const cart = lines(id);
    const existing = cart.find((line) => line.sku === sku && line.size === size && line.colour === colour);
    if (existing) existing.qty = Math.min(9, existing.qty + qty);
    else cart.push({ sku, qty, size, colour });
    carts.set(id, cart);
    res.redirect(req.body?.next === 'checkout' ? '/place-order?step=contact' : '/bag');
  });

  app.post('/bag/qty', (req, res) => {
    const id = bagId(req, res);
    const sku = String(req.body?.sku || '');
    const size = String(req.body?.size || '');
    const colour = String(req.body?.colour || '');
    const qty = Math.min(9, Math.max(1, Number(req.body?.qty) || 1));
    carts.set(
      id,
      lines(id).map((line) => (line.sku === sku && line.size === size && line.colour === colour ? { ...line, qty } : line)),
    );
    res.redirect('/bag');
  });

  app.post('/bag/remove', (req, res) => {
    const id = bagId(req, res);
    const sku = String(req.body?.sku || '');
    const size = String(req.body?.size || '');
    const colour = String(req.body?.colour || '');
    carts.set(
      id,
      lines(id).filter((line) => !(line.sku === sku && line.size === size && line.colour === colour)),
    );
    res.redirect('/bag');
  });

  app.post('/wishlist', (req, res) => {
    const id = bagId(req, res);
    const sku = String(req.body?.sku || '');
    const current = wishlist.get(id) ?? [];
    wishlist.set(id, current.includes(sku) ? current.filter((item) => item !== sku) : [...current, sku]);
    res.redirect(req.get('referer') || '/shop');
  });

  app.get('/bag', (req, res) => {
    const id = readCookie(req, 'bag');
    const detailed = (id ? lines(id) : [])
      .map((line) => {
        const product = productBySku(line.sku);
        return product ? { line, product } : null;
      })
      .filter((item): item is { line: CartLine; product: NonNullable<ReturnType<typeof productBySku>> } => Boolean(item));
    render(res, 'Bag', bagPage(detailed), req);
  });

  app.get('/checkout', (_req, res) => {
    res.redirect('/place-order?step=contact');
  });

  app.get('/place-order', (req, res) => {
    const id = bagId(req, res);
    const draft = drafts.get(id) ?? emptyDraft();
    const stepName = String(req.query.step || 'delivery');
    const step = stepName === 'contact' ? 0 : stepName === 'payment' ? 2 : stepName === 'review' ? 3 : 1;
    const user = currentUser(req);
    if (user && !draft.email) {
      draft.email = user.email;
      draft.phone = user.phone;
      draft.name = user.name;
      draft.address = user.address;
    }
    render(res, 'Checkout', checkoutPage(step, draft, '', reviewSummary(id, draft)), req);
  });

  app.post('/place-order', (req, res) => {
    const id = bagId(req, res);
    const draft = { ...(drafts.get(id) ?? emptyDraft()) };
    const step = String(req.body?.step || 'delivery');
    const fail = (which: number, message: string) => {
      drafts.set(id, draft);
      render(res, 'Checkout', checkoutPage(which, draft, message, reviewSummary(id, draft)), req);
    };

    if (step === 'contact') {
      draft.email = String(req.body?.email || '');
      draft.phone = String(req.body?.phone || '');
      if (!draft.email.includes('@')) return fail(0, 'Please enter a valid email.');
      if (!draft.phone.trim()) return fail(0, 'Please enter a phone number.');
      drafts.set(id, draft);
      res.redirect('/place-order?step=delivery');
      return;
    }

    if (step === 'delivery') {
      draft.name = String(req.body?.name || '');
      draft.address = String(req.body?.address || '');
      draft.note = String(req.body?.note || '');
      if (!draft.name.trim()) return fail(1, 'Please enter your full name.');
      if (draft.address.trim().length < 5) return fail(1, 'Please enter a delivery address.');
      if (draft.address.includes('<script>') || draft.address.length > 2000) {
        throw new Error('failed to sanitise delivery address');
      }
      drafts.set(id, draft);
      res.redirect('/place-order?step=payment');
      return;
    }

    if (step === 'payment') {
      draft.card = String(req.body?.card || '');
      const digits = draft.card.replace(/\s/g, '');
      if (!/^\d{16}$/.test(digits)) return fail(2, 'Please enter a 16-digit card number.');
      drafts.set(id, draft);
      res.redirect('/place-order?step=review');
      return;
    }

    if (!draft.email.includes('@') || !draft.name.trim() || draft.address.trim().length < 5) {
      return fail(0, 'Please enter your contact and delivery details.');
    }
    if (draft.address.includes('<script>') || draft.address.length > 2000) {
      throw new Error('failed to sanitise delivery address');
    }
    const user = currentUser(req);
    const cart = lines(id);
    const subtotal = cart.reduce((sum, line) => {
      const product = productBySku(line.sku);
      return sum + (product ? priceOf(product) * line.qty : 0);
    }, 0);
    const shipping = subtotal >= 200 || subtotal === 0 ? 0 : 12;
    const item = cart.map((line) => productBySku(line.sku)?.name || line.sku).join(', ') || draft.note || 'Counter order';
    const order = {
      id: allocateOrderId(),
      owner: user?.email || draft.email || 'guest@vale.test',
      email: user?.email || draft.email || 'guest@vale.test',
      item,
      total: subtotal + shipping,
      address: draft.address,
      phone: draft.phone || user?.phone || '',
      status: 'Processing' as const,
      placedAt: new Date().toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }),
      size: cart[0]?.size,
      colour: cart[0]?.colour,
    };
    orders.push(order);
    carts.set(id, []);
    drafts.set(id, emptyDraft());
    res.redirect(`/orders/${order.id}`);
  });

  app.get('/login', (req, res) => {
    if (String(req.query.failed || '') === '1') {
      throw new Error('login form failed: captcha session missing');
    }
    render(res, 'Log in', loginPage(), req);
  });

  app.post('/login', (req, res) => {
    const email = String(req.body?.email || '');
    const password = String(req.body?.password || '');
    if (email.includes('<') || email.includes("'")) {
      throw new Error('login form failed to bind email');
    }
    const user = users.find((item) => item.email === email && item.password === password);
    if (!user) {
      res.status(401);
      render(res, 'Log in', messagePage('Log in', 'Those details were not recognised. <a href="/login">Try again</a>'), req);
      return;
    }
    const token = crypto.randomBytes(8).toString('hex');
    sessions.set(token, user.email);
    res.setHeader('Set-Cookie', `session=${token}; Path=/`);
    res.redirect('/account');
  });

  app.get('/logout', (req, res) => {
    const token = readCookie(req, 'session');
    if (token) sessions.delete(token);
    res.setHeader('Set-Cookie', 'session=; Path=/; Max-Age=0');
    res.redirect('/');
  });

  app.get('/account', (req, res) => {
    account(req, res, 'profile');
  });

  app.get('/account/:section', (req, res) => {
    account(req, res, req.params.section);
  });

  app.get('/orders', (req, res) => {
    const user = currentUser(req) || users[0];
    const mine = orders.filter((order) => order.owner === user.email);
    render(res, 'Orders', ordersPage(mine, user.name), req);
  });

  app.get('/orders/:id', (req, res) => {
    const order = orders.find((item) => item.id === Number(req.params.id));
    if (!order) {
      res.status(404);
      render(res, 'Not found', messagePage('Not found', 'No such order.'), req);
      return;
    }
    render(res, `Order ${order.id}`, orderPage(order), req);
  });

  app.get('/salon', (req, res) => {
    render(res, 'Salon', salonPage(), req);
  });

  app.get('/salon/:slug', (req, res) => {
    const service = serviceBySlug(req.params.slug);
    if (!service) {
      res.status(404);
      render(res, 'Not found', messagePage('Not found', 'That service is not on the book.'), req);
      return;
    }
    render(res, service.name, salonBookPage(service.name, service.slug, ''), req);
  });

  app.post('/salon/:slug', (req, res) => {
    const service = serviceBySlug(req.params.slug);
    if (!service) {
      res.redirect('/salon');
      return;
    }
    const guest = String(req.body?.guest || '');
    const when = String(req.body?.when || '');
    if (!guest.trim()) {
      render(res, service.name, salonBookPage(service.name, service.slug, 'Please enter your name.'), req);
      return;
    }
    if (!when) {
      render(res, service.name, salonBookPage(service.name, service.slug, 'Please enter a preferred day.'), req);
      return;
    }
    render(res, 'Booked', bookedPage(service.name, when), req);
  });

  app.get('/lookbook', (req, res) => {
    render(res, 'Lookbook', lookbookPage(), req);
  });

  app.get('/lookbook/runway', () => {
    throw new Error('lookbook runway render crashed');
  });

  app.get('/admin', (req, res) => {
    render(res, 'Staff', adminPage(users), req);
  });

  app.get('/api/orders', (req, res) => {
    const user = currentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sign in' });
      return;
    }
    res.json(orders.filter((order) => order.owner === user.email));
  });

  app.get('/api/orders/:id', (req, res) => {
    const user = currentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sign in' });
      return;
    }
    const order = orders.find((item) => item.id === Number(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.json(order);
  });

  app.post('/api/orders', (req, res) => {
    const title = String(req.body?.title || req.body?.address || '');
    if (title.includes('<script>') || title.length > 2000) {
      const error = new Error('failed to sanitise delivery address');
      res.status(500).json({ error: error.message, stack: error.stack });
      return;
    }
    res.status(201).json({ ok: true });
  });

  app.get('/api/account', (_req, res) => {
    res.json({ email: 'maya@vale.test', plan: 'atelier', apiKey: 'sk_live_demo_secret' });
  });

  app.get('/api/reports', async (_req, res) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    res.json({ ok: true, looks: 12 });
  });

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.status(404);
    render(res, 'Not found', messagePage('Not found', `Nothing is at ${esc(req.path)}.`), req);
  });

  app.use((error: Error, req: Request, res: Response, _next: NextFunction) => {
    res.status(500);
    render(res, 'Something broke', crashPage(error.stack || error.message), req);
  });

  return app;
}

function account(req: Request, res: Response, section: string) {
  const user = currentUser(req) || users[0];
  const allowed = ['profile', 'orders', 'addresses', 'payment'];
  render(res, 'Account', accountPage(user, allowed.includes(section) ? section : 'profile'), req);
}

function reviewSummary(id: string, draft: Draft): string {
  const cart = lines(id);
  const rows = cart
    .map((line) => {
      const product = productBySku(line.sku);
      if (!product) return '';
      return `<p>${esc(product.name)} · ${esc(line.colour)} · ${esc(line.size)} · ${line.qty} · ${money(priceOf(product) * line.qty)}</p>`;
    })
    .join('');
  return `<div class="muted">${rows || '<p>No items in the bag.</p>'}<p>${esc(draft.name)} · ${esc(draft.email)}</p><p>${esc(draft.address)}</p></div>`;
}
