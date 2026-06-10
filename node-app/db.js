import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dbPath = path.join(process.cwd(), 'node-app', 'data', 'rental.db');

function getDb() {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  return db;
}

export function ensureTables() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT UNIQUE,
      status TEXT,
      gross_amount INTEGER,
      payment_type TEXT,
      transaction_time TEXT,
      start_date TEXT,
      end_date TEXT,
      subtotal INTEGER,
      service_fee INTEGER,
      total INTEGER,
      customer_name TEXT,
      customer_email TEXT,
      customer_phone TEXT,
      customer_address TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT,
      name TEXT,
      qty INTEGER,
      days INTEGER,
      price_per_day INTEGER
    );
  `);
  db.close();
}

export function saveOrder(order) {
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(`INSERT OR REPLACE INTO orders (
    order_id, status, gross_amount, payment_type, transaction_time,
    start_date, end_date, subtotal, service_fee, total,
    customer_name, customer_email, customer_phone, customer_address,
    created_at, updated_at
  ) VALUES (
    @order_id, @status, @gross_amount, @payment_type, @transaction_time,
    @start_date, @end_date, @subtotal, @service_fee, @total,
    @customer_name, @customer_email, @customer_phone, @customer_address,
    COALESCE(@created_at, @now), @now
  )`);
  const params = {
    customer_name: null,
    customer_email: null,
    customer_phone: null,
    customer_address: null,
    ...order,
    now,
  };
  stmt.run(params);
  db.close();
}

export function saveItems(order_id, items) {
  const db = getDb();
  const del = db.prepare('DELETE FROM order_items WHERE order_id = ?');
  del.run(order_id);
  const ins = db.prepare('INSERT INTO order_items (order_id, name, qty, days, price_per_day) VALUES (?,?,?,?,?)');
  const tx = db.transaction((rows) => {
    for (const it of rows) ins.run(order_id, it.name, it.qty, it.days, it.price);
  });
  tx(items || []);
  db.close();
}

export function updateCustomer(order_id, customer) {
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(`UPDATE orders SET
    customer_name=@name, customer_email=@email, customer_phone=@phone, customer_address=@address,
    updated_at=@now
    WHERE order_id=@order_id`);
  stmt.run({ ...customer, order_id, now });
  db.close();
}

export function updateFinish(order_id, finish) {
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(`UPDATE orders SET
    status=@status, gross_amount=@gross_amount, payment_type=@payment_type, transaction_time=@transaction_time,
    updated_at=@now
    WHERE order_id=@order_id`);
  stmt.run({ order_id, now, ...finish });
  db.close();
}

export function findOrder(order_id) {
  const db = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(order_id);
  const items = db.prepare('SELECT name, qty, days, price_per_day as price FROM order_items WHERE order_id = ?').all(order_id);
  db.close();
  if (!order) return null;
  return { order, items };
}
