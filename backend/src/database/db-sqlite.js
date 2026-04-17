const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// Use SQLite for development (no PostgreSQL needed!)
const dbPath = path.join(__dirname, '../../crisis_mapping.db');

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
  });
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

    if (callback) {
      // Callback style
      db.all(sql, params, (err, rows) => {
        if (err) {
          callback(err);
        } else {
          callback(null, { rows: rows || [] });
        }
      });
    } else {
      // Promise style
      return new Promise((resolve, reject) => {
        db.all(sql, params || [], (err, rows) => {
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

    if (callback) {
      db.run(sql, params, function(err) {
        if (err) {
          callback(err);
        } else {
          callback(null, { lastID: this.lastID, changes: this.changes });
        }
      });
    } else {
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
  },

  close: (callback) => {
    db.close(callback);
  }
};

module.exports = pool;
