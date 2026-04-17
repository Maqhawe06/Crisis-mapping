# Quick Start Guide - Crisis Mapping Desktop App

## 🎯 5-Minute Quick Start

### Prerequisites Check
- ✅ Node.js installed? → `node -v` (should be v16+)
- ✅ PostgreSQL installed? → Start PostgreSQL service
- ✅ Git/VS Code? → Ready

### Installation (Copy & Paste)

**1. Setup Database:**
```sql
-- Open PgAdmin or psql
CREATE DATABASE crisis_mapping;
```

Then run this in PgAdmin Query Tool (in crisis_mapping database):
- Copy all contents from: `backend/src/database/schema.sql`
- Paste & Execute

**2. Setup Backend:**
```bash
cd backend
npm install
copy .env.example .env
# Edit .env with your PostgreSQL password
```

**3. Setup Frontend:**
```bash
cd ../frontend
npm install
```

**4. Setup Desktop (Electron):**
```bash
cd ../desktop
npm install
```

**5. Launch Everything:**
```bash
# Stay in desktop folder
npm start
```

✅ Done! The app should open automatically.

---

## 🚀 Running After First Setup

```bash
cd desktop
npm start
```

That's it! All three services (Backend, Frontend, Electron) start together.

---

## 📊 First Time Usage

1. **Click "Report"** → Submit a test incident
2. **View Dashboard** → See statistics
3. **Check Map** → See incident locations
4. **Manage Incidents** → Edit, delete, filter

---

## 🔗 Connection Strings Reference

**Database Connection:**
```
Host: localhost
Port: 5432
Database: crisis_mapping
User: postgres
Password: (your PostgreSQL password)
```

**API Server:**
```
http://localhost:5000
```

**Frontend:**
```
http://localhost:3000
```

**Electron App:**
```
Opens automatically
```

---

## ⚠️ Common Issues

| Problem | Solution |
|---------|----------|
| "Port 5000 in use" | Change `PORT=5001` in backend/.env |
| "Database not found" | Run: `CREATE DATABASE crisis_mapping;` |
| "Module not found" | Run: `npm install` in each folder |
| "PostgreSQL not running" | Start PostgreSQL service on your system |

---

## 🎮 Features to Try

✨ **Dashboard**: Real-time statistics with charts  
📍 **Map**: Interactive incident locations  
📋 **Incidents List**: Filter by category/severity  
➕ **Report**: Add new incidents with photos  
✏️ **Edit**: Update incident details  
🗺️ **Geolocation**: Get current location automatically  

---

## 📞 Handy Commands

```bash
# Only backend
cd backend && npm run dev

# Only frontend
cd frontend && npm start

# Only Electron (requires backend running)
cd desktop && npm run dev-electron

# Build for production
cd desktop && npm run build
```

---

**You now have a production-ready Crisis Mapping application!** 🎉
