import express from 'express';
import path from 'path';
import fs from 'fs';
import bodyParser from 'body-parser';
import dotenv from 'dotenv';
import midtrans from 'midtrans-client';
import { fileURLToPath } from 'url';
import ejsMate from 'ejs-mate';
import { ensureTables, saveOrder, saveItems, updateCustomer, updateFinish, findOrder } from './db.js';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env') });

const app = express();
ensureTables();
const port = process.env.PORT || 3001;
const appDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(appDir, '..');
const publicDir = path.join(projectRoot, 'public');
const fotoDir = path.join(publicDir, 'Foto alat');
const brandDir = path.join(publicDir, 'Foto brand');
const bgDir = path.join(publicDir, 'Foto background');

app.engine('ejs', ejsMate);
app.set('view engine', 'ejs');
app.set('views', path.join(appDir, 'views'));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(publicDir));

// asset manifest from Vite
let assets = { css: null, js: null };
try {
  const manifestPath = path.join(publicDir, 'build', 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  const jsEntry = manifest['resources/js/app.js'] || manifest['resources/js/app.ts'] || null;
  const cssEntry = manifest['resources/css/app.css'] || null;
  if (jsEntry) assets.js = '/build/' + jsEntry.file;
  if (cssEntry) assets.css = '/build/' + cssEntry.file;
  else if (jsEntry && Array.isArray(jsEntry.css) && jsEntry.css.length) assets.css = '/build/' + jsEntry.css[0];
} catch {}

const formatIDR = (num) => new Intl.NumberFormat('id-ID').format(Number(num || 0));
const inclusiveDays = (start, end) => {
  try {
    const sd = new Date(start);
    const ed = new Date(end);
    const diff = Math.floor((ed - sd) / (1000 * 60 * 60 * 24)) + 1;
    return Math.max(1, diff);
  } catch { return 1; }
};

// home
app.get('/', (req, res) => {
  let brands = [];
  try {
    const files = fs.readdirSync(brandDir);
    for (const f of files) {
      const filePath = path.join(brandDir, f);
      if (!fs.statSync(filePath).isFile()) continue;
      const nameOnly = f.replace(/\.[^.]+$/, '');
      const name = nameOnly.replace(/[\_\-]/g, ' ').replace(/\b\w/g, c=>c.toUpperCase());
      brands.push({ image: '/Foto brand/' + f, name });
    }
  } catch {}
  const prefOrder = ['arei','consina','deuter','eiger','osprey'];
  brands.sort((a,b)=>{
    const ai = prefOrder.indexOf(String(a.name||'').toLowerCase());
    const bi = prefOrder.indexOf(String(b.name||'').toLowerCase());
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    return String(a.name||'').localeCompare(String(b.name||''));
  });
  let bgHero = null;
  try {
    const bgs = fs.readdirSync(bgDir).filter(f=>fs.statSync(path.join(bgDir,f)).isFile());
    if (bgs.length) bgHero = '/Foto background/' + bgs[0];
  } catch {}

  const weeklyItems = [];
  try {
    const files = fs.readdirSync(fotoDir);
    for (const f of files) {
      const filePath = path.join(fotoDir, f);
      if (!fs.statSync(filePath).isFile()) continue;
      const m = /^([a-zA-Z]+)/.exec(f);
      if (!m) continue;
      const slug = (()=>{
        const raw = m[1].toLowerCase();
        let key = raw.replace(/\s+/g, '-');
        if ([ 'carrie', 'carri', 'carier' ].includes(key)) key = 'carrier';
        return key;
      })();
      const nameOnly = f.replace(/\.[^.]+$/, '');
      const parts = nameOnly.split(/[_\-\s]+/);
      parts.shift();
      const brand = parts[0] ? (parts[0][0].toUpperCase()+parts[0].slice(1)) : null;
      let price = null;
      if (parts[1]) {
        const p = parts[1].replace(/[^\d]/g, '');
        if (p) price = parseInt(p, 10);
      }
      if (price == null) price = fallbackPrices[slug] || 50000;
      weeklyItems.push({ image: '/Foto alat/' + f, name: brand || nameOnly.replace(/[\_\-]/g,' '), price });
      if (weeklyItems.length >= 8) break;
    }
  } catch {}

  const counts = {};
  try {
    const files = fs.readdirSync(fotoDir);
    for (const f of files) {
      const filePath = path.join(fotoDir, f);
      if (!fs.statSync(filePath).isFile()) continue;
      const m = /^([a-zA-Z]+)/.exec(f);
      if (!m) continue;
      const raw = m[1].toLowerCase();
      let key = raw.replace(/\s+/g, '-');
      if ([ 'carrie', 'carri', 'carier' ].includes(key)) key = 'carrier';
      counts[key] = (counts[key] || 0) + 1;
    }
  } catch {}
  const popularCategories = Object.keys(counts)
    .map(slug => ({ slug, name: slug.replace('-', ' ').replace(/\b\w/g, c=>c.toUpperCase()), count: counts[slug] }))
    .sort((a,b)=>b.count - a.count)
    .slice(0, 6);

  // build categories for home search/filter
  const meta = {
    carrier: { name: 'Carrier', desc: 'Tas gunung kuat dan nyaman.' },
    flysheet: { name: 'Flysheet', desc: 'Pelindung tambahan untuk tenda.' },
    hammock: { name: 'Hammock', desc: 'Hammock santai untuk beristirahat.' },
    headlamp: { name: 'Headlamp', desc: 'Lampu kepala untuk malam hari.' },
    jaket: { name: 'Jaket', desc: 'Pelindung tubuh saat dingin dan angin.' },
    jas: { name: 'Jas Hujan', desc: 'Pelindung dari hujan.' },
    lampu: { name: 'Lampu', desc: 'Pencahayaan area camping.' },
    matras: { name: 'Matras', desc: 'Alas tidur nyaman saat berkemah.' },
    sarung: { name: 'Sarung', desc: 'Pelengkap kenyamanan perjalanan.' },
    sepatu: { name: 'Sepatu', desc: 'Sepatu hiking dengan grip kuat.' },
    sleeping: { name: 'Sleeping Bag', desc: 'Kantong tidur hangat dan nyaman.' },
    tenda: { name: 'Tenda', desc: 'Pilihan tenda 2–6 orang.' },
    trekking: { name: 'Trekking Pole', desc: 'Tongkat bantu saat mendaki.' },
    gas: { name: 'Gas', desc: 'Bahan bakar untuk memasak.' },
    nesting: { name: 'Nesting', desc: 'Peralatan masak portable.' },
  };
  try {
    const files = fs.readdirSync(fotoDir);
    for (const f of files) {
      const filePath = path.join(fotoDir, f);
      if (!fs.statSync(filePath).isFile()) continue;
      const m = /^([a-zA-Z]+)/.exec(f);
      if (!m) continue;
      const raw = m[1].toLowerCase();
      let key = raw.replace(/\s+/g, '-');
      if ([ 'carrie', 'carri', 'carier' ].includes(key)) key = 'carrier';
      counts[key] = (counts[key] || 0) + 1;
      if (!meta[key]) meta[key] = { name: key.replace('-', ' ').replace(/\b\w/g, c=>c.toUpperCase()), desc: 'Peralatan untuk kategori ini.' };
    }
  } catch {}
  const categories = Object.keys(meta).map(slug => ({ slug, name: meta[slug].name, desc: meta[slug].desc, description: meta[slug].desc, count: counts[slug] || 0 }));
  categories.sort((a,b)=>a.name.localeCompare(b.name));

  res.render('home', { assets, brands, bgHero, weeklyItems, popularCategories, categories, formatIDR });
});

// categories index (static)
app.get('/categories', (req, res) => {
  const meta = {
    carrier: { name: 'Carrier', desc: 'Tas gunung kuat dan nyaman.' },
    flysheet: { name: 'Flysheet', desc: 'Pelindung tambahan untuk tenda.' },
    hammock: { name: 'Hammock', desc: 'Hammock santai untuk beristirahat.' },
    headlamp: { name: 'Headlamp', desc: 'Lampu kepala untuk malam hari.' },
    jaket: { name: 'Jaket', desc: 'Pelindung tubuh saat dingin dan angin.' },
    jas: { name: 'Jas Hujan', desc: 'Pelindung dari hujan.' },
    lampu: { name: 'Lampu', desc: 'Pencahayaan area camping.' },
    matras: { name: 'Matras', desc: 'Alas tidur nyaman saat berkemah.' },
    sarung: { name: 'Sarung', desc: 'Pelengkap kenyamanan perjalanan.' },
    sepatu: { name: 'Sepatu', desc: 'Sepatu hiking dengan grip kuat.' },
    sleeping: { name: 'Sleeping Bag', desc: 'Kantong tidur hangat dan nyaman.' },
    tenda: { name: 'Tenda', desc: 'Pilihan tenda 2–6 orang.' },
    trekking: { name: 'Trekking Pole', desc: 'Tongkat bantu saat mendaki.' },
    gas: { name: 'Gas', desc: 'Bahan bakar untuk memasak.' },
    nesting: { name: 'Nesting', desc: 'Peralatan masak portable.' },
  };
  const counts = {};
  try {
    const files = fs.readdirSync(fotoDir);
    for (const f of files) {
      const filePath = path.join(fotoDir, f);
      if (!fs.statSync(filePath).isFile()) continue;
      const m = /^([a-zA-Z]+)/.exec(f);
      if (!m) continue;
      const raw = m[1].toLowerCase();
      let key = raw.replace(/\s+/g, '-');
      if ([ 'carrie', 'carri', 'carier' ].includes(key)) key = 'carrier';
      counts[key] = (counts[key] || 0) + 1;
      if (!meta[key]) meta[key] = { name: key.replace('-', ' ').replace(/\b\w/g, c=>c.toUpperCase()), desc: 'Peralatan untuk kategori ini.' };
    }
  } catch {}
  const categories = Object.keys(meta).map(slug => ({ slug, name: meta[slug].name, desc: meta[slug].desc, count: counts[slug] || 0 }));
  categories.sort((a,b)=>a.name.localeCompare(b.name));
  res.render('categories', { assets, categories });
});

// shared fallback prices per category
const fallbackPrices = {
  tenda: 80000,
  carrier: 50000,
  sepatu: 60000,
  sleeping: 40000,
  kompor: 30000,
};

// category listing from public/Foto alat
app.get('/category/:slug', (req, res) => {
  const slug = req.params.slug;
  const items = [];
  try {
    const files = fs.readdirSync(fotoDir);
    for (const f of files) {
      const filePath = path.join(fotoDir, f);
      if (!fs.statSync(filePath).isFile()) continue;
      const m = /^([a-zA-Z]+)/.exec(f);
      if (!m) continue;
      const raw = m[1].toLowerCase();
      let key = raw.replace(/\s+/g, '-');
      if ([ 'carrie', 'carri', 'carier' ].includes(key)) key = 'carrier';
      if (key !== slug) continue;
      const nameOnly = f.replace(/\.[^.]+$/, '');
      const parts = nameOnly.split(/[_\-\s]+/);
      parts.shift();
      const brand = parts[0] ? (parts[0][0].toUpperCase()+parts[0].slice(1)) : null;
      let price = null;
      if (parts[1]) {
        const p = parts[1].replace(/[^\d]/g, '');
        if (p) price = parseInt(p, 10);
      }
      if (price == null) price = fallbackPrices[slug] || 50000;
      items.push({
        image: '/Foto alat/' + f,
        filename: nameOnly,
        brand,
        price,
      });
    }
  } catch {}

  const nameMap = {
    carrier: 'Carrier & Tas',
    tenda: 'Tenda',
    sepatu: 'Sepatu',
    sleeping: 'Sleeping Bag',
    kompor: 'Kompor',
  };
  const categoryName = nameMap[slug] || slug.replace('-', ' ').replace(/\b\w/g, c=>c.toUpperCase());
  res.render('category', { assets, items, categoryName, slug, formatIDR });
});

// cart page
app.get('/cart', (req, res) => {
  res.render('cart', { assets, formatIDR });
});

// checkout (GET/POST) expects cart_payload JSON
app.all('/checkout', async (req, res) => {
  const payloadJson = (req.method === 'POST') ? (req.body.cart_payload || '') : (req.query.cart_payload || '');
  let cart = [];
  if (payloadJson) {
    try {
      const decoded = JSON.parse(payloadJson);
      if (Array.isArray(decoded)) {
        cart = decoded.map(item => ({
          id: item.id || null,
          name: item.name || 'Item',
          price: Number(item.price || 0),
          qty: Number(item.qty || 1),
          days: Number(item.days || 1),
          start_date: item.start_date || null,
          end_date: item.end_date || null,
          image: item.image || null,
        }));
      }
    } catch {}
  }
  if (!cart.length) return res.redirect('/cart');
  const msPerDay = 1000 * 60 * 60 * 24;
  const validDates = cart.every(it => {
    const s = it.start_date; const e = it.end_date;
    if (!s || !e) return false;
    const sd = new Date(s); const ed = new Date(e);
    const diff = Math.floor((ed - sd) / msPerDay);
    return diff >= 1;
  });
  if (!validDates) return res.redirect('/cart');

  let subtotal = 0;
  const itemDetails = [];
  cart.forEach(it => {
    const days = Math.max(1, it.days || 1);
    subtotal += it.price * it.qty * days;
    itemDetails.push({
      id: String(it.id || 'ITEM'),
      price: it.price,
      quantity: it.qty * days,
      name: it.name,
    });
  });
  const serviceFee = 5000;
  if (serviceFee > 0) {
    itemDetails.push({ id: 'SERVICE_FEE', price: serviceFee, quantity: 1, name: 'Biaya Layanan' });
  }
  const total = subtotal + serviceFee;

  const isProduction = ['true','1','yes'].includes(String(process.env.MIDTRANS_IS_PRODUCTION || '').toLowerCase());
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
  const clientKey = (process.env.MIDTRANS_CLIENT_KEY || '').trim();
  const orderId = 'ORDER-' + Date.now();

  const params = {
    transaction_details: { order_id: orderId, gross_amount: total },
    item_details: itemDetails,
    customer_details: { first_name: 'Customer', email: 'customer@example.com' },
  };

  let snapToken = null;
  try {
    const snap = new midtrans.Snap({ isProduction, serverKey });
    snapToken = await snap.createTransactionToken(params);
  } catch (e) {
    console.error('Midtrans error:', e.message);
  }

  // persist order in SQLite
  saveOrder({
    order_id: orderId,
    status: 'pending',
    gross_amount: total,
    payment_type: null,
    transaction_time: null,
    start_date: cart[0]?.start_date || null,
    end_date: cart[0]?.end_date || null,
    subtotal,
    service_fee: serviceFee,
    total,
    created_at: new Date().toISOString(),
    customer_name: null,
    customer_email: null,
    customer_phone: null,
    customer_address: null,
  });
  saveItems(orderId, cart);

  res.render('checkout', { assets, cart, subtotal, serviceFee, total, snapToken, clientKey, orderId, formatIDR });
});

// save meta customer
app.post('/checkout/meta', (req, res) => {
  const { order_id, name, email, phone, address } = req.body || {};
  if (!order_id) return res.status(422).json({ message: 'order_id required' });
  updateCustomer(order_id, { name, email, phone, address });
  res.json({ message: 'OK' });
});

// finish page
app.get('/checkout/finish', (req, res) => {
  let data = {};
  try { data = JSON.parse(req.query.result_data || '{}'); } catch {}
  const orderId = data.order_id || null;
  if (orderId) {
    updateFinish(orderId, {
      status: data.transaction_status || null,
      gross_amount: Number(data.gross_amount || 0),
      payment_type: data.payment_type || null,
      transaction_time: data.transaction_time || null,
    });
  }
  const found = orderId ? findOrder(orderId) : null;
  res.render('order_invoice', { assets, order: data, meta: found ? { ...found.order, items: found.items } : null, formatIDR });
});

// history
app.get('/history', async (req, res) => {
  const q = String(req.query.q || '').trim();
  let meta = null;
  let midtransStatus = null;
  if (q) {
    const found = findOrder(q);
    if (found) meta = { ...found.order, items: found.items };
    if (!meta) {
      try {
        const isProduction = ['true','1','yes'].includes(String(process.env.MIDTRANS_IS_PRODUCTION || '').toLowerCase());
        const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
        const transaction = new midtrans.Transaction({ isProduction, serverKey });
        midtransStatus = await transaction.status(q);
      } catch {}
    }
  }
  res.render('history', { assets, q, meta, midtrans: midtransStatus, formatIDR });
});

function startServer(p, attempts = 3) {
  try {
    const server = app.listen(p, () => {
      console.log(`Node app running at http://localhost:${p}`);
    });
    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE' && attempts > 0) {
        const np = p + 1;
        console.warn(`Port ${p} in use, trying ${np}`);
        startServer(np, attempts - 1);
      } else {
        throw err;
      }
    });
  } catch (e) {
    console.error(e);
  }
}

startServer(Number(port));
