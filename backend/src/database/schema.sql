-- Create enum types
DO $$
BEGIN
  CREATE TYPE incident_category AS ENUM ('flood', 'earthquake', 'fire', 'conflict', 'displacement', 'disease', 'infrastructure', 'other');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE incident_severity AS ENUM ('low', 'medium', 'high', 'critical');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE incident_status AS ENUM ('reported', 'verified', 'responding', 'resolved');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Create incidents table
CREATE TABLE IF NOT EXISTS incidents (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  category incident_category NOT NULL,
  severity incident_severity NOT NULL,
  status incident_status DEFAULT 'reported',
  latitude DECIMAL(10, 8) NOT NULL,
  longitude DECIMAL(11, 8) NOT NULL,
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
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create responses table (for CRUD operations)
CREATE TABLE IF NOT EXISTS responses (
  id SERIAL PRIMARY KEY,
  incident_id INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  responder_name VARCHAR(255) NOT NULL,
  response_type VARCHAR(100) NOT NULL,
  status VARCHAR(50) DEFAULT 'active',
  resources_deployed TEXT,
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create activity log (for audit trail)
CREATE TABLE IF NOT EXISTS activity_log (
  id SERIAL PRIMARY KEY,
  incident_id INTEGER REFERENCES incidents(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  details TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create contacts table (for newsletter/contact registration & targeted crisis alerts)
CREATE TABLE IF NOT EXISTS contacts (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  subscription_type VARCHAR(50) DEFAULT 'alerts',
  area_filter VARCHAR(255) DEFAULT '',
  categories TEXT DEFAULT '[]',
  min_severity VARCHAR(20) DEFAULT 'low',
  manage_token VARCHAR(128),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Ensure newer contact filter columns exist on pre-existing PostgreSQL databases
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS area_filter VARCHAR(255) DEFAULT '';
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS categories TEXT DEFAULT '[]';
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS min_severity VARCHAR(20) DEFAULT 'low';
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS manage_token VARCHAR(128);

-- Create alert deliveries log table (tracks SMTP, webhook, and dry-run alert dispatches)
CREATE TABLE IF NOT EXISTS alert_deliveries (
  id SERIAL PRIMARY KEY,
  incident_id INTEGER REFERENCES incidents(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  recipient_email VARCHAR(255) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  channel VARCHAR(50) NOT NULL,
  status VARCHAR(50) NOT NULL,
  event_type VARCHAR(50) NOT NULL,
  error_message TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_category ON incidents(category);
CREATE INDEX IF NOT EXISTS idx_incidents_severity ON incidents(severity);
CREATE INDEX IF NOT EXISTS idx_incidents_created_at ON incidents(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_responses_incident_id ON responses(incident_id);
CREATE INDEX IF NOT EXISTS idx_activity_log_incident_id ON activity_log(incident_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_manage_token ON contacts(manage_token);
CREATE INDEX IF NOT EXISTS idx_contacts_is_active ON contacts(is_active);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_incident_id ON alert_deliveries(incident_id);

-- Create function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create triggers for updated_at
DROP TRIGGER IF EXISTS update_incidents_updated_at ON incidents;
CREATE TRIGGER update_incidents_updated_at BEFORE UPDATE ON incidents
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_responses_updated_at ON responses;
CREATE TRIGGER update_responses_updated_at BEFORE UPDATE ON responses
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_contacts_updated_at ON contacts;
CREATE TRIGGER update_contacts_updated_at BEFORE UPDATE ON contacts
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
