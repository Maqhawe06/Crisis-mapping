import React from 'react';
import { Link } from 'react-router-dom';
import './Navbar.css';
import { FiMapPin, FiPlus, FiList, FiActivity, FiMail, FiSettings, FiAlertTriangle, FiLayers, FiShield, FiGlobe, FiTrendingUp } from 'react-icons/fi';
import { useLanguage, TRANSLATIONS } from '../context/LanguageContext';

function Navbar({ onContactClick, role = 'eoc', onRoleChange }) {
  const { language, selectLanguage, t, translate, openPortal } = useLanguage();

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
            <Link to="/map" className="nav-link">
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
            <Link to="/incidents" className="nav-link">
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
            <div
              className="lang-switcher"
              role="group"
              aria-label={translate('navbar.languageSwitcherLabel')}
            >
              {Object.values(TRANSLATIONS).map((opt) => {
                const active = language === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => selectLanguage(opt.code)}
                    className={`lang-switch-btn ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    title={translate('navbar.switchLanguageTitle', { language: opt.label })}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </li>
          <li className="nav-item">
            <button
              type="button"
              onClick={openPortal}
              className="nav-link lang-portal-btn"
              title={translate('navbar.aiPortalTitle')}
            >
              <FiGlobe /> {t.shortLabel} • {t.navAiPortal}
            </button>
          </li>
          <li className="nav-item">
            <button
              type="button"
              onClick={() => onRoleChange && onRoleChange(role === 'eoc' ? 'public' : 'eoc')}
              className={`nav-link role-toggle-btn ${role === 'public' ? 'is-public' : 'is-eoc'}`}
              title={translate('navbar.roleToggleTitle')}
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
