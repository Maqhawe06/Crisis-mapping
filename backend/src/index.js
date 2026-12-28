require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const bodyParser = require('body-parser');
const { validateJwtSecret } = require('./utils/auth');
const authRouter = require('./routes/auth');
const incidentsRouter = require('./routes/incidents');
const dashboardRouter = require('./routes/dashboard');
const healthRouter = require('./routes/health');
const contactsRouter = require('./routes/contacts');
const telemetryRouter = require('./routes/telemetry');
const aiRouter = require('./routes/ai');
const demographicsRouter = require('./routes/demographics');

// Fail closed if JWT_SECRET is unset or shorter than 32 bytes
try {
  validateJwtSecret();
} catch (err) {
  console.error(`❌ Fatal startup error: ${err.message}`);
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({
  origin: process.env.CORS_ORIGIN || true,
  credentials: true,
}));
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Routes
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/incidents', incidentsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/contacts', contactsRouter);
app.use('/api/telemetry', telemetryRouter);
app.use('/api/ai', aiRouter);
app.use('/api/demographics', demographicsRouter);

// Serve React production build when available (single-service cloud deploy)
const frontendBuildPath = path.join(__dirname, '../../frontend/build');
if (fs.existsSync(frontendBuildPath)) {
  app.use(express.static(frontendBuildPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
      return next();
    }
    res.sendFile(path.join(frontendBuildPath, 'index.html'));
  });
}

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!', message: err.message });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.listen(PORT, () => {
  console.log(`🚀 Crisis Mapping API running on http://localhost:${PORT}`);
  console.log(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
});
