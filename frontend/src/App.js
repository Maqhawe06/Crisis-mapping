import React, { useState, useEffect, useCallback } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { LanguageProvider } from './context/LanguageContext';
import Navbar from './components/Navbar';
import LanguagePortal from './components/LanguagePortal';
import ContactModal from './components/ContactModal';
import EocLoginModal from './components/EocLoginModal';
import Dashboard from './pages/Dashboard';
import IncidentsList from './pages/IncidentsList';
import IncidentDetail from './pages/IncidentDetail';
import ReportIncident from './pages/ReportIncident';
import Map from './pages/Map';
import ContactsAdmin from './pages/ContactsAdmin';
import IncidentsAdmin from './pages/IncidentsAdmin';
import CoordinationHub from './pages/CoordinationHub';
import DemographicsForecast from './pages/DemographicsForecast';
import { getAuthHeaders, clearEocSession, verifyEocSession } from './utils/auth';
import './App.css';

function App() {
  const [incidents, setIncidents] = useState([]);
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [isEocLoginOpen, setIsEocLoginOpen] = useState(false);
  const [role, setRole] = useState('public');

  useEffect(() => {
    let active = true;
    verifyEocSession().then((session) => {
      if (!active) return;
      if (session.authenticated) {
        setRole('eoc');
      } else {
        setRole('public');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleRoleChange = (nextRole) => {
    if (nextRole === 'eoc') {
      setIsEocLoginOpen(true);
      return;
    }
    clearEocSession();
    setRole('public');
  };

  const handleEocAuthenticated = () => {
    setRole('eoc');
  };

  const fetchIncidents = useCallback(async () => {
    try {
      const response = await fetch('/api/incidents', {
        headers: getAuthHeaders(role),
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
              <Route path="/admin/contacts" element={<ContactsAdmin />} />
              <Route path="/admin/incidents" element={<IncidentsAdmin role={role} />} />
            </Routes>
          </main>
          <ContactModal
            isOpen={isContactModalOpen}
            onClose={() => setIsContactModalOpen(false)}
            onSuccess={handleContactSuccess}
          />
          <EocLoginModal
            isOpen={isEocLoginOpen}
            onClose={() => setIsEocLoginOpen(false)}
            onAuthenticated={handleEocAuthenticated}
          />
        </div>
      </BrowserRouter>
    </LanguageProvider>
  );
}

export default App;
