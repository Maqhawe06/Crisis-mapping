# API Documentation

## Base URL
```
http://localhost:5000/api
```

## Authentication
Currently no authentication required. (Add in future enhancement)

---

## Health Check

### Get API Status
```
GET /api/health
```

**Response:**
```json
{
  "status": "healthy",
  "timestamp": "2026-04-16T10:30:00.000Z",
  "database": "connected",
  "uptime": 3600
}
```

---

## Incidents

### List All Incidents
```
GET /api/incidents?category=flood&severity=high&status=active&limit=50&offset=0
```

**Query Parameters:**
- `category`: flood, earthquake, fire, conflict, displacement, disease, infrastructure, other
- `severity`: low, medium, high, critical
- `status`: reported, verified, responding, resolved
- `limit`: Default 50
- `offset`: Default 0 (pagination)

**Response:**
```json
[
  {
    "id": 1,
    "title": "Severe Flooding in District X",
    "description": "Flash floods reported...",
    "category": "flood",
    "severity": "critical",
    "status": "responding",
    "latitude": 40.7128,
    "longitude": -74.0060,
    "location_name": "New York District",
    "reported_by": "John Doe",
    "photo_url": "/uploads/photo.jpg",
    "affected_people": 500,
    "estimated_damage": "Severe",
    "created_at": "2026-04-16T10:00:00Z",
    "updated_at": "2026-04-16T10:30:00Z"
  }
]
```

---

### Get Single Incident
```
GET /api/incidents/:id
```

**Response:** (Same as above plus activity log)
```json
{
  "id": 1,
  "title": "...",
  "responses": [...],
  "activity": [
    {
      "id": 1,
      "action": "CREATED",
      "details": "Incident reported by John Doe",
      "created_at": "2026-04-16T10:00:00Z"
    }
  ]
}
```

---

### Create Incident
```
POST /api/incidents
Content-Type: multipart/form-data
```

**Form Data:**
```
- title (required): String
- description: String
- category (required): enum
- severity (required): enum
- latitude (required): Float
- longitude (required): Float
- location_name (required): String
- reported_by (required): String
- photo (optional): File
- affected_people: Integer
- estimated_damage: String
```

**cURL Example:**
```bash
curl -X POST http://localhost:5000/api/incidents \
  -F "title=Flood in Area X" \
  -F "category=flood" \
  -F "severity=high" \
  -F "latitude=40.7128" \
  -F "longitude=-74.0060" \
  -F "location_name=District 5" \
  -F "reported_by=John Doe"
```

---

### Update Incident
```
PATCH /api/incidents/:id
Content-Type: application/json
```

**Request Body:** (All fields optional)
```json
{
  "title": "Updated Title",
  "status": "resolved",
  "severity": "medium"
}
```

---

### Delete Incident
```
DELETE /api/incidents/:id
```

**Response:**
```json
{
  "message": "Incident deleted",
  "id": 1
}
```

---

### Bulk Update Status
```
POST /api/incidents/bulk/update-status
Content-Type: application/json
```

**Request Body:**
```json
{
  "incident_ids": [1, 2, 3],
  "new_status": "resolved"
}
```

**Response:**
```json
{
  "updated": 3,
  "incidents": [
    { "id": 1, "status": "resolved" },
    { "id": 2, "status": "resolved" },
    { "id": 3, "status": "resolved" }
  ]
}
```

---

### Get Heatmap Data
```
GET /api/incidents/map/heatmap
```

**Response:** (For map visualization)
```json
[
  {
    "latitude": 40.7128,
    "longitude": -74.0060,
    "severity": "critical",
    "category": "flood",
    "count": 3
  }
]
```

---

### Find Nearby Incidents
```
GET /api/incidents/map/nearby?latitude=40.7128&longitude=-74.0060&radius_km=10
```

**Query Parameters:**
- `latitude` (required): Float
- `longitude` (required): Float
- `radius_km` (optional): Default 10

**Response:** (Same incident format + distance field)
```json
[
  {
    "id": 1,
    "title": "...",
    "distance": 2.5,
    "..."
  }
]
```

---

## Dashboard

### Get Summary Statistics
```
GET /api/dashboard/summary
```

**Response:**
```json
{
  "total_incidents": 45,
  "active_incidents": 12,
  "critical_incidents": 3,
  "resolved_incidents": 30,
  "affected_regions": 8,
  "responders_deployed": 150
}
```

---

### Get Incidents by Category
```
GET /api/dashboard/by-category
```

**Response:**
```json
[
  { "category": "flood", "count": 15, "critical_count": 2 },
  { "category": "earthquake", "count": 8, "critical_count": 1 }
]
```

---

### Get Incidents by Severity
```
GET /api/dashboard/by-severity
```

**Response:**
```json
[
  { "severity": "critical", "count": 3 },
  { "severity": "high", "count": 8 },
  { "severity": "medium", "count": 20 },
  { "severity": "low", "count": 14 }
]
```

---

### Get Recent Activity
```
GET /api/dashboard/recent-activity
```

**Response:** (Latest 20 incidents)
```json
[
  { "id": 45, "title": "...", "created_at": "2026-04-16T10:30:00Z" }
]
```

---

### Get Trends (Last 30 Days)
```
GET /api/dashboard/trends
```

**Response:**
```json
[
  { "date": "2026-04-16", "count": 5 },
  { "date": "2026-04-15", "count": 3 }
]
```

---

### Get Top Affected Regions
```
GET /api/dashboard/top-regions
```

**Response:**
```json
[
  {
    "location_name": "District 5",
    "incident_count": 12,
    "critical_incidents": 2
  }
]
```

---

## Error Responses

### 400 Bad Request
```json
{
  "errors": [
    { "msg": "Title is required", "param": "title" }
  ]
}
```

### 404 Not Found
```json
{
  "error": "Incident not found"
}
```

### 500 Internal Server Error
```json
{
  "error": "Something went wrong!",
  "message": "Error details..."
}
```

---

## Rate Limiting
Not implemented (add as needed)

---

## Pagination

Use `limit` and `offset` for large datasets:
```
GET /api/incidents?limit=20&offset=40
```

This fetches incidents 40-60.

---

## Timestamps

All timestamps are in ISO 8601 format (UTC):
```
2026-04-16T10:30:45.123Z
```

Use JavaScript: `new Date(timestamp)` to parse.

---

**For more info, see README.md or contact support**
