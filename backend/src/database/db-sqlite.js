const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const crypto = require('crypto');

// Use SQLite for development (no PostgreSQL needed!)
const dbPath = process.env.SQLITE_DB_PATH || path.join(__dirname, '../../crisis_mapping.db');

let db;
const dbReady = new Promise((resolve, reject) => {
  db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
      console.error('Error opening database:', err);
      reject(err);
    } else {
      console.log('✅ Connected to SQLite database at:', dbPath);
      resolve(db);
    }
  });
});

function runStatement(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) {
        reject(err);
      } else {
        resolve({ lastID: this.lastID, changes: this.changes });
      }
    });
  });
}

function allStatement(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        reject(err);
      } else {
        resolve(rows || []);
      }
    });
  });
}

let initPromise = null;

// Initialize database schema
function initializeDatabase() {
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    await dbReady;

    // Enable foreign keys
    await runStatement('PRAGMA foreign_keys = ON');

    // Create incidents table
    await runStatement(`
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
    `);
    console.log('✅ Incidents table ready');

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
    const cols = await allStatement('PRAGMA table_info(incidents)');
    const existingNames = new Set(cols.map((c) => c.name));
    for (const col of requiredIncidentCols) {
      if (!existingNames.has(col.name)) {
        await runStatement(`ALTER TABLE incidents ADD COLUMN ${col.name} ${col.def}`);
        console.log(`✅ Migrated incidents table: added ${col.name}`);
      }
    }

    // Create responses table
    await runStatement(`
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
    `);
    console.log('✅ Responses table ready');

    // Create activity log table
    await runStatement(`
      CREATE TABLE IF NOT EXISTS activity_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_id INTEGER,
        action VARCHAR(100) NOT NULL,
        details TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(incident_id) REFERENCES incidents(id) ON DELETE SET NULL
      )
    `);
    console.log('✅ Activity log table ready');

    // Create contacts table for newsletter/contact registration & targeted crisis alerts
    await runStatement(`
      CREATE TABLE IF NOT EXISTS contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        subscription_type VARCHAR(50) DEFAULT 'alerts',
        area_filter VARCHAR(255) DEFAULT '',
        categories TEXT DEFAULT '[]',
        min_severity VARCHAR(20) DEFAULT 'low',
        manage_token VARCHAR(128),
        is_active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ Contacts table ready');

    // Ensure newer contact columns exist on pre-existing SQLite databases
    const requiredContactCols = [
      { name: 'area_filter', def: "VARCHAR(255) DEFAULT ''" },
      { name: 'categories', def: "TEXT DEFAULT '[]'" },
      { name: 'min_severity', def: "VARCHAR(20) DEFAULT 'low'" },
      { name: 'manage_token', def: 'VARCHAR(128)' },
    ];
    const contactCols = await allStatement('PRAGMA table_info(contacts)');
    const existingContactColNames = new Set(contactCols.map((c) => c.name));
    for (const col of requiredContactCols) {
      if (!existingContactColNames.has(col.name)) {
        await runStatement(`ALTER TABLE contacts ADD COLUMN ${col.name} ${col.def}`);
        console.log(`✅ Migrated contacts table: added ${col.name}`);
      }
    }

    // Backfill unique manage_token for any pre-existing contacts without one
    const contactsMissingTokens = await allStatement(
      "SELECT id FROM contacts WHERE manage_token IS NULL OR manage_token = ''"
    );
    for (const row of contactsMissingTokens) {
      const token = crypto.randomBytes(24).toString('hex');
      await runStatement('UPDATE contacts SET manage_token = ? WHERE id = ?', [token, row.id]);
    }

    // Create alert deliveries log table (tracks SMTP, webhook, and dry-run alert dispatches)
    await runStatement(`
      CREATE TABLE IF NOT EXISTS alert_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_id INTEGER,
        contact_id INTEGER,
        recipient_email VARCHAR(255) NOT NULL,
        subject VARCHAR(255) NOT NULL,
        channel VARCHAR(50) NOT NULL,
        status VARCHAR(50) NOT NULL,
        event_type VARCHAR(50) NOT NULL,
        error_message TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(incident_id) REFERENCES incidents(id) ON DELETE SET NULL,
        FOREIGN KEY(contact_id) REFERENCES contacts(id) ON DELETE SET NULL
      )
    `);
    console.log('✅ Alert deliveries table ready');

    // Create privacy-safe product outcomes telemetry table (for Stitch Loop & grant metrics)
    await runStatement(`
      CREATE TABLE IF NOT EXISTS telemetry_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_name VARCHAR(100) NOT NULL,
        route VARCHAR(255),
        duration_ms INTEGER,
        metadata TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ Telemetry table ready');

    // Create indexes matching schema.sql
    const indexStatements = [
      'CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status)',
      'CREATE INDEX IF NOT EXISTS idx_incidents_category ON incidents(category)',
      'CREATE INDEX IF NOT EXISTS idx_incidents_severity ON incidents(severity)',
      'CREATE INDEX IF NOT EXISTS idx_incidents_created_at ON incidents(created_at DESC)',
      'CREATE INDEX IF NOT EXISTS idx_responses_incident_id ON responses(incident_id)',
      'CREATE INDEX IF NOT EXISTS idx_activity_log_incident_id ON activity_log(incident_id)',
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_manage_token ON contacts(manage_token)',
      'CREATE INDEX IF NOT EXISTS idx_contacts_is_active ON contacts(is_active)',
      'CREATE INDEX IF NOT EXISTS idx_alert_deliveries_incident_id ON alert_deliveries(incident_id)',
    ];
    for (const stmt of indexStatements) {
      await runStatement(stmt);
    }
    console.log('✅ SQLite indexes ready');
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

// Preserve automatic startup initialization when required by db.js
initializeDatabase().catch((err) => {
  console.error('Error initializing SQLite database:', err);
});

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

  initializeDatabase,

  close: (callback) => {
    if (typeof callback === 'function') {
      return db.close(callback);
    }
    return new Promise((resolve, reject) => {
      db.close((err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }
};

module.exports = pool;
