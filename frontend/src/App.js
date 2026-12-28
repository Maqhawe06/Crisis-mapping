import React, { useState, useEffect, useCallback } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import Navbar from './components/Navbar';
import LanguagePortal from './components/LanguagePortal';
import ContactModal from './components/ContactModal';
import Dashboard from './pages/Dashboard';
import IncidentsList from './pages/IncidentsList';
import IncidentDetail from './pages/IncidentDetail';
import ReportIncident from './pages/ReportIncident';
import Map from './pages/Map';
import ContactsAdmin from './pages/ContactsAdmin';
import IncidentsAdmin from './pages/IncidentsAdmin';
import CoordinationHub from './pages/CoordinationHub';
import Login from './pages/Login';
import DemographicsForecast from './pages/DemographicsForecast';
import './App.css';

function App() {
  const [incidents, setIncidents] = useState([]);
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [role, setRole] = useState(() => localStorage.getItem('crisis_role') || 'eoc');

  const handleRoleChange = (nextRole) => {
    setRole(nextRole);
    localStorage.setItem('crisis_role', nextRole);
  };

  const fetchIncidents = useCallback(async () => {
    try {
      const response = await fetch(`/api/incidents?role=${role}`, {
        headers: { 'x-role': role },
        credentials: 'include',
      });
      const data = await response.json();
      if (Array.isArray(data)) {
        setIncidents(data);
      }
    } catch (error) {
      console.error('Error fetching incidents:', error);
    }
  }, [role]);

  useEffect(() => {
    fetchIncidents();
    const interval = setInterval(fetchIncidents, 30000);
    return () => clearInterval(interval);
  }, [fetchIncidents]);

  const handleContactSuccess = (contact) => {
    console.log('Contact registered:', contact);
  };

  return (
    <AuthProvider>
      <LanguageProvider>
      <BrowserRouter>
        <div className="app">
          <Navbar
            onContactClick={() => setIsContactModalOpen(true)}
            role={role}
            onRoleChange={handleRoleChange}
          />
          <LanguagePortal onIncidentCreated={fetchIncidents} />
          <main className="main-content">
            <Routes>
              <Route path="/" element={<Dashboard incidents={incidents} />} />
              <Route path="/map" element={<Map incidents={incidents} />} />
              <Route
                path="/coordination"
                element={<CoordinationHub incidents={incidents} role={role} onRefresh={fetchIncidents} />}
              />
              <Route path="/demographics" element={<DemographicsForecast />} />
              <Route path="/incidents" element={<IncidentsList incidents={incidents} onRefresh={fetchIncidents} />} />
              <Route path="/incidents/:id" element={<IncidentDetail role={role} />} />
              <Route path="/report" element={<ReportIncident onIncidentCreated={fetchIncidents} />} />
              <Route path="/login" element={<Login />} />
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
      </LanguageProvider>
    </AuthProvider>
  );
}

export default App;
