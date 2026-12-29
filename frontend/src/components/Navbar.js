import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import './Navbar.css';
import { FiMapPin, FiPlus, FiList, FiActivity, FiMail, FiSettings, FiAlertTriangle, FiLayers, FiShield, FiGlobe, FiTrendingUp } from 'react-icons/fi';
import { useLanguage } from '../context/LanguageContext';
import { getFilterSearchString } from '../utils/incidentFilters';

function Navbar({ onContactClick, role = 'eoc', onRoleChange }) {
  const { t, openPortal } = useLanguage();
  const location = useLocation();
  const filterSearch = getFilterSearchString(location.search);

  return (
    <nav className="navbar">
      <div className="navbar-container">
        <Link to="/" className="navbar-logo">
          <FiMapPin /> Crisis Mapping
        </Link>
        <ul className="nav-menu">
          <li className="nav-item">
            <Link to="/" className="nav-link">
              <FiActivity /> {t.navDashboard}
            </Link>
          </li>
          <li className="nav-item">
            <Link to={`/map${filterSearch}`} className="nav-link">
              <FiMapPin /> {t.navMap}
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/coordination" className="nav-link">
              <FiLayers /> {t.nav3W}
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/demographics" className="nav-link">
              <FiTrendingUp /> {t.navForecast}
            </Link>
          </li>
          <li className="nav-item">
            <Link to={`/incidents${filterSearch}`} className="nav-link">
              <FiList /> {t.navIncidents}
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/admin/incidents" className="nav-link">
              <FiAlertTriangle /> {t.navAdmin}
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/admin/contacts" className="nav-link">
              <FiSettings /> {t.navContacts}
            </Link>
          </li>
          <li className="nav-item">
            <button
              type="button"
              onClick={openPortal}
              className="nav-link lang-portal-btn"
              title="Change preferred language or chat with the AI Crisis Portal"
            >
              <FiGlobe /> {t.shortLabel} • {t.navAiPortal}
            </button>
          </li>
          <li className="nav-item">
            <button
              type="button"
              onClick={() => onRoleChange && onRoleChange(role === 'eoc' ? 'public' : 'eoc')}
              className={`nav-link role-toggle-btn ${role === 'public' ? 'is-public' : 'is-eoc'}`}
              title="Toggle between EOC Commander (full PII) and Public View (Do No Harm redaction)"
            >
              <FiShield /> {role === 'public' ? t.rolePublic : t.roleEoc}
            </button>
          </li>
          <li className="nav-item">
            <Link to="/report" className="nav-link nav-link-btn">
              <FiPlus /> {t.navReport}
            </Link>
          </li>
          <li className="nav-item">
            <button onClick={onContactClick} className="nav-link nav-link-btn contact-btn">
              <FiMail /> {t.navContact}
            </button>
          </li>
        </ul>
      </div>
    </nav>
  );
}

export default Navbar;
