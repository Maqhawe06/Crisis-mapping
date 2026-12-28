const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// Use SQLite for development (no PostgreSQL needed!)
const dbPath = process.env.SQLITE_DB_PATH || path.join(__dirname, '../../crisis_mapping.db');

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error opening database:', err);
  } else {
    console.log('✅ Connected to SQLite database at:', dbPath);
    initializeDatabase();
  }
});

// Enable foreign keys
db.run('PRAGMA foreign_keys = ON');

// Initialize database schema
function initializeDatabase() {
  db.serialize(() => {
    // Create incidents table
    db.run(`
      CREATE TABLE IF NOT EXISTS incidents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        category VARCHAR(100) NOT NULL,
        severity VARCHAR(50) NOT NULL,
        status VARCHAR(50) DEFAULT 'reported',
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        location_name VARCHAR(255) NOT NULL,
        reported_by VARCHAR(255) NOT NULL,
        reporter_type VARCHAR(50) DEFAULT 'individual',
        reporter_organization VARCHAR(255),
        reporter_contact VARCHAR(20),
        reporter_email VARCHAR(255),
        photo_url TEXT,
        responders_count INTEGER DEFAULT 0,
        affected_people INTEGER DEFAULT 0,
        estimated_damage VARCHAR(255),
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `, (err) => {
      if (err) console.error('Error creating incidents table:', err);
      else console.log('✅ Incidents table ready');
    });

    // Ensure newer columns exist on pre-existing SQLite databases
    const requiredIncidentCols = [
      { name: 'reporter_type', def: "VARCHAR(50) DEFAULT 'individual'" },
      { name: 'reporter_organization', def: 'VARCHAR(255)' },
      { name: 'reporter_contact', def: 'VARCHAR(20)' },
      { name: 'reporter_email', def: 'VARCHAR(255)' },
      { name: 'affected_women', def: 'INTEGER DEFAULT 0' },
      { name: 'affected_children', def: 'INTEGER DEFAULT 0' },
      { name: 'affected_elderly', def: 'INTEGER DEFAULT 0' },
      { name: 'affected_disabilities', def: 'INTEGER DEFAULT 0' },
      { name: 'source_channel', def: "VARCHAR(50) DEFAULT 'web'" },
    ];
    db.all('PRAGMA table_info(incidents)', [], (err, cols) => {
      if (err || !cols) return;
      const existingNames = new Set(cols.map((c) => c.name));
      requiredIncidentCols.forEach((col) => {
        if (!existingNames.has(col.name)) {
          db.run(`ALTER TABLE incidents ADD COLUMN ${col.name} ${col.def}`, (alterErr) => {
            if (alterErr) console.error(`Error adding column ${col.name}:`, alterErr);
            else console.log(`✅ Migrated incidents table: added ${col.name}`);
          });
        }
      });
    });

    // Create responses table
    db.run(`
      CREATE TABLE IF NOT EXISTS responses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_id INTEGER NOT NULL,
        responder_name VARCHAR(255) NOT NULL,
        response_type VARCHAR(100) NOT NULL,
        status VARCHAR(50) DEFAULT 'active',
        resources_deployed TEXT,
        notes TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(incident_id) REFERENCES incidents(id) ON DELETE CASCADE
      )
    `, (err) => {
      if (err) console.error('Error creating responses table:', err);
      else console.log('✅ Responses table ready');
    });

    // Create activity log table
    db.run(`
      CREATE TABLE IF NOT EXISTS activity_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_id INTEGER,
        action VARCHAR(100) NOT NULL,
        details TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(incident_id) REFERENCES incidents(id) ON DELETE SET NULL
      )
    `, (err) => {
      if (err) console.error('Error creating activity_log table:', err);
      else console.log('✅ Activity log table ready');
    });

    // Create contacts table for newsletter/contact registration
    db.run(`
      CREATE TABLE IF NOT EXISTS contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        subscription_type VARCHAR(50) DEFAULT 'newsletter',
        is_active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `, (err) => {
      if (err) console.error('Error creating contacts table:', err);
      else console.log('✅ Contacts table ready');
    });

    // Create privacy-safe product outcomes telemetry table (for Stitch Loop & grant metrics)
    db.run(`
      CREATE TABLE IF NOT EXISTS telemetry_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_name VARCHAR(100) NOT NULL,
        route VARCHAR(255),
        duration_ms INTEGER,
        metadata TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `, (err) => {
      if (err) console.error('Error creating telemetry_events table:', err);
      else console.log('✅ Telemetry table ready');
    });

    // Create users table for role-based authentication
    db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email VARCHAR(255) NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role VARCHAR(50) NOT NULL DEFAULT 'user',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `, (err) => {
      if (err) console.error('Error creating users table:', err);
      else console.log('✅ Users table ready');
    });
  });
}

// Translate PostgreSQL-style $1, $2 placeholders to SQLite ? placeholders
function normalizeSqlAndParams(sql, params) {
  if (!Array.isArray(params) || params.length === 0 || !/\$\d+/.test(sql)) {
    return { sql, params: params || [] };
  }
  const newParams = [];
  const newSql = sql.replace(/\$(\d+)/g, (_, numStr) => {
    const idx = parseInt(numStr, 10) - 1;
    newParams.push(params[idx]);
    return '?';
  });
  return { sql: newSql, params: newParams };
}

// Wrap query method to match pg Pool interface
const pool = {
  query: (sql, params, callback) => {
    // Handle different call signatures
    if (typeof params === 'function') {
      callback = params;
      params = [];
    } else if (!params) {
      params = [];
    }

    const normalized = normalizeSqlAndParams(sql, params);

    if (callback) {
      // Callback style
      db.all(normalized.sql, normalized.params, (err, rows) => {
        if (err) {
          callback(err);
        } else {
          callback(null, { rows: rows || [] });
        }
      });
    } else {
      // Promise style
      return new Promise((resolve, reject) => {
        db.all(normalized.sql, normalized.params, (err, rows) => {
          if (err) {
            reject(err);
          } else {
            resolve({ rows: rows || [], rowCount: rows ? rows.length : 0 });
          }
        });
      });
    }
  },

  run: (sql, params, callback) => {
    if (typeof params === 'function') {
      callback = params;
      params = [];
    } else if (!params) {
      params = [];
    }

    const normalized = normalizeSqlAndParams(sql, params);

    if (callback) {
      db.run(normalized.sql, normalized.params, function(err) {
        if (err) {
          callback(err);
        } else {
          callback(null, { lastID: this.lastID, changes: this.changes });
        }
      });
    } else {
      return new Promise((resolve, reject) => {
        db.run(normalized.sql, normalized.params, function(err) {
          if (err) {
            reject(err);
          } else {
            resolve({ lastID: this.lastID, changes: this.changes });
          }
        });
      });
    }
  },

  close: (callback) => {
    db.close(callback);
  }
};

module.exports = pool;
