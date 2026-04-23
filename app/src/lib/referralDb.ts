import Database from 'better-sqlite3';
import path from 'path';

const DB_PATH = path.join(process.cwd(), 'referrals.db');

let _db: Database.Database | null = null;

function getDb(): Database.Database {
  if (!_db) {
    _db = new Database(DB_PATH);
    _db.pragma('journal_mode = WAL');
    _db.exec(`
      CREATE TABLE IF NOT EXISTS referrals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ref_code TEXT NOT NULL,
        visitor_id TEXT NOT NULL UNIQUE,
        wallet_address TEXT,
        trades_count INTEGER NOT NULL DEFAULT 0,
        first_visit TEXT NOT NULL DEFAULT (datetime('now')),
        wallet_connected_at TEXT,
        last_trade_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_referrals_ref_code ON referrals(ref_code);
      CREATE INDEX IF NOT EXISTS idx_referrals_wallet ON referrals(wallet_address);

      CREATE TABLE IF NOT EXISTS ref_codes (
        code TEXT PRIMARY KEY,
        label TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    // Seed initial KOL codes
    const insert = _db.prepare(
      'INSERT OR IGNORE INTO ref_codes (code, label) VALUES (?, ?)'
    );
    insert.run('harish', 'Harish');
    insert.run('shak', 'Shak');
    insert.run('fratelli', 'Fratelli');
  }
  return _db;
}

export function recordVisit(refCode: string, visitorId: string) {
  const db = getDb();
  // Only record if the ref_code is valid
  const validCode = db
    .prepare('SELECT code FROM ref_codes WHERE code = ?')
    .get(refCode) as { code: string } | undefined;
  if (!validCode) return false;

  db.prepare(
    `INSERT OR IGNORE INTO referrals (ref_code, visitor_id) VALUES (?, ?)`
  ).run(refCode, visitorId);
  return true;
}

export function linkWallet(visitorId: string, walletAddress: string) {
  const db = getDb();
  db.prepare(
    `UPDATE referrals SET wallet_address = ?, wallet_connected_at = datetime('now')
     WHERE visitor_id = ? AND wallet_address IS NULL`
  ).run(walletAddress, visitorId);
}

export function recordTrade(walletAddress: string) {
  const db = getDb();
  db.prepare(
    `UPDATE referrals SET trades_count = trades_count + 1, last_trade_at = datetime('now')
     WHERE wallet_address = ?`
  ).run(walletAddress);
}

export interface RefStats {
  ref_code: string;
  total_visitors: number;
  wallet_connections: number;
  total_trades: number;
  latest_visit: string | null;
}

export function refCodeExists(code: string): boolean {
  const db = getDb();
  const row = db.prepare('SELECT code FROM ref_codes WHERE code = ?').get(code);
  return !!row;
}

export function createRefCode(code: string, label?: string): { code: string; label: string | null; created_at: string } {
  const db = getDb();
  db.prepare('INSERT INTO ref_codes (code, label) VALUES (?, ?)').run(code, label ?? null);
  return db.prepare('SELECT code, label, created_at FROM ref_codes WHERE code = ?').get(code) as { code: string; label: string | null; created_at: string };
}

export function getRefCodeStats(code: string): { visitors: number; wallets: number; trades: number } {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      COUNT(*) as visitors,
      COUNT(wallet_address) as wallets,
      COALESCE(SUM(trades_count), 0) as trades
    FROM referrals
    WHERE ref_code = ?
  `).get(code) as { visitors: number; wallets: number; trades: number } | undefined;
  return row ?? { visitors: 0, wallets: 0, trades: 0 };
}

export function deleteRefCode(code: string): void {
  const db = getDb();
  db.prepare('DELETE FROM referrals WHERE ref_code = ?').run(code);
  db.prepare('DELETE FROM ref_codes WHERE code = ?').run(code);
}

export function getAllRefCodes(): { code: string; created_at: string }[] {
  const db = getDb();
  return db.prepare('SELECT code, created_at FROM ref_codes ORDER BY created_at DESC').all() as { code: string; created_at: string }[];
}

export function getAdminStats(startDate?: string, endDate?: string): RefStats[] {
  const db = getDb();
  let query = `
    SELECT
      r.ref_code,
      COUNT(*) as total_visitors,
      COUNT(r.wallet_address) as wallet_connections,
      COALESCE(SUM(r.trades_count), 0) as total_trades,
      MAX(r.first_visit) as latest_visit
    FROM referrals r
  `;
  const params: string[] = [];
  const conditions: string[] = [];

  if (startDate) {
    conditions.push('r.first_visit >= ?');
    params.push(startDate);
  }
  if (endDate) {
    conditions.push('r.first_visit <= ?');
    params.push(endDate + 'T23:59:59');
  }

  if (conditions.length) {
    query += ' WHERE ' + conditions.join(' AND ');
  }

  query += ' GROUP BY r.ref_code ORDER BY total_visitors DESC';

  return db.prepare(query).all(...params) as RefStats[];
}
