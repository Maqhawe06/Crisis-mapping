import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Navbar from './components/Navbar';
import ContactModal from './components/ContactModal';
import Dashboard from './pages/Dashboard';
import IncidentsList from './pages/IncidentsList';
import IncidentDetail from './pages/IncidentDetail';
import ReportIncident from './pages/ReportIncident';
import Map from './pages/Map';
import ContactsAdmin from './pages/ContactsAdmin';
import IncidentsAdmin from './pages/IncidentsAdmin';
import './App.css';

function App() {
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);

  const fetchIncidents = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/incidents');
      const data = await response.json();
      setIncidents(data);
    } catch (error) {
      console.error('Error fetching incidents:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIncidents();
    // Refresh incidents every 30 seconds
    const interval = setInterval(fetchIncidents, 30000);
    return () => clearInterval(interval);
  }, []);

  const handleContactSuccess = (contact) => {
    console.log('Contact registered:', contact);
    // You can add additional logic here, like showing a toast notification
  };

  return (
    <BrowserRouter>
      <div className="app">
        <Navbar onContactClick={() => setIsContactModalOpen(true)} />
        <main className="main-content">
          <Routes>
            <Route path="/" element={<Dashboard incidents={incidents} />} />
            <Route path="/incidents" element={<IncidentsList incidents={incidents} onRefresh={fetchIncidents} />} />
            <Route path="/incidents/:id" element={<IncidentDetail />} />
            <Route path="/report" element={<ReportIncident onIncidentCreated={fetchIncidents} />} />
            <Route path="/map" element={<Map incidents={incidents} />} />
            <Route path="/admin/contacts" element={<ContactsAdmin />} />
            <Route path="/admin/incidents" element={<IncidentsAdmin />} />
          </Routes>
        </main>
        <ContactModal
          isOpen={isContactModalOpen}
          onClose={() => setIsContactModalOpen(false)}
          onSuccess={handleContactSuccess}
        />
      </div>
    </BrowserRouter>
  );
}

export default App;
