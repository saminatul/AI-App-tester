export interface User {
  email: string;
  password: string;
  name: string;
  phone: string;
  address: string;
}

export interface Product {
  sku: string;
  name: string;
  price: number;
  salePrice?: number;
  category: 'Dresses' | 'Tops' | 'Accessories' | 'New Arrivals';
  rating: number;
  blurb: string;
  description: string;
  materials: string;
  colours: string[];
  sizes: string[];
  image: string;
  broken?: boolean;
  stock?: boolean;
}

export interface Order {
  id: number;
  owner: string;
  email: string;
  item: string;
  total: number;
  address: string;
  phone: string;
  status: 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled';
  placedAt: string;
  size?: string;
  colour?: string;
}

export interface CartLine {
  sku: string;
  qty: number;
  size: string;
  colour: string;
}

export interface Draft {
  email: string;
  phone: string;
  name: string;
  address: string;
  note: string;
  card: string;
}

export const users: User[] = [
  {
    email: 'maya@vale.test',
    password: 'password123',
    name: 'Maya Vale',
    phone: '021 555 0142',
    address: '14 Mercer Lane, Auckland',
  },
  {
    email: 'leo@vale.test',
    password: 'password123',
    name: 'Leo Hart',
    phone: '021 555 0190',
    address: '8 Hobson Street, Auckland',
  },
];

export const products: Product[] = [
  {
    sku: 'ivory-slip',
    name: 'Ivory slip dress',
    price: 280,
    salePrice: 240,
    category: 'Dresses',
    rating: 4.8,
    blurb: 'A clean slip with a narrow strap and a fluid hem.',
    description: 'Cut on the bias in a matte satin. It sits close through the body and falls straight.',
    materials: '92% viscose, 8% elastane. Dry clean.',
    colours: ['Ivory', 'Black'],
    sizes: ['XS', 'S', 'M', 'L'],
    image: '/media/ivory-slip.jpg',
  },
  {
    sku: 'silk-column',
    name: 'Silk column dress',
    price: 420,
    category: 'Dresses',
    rating: 4.6,
    blurb: 'Bias-cut silk for evening. Hem finishes above the ankle.',
    description: 'A narrow column with a soft drape. The studio photo for this style is missing.',
    materials: '100% silk. Dry clean.',
    colours: ['Black', 'Sand'],
    sizes: ['XS', 'S', 'M', 'L'],
    image: '/media/silk-column.jpg',
    broken: true,
    stock: false,
  },
  {
    sku: 'black-top',
    name: 'Cream knit poncho',
    price: 128,
    category: 'Tops',
    rating: 4.5,
    blurb: 'An open knit with a fringe hem.',
    description: 'Lightweight cotton knit. It sits over the shoulders and finishes at the hip.',
    materials: '100% cotton. Gentle wash.',
    colours: ['Ivory', 'Sand'],
    sizes: ['XS', 'S', 'M', 'L'],
    image: '/media/black-top.jpg',
  },
  {
    sku: 'linen-robe',
    name: 'Embroidered white shirt',
    price: 180,
    category: 'Tops',
    rating: 4.7,
    blurb: 'A short-sleeve shirt with floral embroidery.',
    description: 'Washed cotton, tied or worn loose. The embroidery is stitched, not printed.',
    materials: '100% cotton. Machine wash cold.',
    colours: ['Ivory', 'Sand'],
    sizes: ['S', 'M', 'L'],
    image: '/media/linen-robe.jpg',
  },
  {
    sku: 'pearl-drop',
    name: 'Blue drop earrings',
    price: 95,
    category: 'Accessories',
    rating: 4.9,
    blurb: 'A glass drop set in a crystal frame.',
    description: 'Statement drops for evening. Light enough for a long dinner.',
    materials: 'Glass, crystal, metal.',
    colours: ['Blue'],
    sizes: ['One size'],
    image: '/media/pearl-drop.jpg',
  },
  {
    sku: 'wool-coat',
    name: 'Camel wrap coat',
    price: 540,
    salePrice: 460,
    category: 'New Arrivals',
    rating: 4.4,
    blurb: 'A belted coat with a wide collar.',
    description: 'New this week. Wool felt, belted, with a clean lapel.',
    materials: '80% wool, 20% polyamide. Dry clean.',
    colours: ['Sand'],
    sizes: ['XS', 'S', 'M', 'L'],
    image: '/media/wool-coat.jpg',
  },
];

export const services = [
  { slug: 'haircut', name: 'Haircut', minutes: 45, price: 65, image: '/media/haircut.jpg', blurb: 'A precise cut with a consult before the scissors.' },
  { slug: 'colour', name: 'Colour', minutes: 90, price: 140, image: '/media/salon.jpg', blurb: 'Single process or a gloss. A patch test is part of the booking.' },
  { slug: 'styling', name: 'Styling', minutes: 40, price: 55, image: '/media/look-2.jpg', blurb: 'Blow-dry and finish for an event or a sitting.' },
  { slug: 'cut-colour', name: 'Cut and colour', minutes: 120, price: 160, image: '/media/look-1.jpg', blurb: 'The full appointment. Cut, colour, and a simple style.' },
];

export const orders: Order[] = [
  {
    id: 1042,
    owner: 'maya@vale.test',
    email: 'maya@vale.test',
    item: 'Silk column dress',
    total: 420,
    address: '14 Mercer Lane, Auckland',
    phone: '021 555 0142',
    status: 'Delivered',
    placedAt: '12 Sep 2026',
    size: 'S',
    colour: 'Black',
  },
  {
    id: 1048,
    owner: 'leo@vale.test',
    email: 'leo@vale.test',
    item: 'Blue drop earrings',
    total: 95,
    address: '8 Hobson Street, Auckland',
    phone: '021 555 0190',
    status: 'Shipped',
    placedAt: '28 Sep 2026',
    size: 'One size',
    colour: 'Gold',
  },
];

export const sessions = new Map<string, string>();
export const carts = new Map<string, CartLine[]>();
export const drafts = new Map<string, Draft>();
export const wishlist = new Map<string, string[]>();
let nextOrderId = 1100;

export function money(amount: number): string {
  return `$${amount}`;
}

export function productBySku(sku: string): Product | undefined {
  return products.find((item) => item.sku === sku);
}

export function serviceBySlug(slug: string) {
  return services.find((item) => item.slug === slug);
}

export function emptyDraft(): Draft {
  return { email: '', phone: '', name: '', address: '', note: '', card: '' };
}

export function priceOf(product: Product): number {
  return product.salePrice ?? product.price;
}

export function allocateOrderId(): number {
  nextOrderId += 1;
  return nextOrderId;
}
