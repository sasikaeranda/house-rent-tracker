require('dotenv').config();
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

let dbDriver = 'sqlite'; // 'postgres' or 'sqlite'
let pgPool = null;
let sqliteDb = null;

// Determine database driver based on DATABASE_URL environment variable
const databaseUrl = process.env.DATABASE_URL;

if (databaseUrl) {
  dbDriver = 'postgres';
  const { Pool } = require('pg');
  
  // Render PostgreSQL requires ssl: { rejectUnauthorized: false } for SSL connections
  const isProduction = process.env.NODE_ENV === 'production' || databaseUrl.includes('render.com') || databaseUrl.includes('neon.tech') || databaseUrl.includes('supabase');
  
  pgPool = new Pool({
    connectionString: databaseUrl,
    ssl: isProduction ? { rejectUnauthorized: false } : false
  });

  console.log('🐘 Database Driver: PostgreSQL (Connected via DATABASE_URL)');
} else {
  dbDriver = 'sqlite';
  const { DatabaseSync } = require('node:sqlite');
  
  const dataDir = path.join(__dirname, 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const dbPath = path.join(dataDir, 'rent_tracker.sqlite');
  sqliteDb = new DatabaseSync(dbPath);

  try {
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
  } catch (err) {
    console.warn('Pragma setup warning:', err.message);
  }

  console.log('📁 Database Driver: SQLite (Local File: data/rent_tracker.sqlite)');
}

// Convert SQLite '?' placeholders to PostgreSQL '$1', '$2', ... syntax
function preparePgQuery(sql, params = []) {
  let paramIndex = 1;
  const pgSql = sql.replace(/\?/g, () => `$${paramIndex++}`);
  return { pgSql, params };
}

// Database Unified Query Execution Helper
async function query(sql, params = []) {
  if (dbDriver === 'postgres') {
    const { pgSql, params: pgParams } = preparePgQuery(sql, params);
    const res = await pgPool.query(pgSql, pgParams);
    return res.rows;
  } else {
    // SQLite synchronous execution wrapped in promise
    const stmt = sqliteDb.prepare(sql);
    if (sql.trim().toUpperCase().startsWith('SELECT')) {
      return stmt.all(...params);
    } else {
      const res = stmt.run(...params);
      return res;
    }
  }
}

async function queryOne(sql, params = []) {
  if (dbDriver === 'postgres') {
    const { pgSql, params: pgParams } = preparePgQuery(sql, params);
    const res = await pgPool.query(pgSql, pgParams);
    return res.rows[0] || null;
  } else {
    const stmt = sqliteDb.prepare(sql);
    return stmt.get(...params) || null;
  }
}

async function execute(sql, params = []) {
  if (dbDriver === 'postgres') {
    const { pgSql, params: pgParams } = preparePgQuery(sql, params);
    const res = await pgPool.query(pgSql, pgParams);
    return {
      changes: res.rowCount,
      lastInsertRowid: res.rows[0] ? res.rows[0].id : null
    };
  } else {
    const stmt = sqliteDb.prepare(sql);
    const res = stmt.run(...params);
    return res;
  }
}

// Initialize tables automatically
async function initDb() {
  try {
    if (dbDriver === 'postgres') {
      // 1. Create Users Table (PostgreSQL)
      await pgPool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          username VARCHAR(255) UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          role VARCHAR(50) DEFAULT 'admin',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // 2. Create Tenants Table (PostgreSQL)
      await pgPool.query(`
        CREATE TABLE IF NOT EXISTS tenants (
          id SERIAL PRIMARY KEY,
          person_name VARCHAR(255) NOT NULL,
          division VARCHAR(255) NOT NULL,
          current_address TEXT NOT NULL,
          installment_started_date VARCHAR(50) NOT NULL,
          installments_paid INT NOT NULL DEFAULT 0,
          rent_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
          notes TEXT DEFAULT '',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);
    } else {
      // 1. Create Users Table (SQLite)
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT DEFAULT 'admin',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // 2. Create Tenants Table (SQLite)
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS tenants (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          person_name TEXT NOT NULL,
          division TEXT NOT NULL,
          current_address TEXT NOT NULL,
          installment_started_date TEXT NOT NULL,
          installments_paid INTEGER NOT NULL DEFAULT 0,
          rent_amount REAL NOT NULL DEFAULT 0,
          notes TEXT DEFAULT '',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `);
    }

    // Seed default admin user if not existing
    const userRow = await queryOne('SELECT COUNT(*) as count FROM users');
    const userCount = parseInt(userRow ? userRow.count : 0, 10);
    
    if (userCount === 0) {
      const defaultPassword = 'admin123';
      const salt = bcrypt.genSaltSync(10);
      const hash = bcrypt.hashSync(defaultPassword, salt);
      
      await execute('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)', ['admin', hash, 'admin']);
      console.log('✅ Initialized default admin user (Username: admin, Password: admin123)');
    }

    // Seed sample tenants if database is fresh
    const tenantRow = await queryOne('SELECT COUNT(*) as count FROM tenants');
    const tenantCount = parseInt(tenantRow ? tenantRow.count : 0, 10);

    if (tenantCount === 0) {
      const sampleData = [
        ['Anura Jayasinghe', 'Colombo', 'No. 45/2, Galle Road, Dehiwala', '2024-01-15', 8, 25000, 'Regular payer'],
        ['Kamal Perera', 'Gampaha', '12/A, Kandy Road, Yakkala', '2024-03-01', 6, 20000, 'Prefers online transfer'],
        ['Sunil Fernando', 'Kalutara', 'No. 88, Main Street, Panadura', '2024-02-10', 7, 22500, 'Contract renewed in Jan'],
        ['Nimali Silva', 'Kandy', '154, Peradeniya Road, Kandy', '2024-04-01', 5, 30000, 'Two-story residential'],
        ['Priyantha Wickramasinghe', 'Galle', '77/1, Matara Road, Unawatuna', '2024-05-15', 3, 18000, 'First installment cash paid']
      ];

      for (const item of sampleData) {
        await execute(`
          INSERT INTO tenants (person_name, division, current_address, installment_started_date, installments_paid, rent_amount, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `, item);
      }
      console.log('✅ Seeded 5 initial sample tenant records');
    }
  } catch (err) {
    console.error('❌ Database Initialization Error:', err.message);
  }
}

// Database helper functions (Async for dual SQLite & PostgreSQL compatibility)
const dbHelpers = {
  getUserByUsername: async (username) => {
    return await queryOne('SELECT * FROM users WHERE username = ?', [username]);
  },

  getUserById: async (id) => {
    return await queryOne('SELECT id, username, role, created_at FROM users WHERE id = ?', [id]);
  },

  updateUserPassword: async (id, newPasswordHash) => {
    return await execute('UPDATE users SET password_hash = ? WHERE id = ?', [newPasswordHash, id]);
  },

  getAllTenants: async (searchQuery = '') => {
    if (searchQuery) {
      const q = `%${searchQuery}%`;
      return await query(`
        SELECT * FROM tenants 
        WHERE person_name LIKE ? OR division LIKE ? OR current_address LIKE ?
        ORDER BY updated_at DESC
      `, [q, q, q]);
    } else {
      return await query('SELECT * FROM tenants ORDER BY updated_at DESC');
    }
  },

  getTenantById: async (id) => {
    return await queryOne('SELECT * FROM tenants WHERE id = ?', [id]);
  },

  addTenant: async (tenantData) => {
    const { person_name, division, current_address, installment_started_date, installments_paid, rent_amount, notes } = tenantData;
    
    if (dbDriver === 'postgres') {
      const res = await pgPool.query(`
        INSERT INTO tenants (person_name, division, current_address, installment_started_date, installments_paid, rent_amount, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id
      `, [
        person_name,
        division,
        current_address,
        installment_started_date,
        parseInt(installments_paid, 10) || 0,
        parseFloat(rent_amount) || 0,
        notes || ''
      ]);
      return res.rows[0].id;
    } else {
      const res = await execute(`
        INSERT INTO tenants (person_name, division, current_address, installment_started_date, installments_paid, rent_amount, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `, [
        person_name,
        division,
        current_address,
        installment_started_date,
        parseInt(installments_paid, 10) || 0,
        parseFloat(rent_amount) || 0,
        notes || ''
      ]);
      return res.lastInsertRowid;
    }
  },

  updateTenant: async (id, tenantData) => {
    const { person_name, division, current_address, installment_started_date, installments_paid, rent_amount, notes } = tenantData;
    return await execute(`
      UPDATE tenants
      SET person_name = ?,
          division = ?,
          current_address = ?,
          installment_started_date = ?,
          installments_paid = ?,
          rent_amount = ?,
          notes = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      person_name,
      division,
      current_address,
      installment_started_date,
      parseInt(installments_paid, 10) || 0,
      parseFloat(rent_amount) || 0,
      notes || '',
      id
    ]);
  },

  updateInstallmentsPaid: async (id, delta) => {
    if (dbDriver === 'postgres') {
      return await execute(`
        UPDATE tenants
        SET installments_paid = GREATEST(0, installments_paid + ?),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [delta, id]);
    } else {
      return await execute(`
        UPDATE tenants
        SET installments_paid = MAX(0, installments_paid + ?),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [delta, id]);
    }
  },

  deleteTenant: async (id) => {
    return await execute('DELETE FROM tenants WHERE id = ?', [id]);
  },

  getStats: async () => {
    const totalTenantsRow = await queryOne('SELECT COUNT(*) as count FROM tenants');
    const instRow = await queryOne('SELECT SUM(installments_paid) as total_installments, SUM(installments_paid * rent_amount) as total_revenue FROM tenants');
    const divisionsRow = await queryOne('SELECT COUNT(DISTINCT division) as count FROM tenants');

    return {
      totalTenants: parseInt(totalTenantsRow ? totalTenantsRow.count : 0, 10),
      totalInstallments: parseInt(instRow ? instRow.total_installments : 0, 10) || 0,
      totalRevenue: parseFloat(instRow ? instRow.total_revenue : 0) || 0,
      totalDivisions: parseInt(divisionsRow ? divisionsRow.count : 0, 10)
    };
  }
};

// Initialize DB on startup
initDb();

module.exports = dbHelpers;
