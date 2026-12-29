import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import './Navbar.css';
import {
  FiMapPin,
  FiPlus,
  FiList,
  FiActivity,
  FiMail,
  FiSettings,
  FiAlertTriangle,
  FiLayers,
  FiShield,
  FiGlobe,
  FiTrendingUp,
  FiChevronDown,
  FiMessageCircle,
} from 'react-icons/fi';
import { useLanguage, TRANSLATIONS } from '../context/LanguageContext';

function Navbar({ onContactClick, role = 'eoc', onRoleChange }) {
  const { language, selectLanguage, t, openPortal, isPortalOpen } = useLanguage();
  const location = useLocation();

  const isActive = (path) => (path === '/' ? location.pathname === '/' : location.pathname.startsWith(path));

  return (
    <nav className="navbar" aria-label="Main navigation">
      <div className="navbar-container">
        <Link to="/" className="navbar-logo">
          <FiMapPin aria-hidden="true" />
          <span>Crisis Mapping</span>
        </Link>

        <ul className="nav-menu">
          <li className="nav-item">
            <Link to="/" className={`nav-link ${isActive('/') ? 'is-active' : ''}`}>
              <FiActivity aria-hidden="true" />
              <span>{t.navDashboard}</span>
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/map" className={`nav-link ${isActive('/map') ? 'is-active' : ''}`}>
              <FiMapPin aria-hidden="true" />
              <span>{t.navMap}</span>
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/coordination" className={`nav-link ${isActive('/coordination') ? 'is-active' : ''}`}>
              <FiLayers aria-hidden="true" />
              <span>{t.nav3W}</span>
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/demographics" className={`nav-link ${isActive('/demographics') ? 'is-active' : ''}`}>
              <FiTrendingUp aria-hidden="true" />
              <span>{t.navForecast}</span>
            </Link>
          </li>
          <li className="nav-item">
            <Link
              to="/incidents"
              className={`nav-link ${location.pathname === '/incidents' || location.pathname.startsWith('/incidents/') ? 'is-active' : ''}`}
            >
              <FiList aria-hidden="true" />
              <span>{t.navIncidents}</span>
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/admin/incidents" className={`nav-link ${isActive('/admin/incidents') ? 'is-active' : ''}`}>
              <FiAlertTriangle aria-hidden="true" />
              <span>{t.navAdmin}</span>
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/admin/contacts" className={`nav-link ${isActive('/admin/contacts') ? 'is-active' : ''}`}>
              <FiSettings aria-hidden="true" />
              <span>{t.navContacts}</span>
            </Link>
          </li>
        </ul>

        <div className="navbar-utilities">
          <div className="lang-switcher-wrap" title={t.languageSwitcherLabel}>
            <FiGlobe className="lang-switcher-icon" aria-hidden="true" />
            <span className="lang-switcher-code" aria-hidden="true">
              {t.shortLabel}
            </span>
            <FiChevronDown className="lang-switcher-chevron" aria-hidden="true" />
            <select
              className="lang-switcher-select"
              aria-label={t.languageSwitcherLabel}
              value={language}
              onChange={(e) => selectLanguage(e.target.value)}
            >
              {Object.values(TRANSLATIONS).map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.shortLabel} — {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={openPortal}
            className={`nav-util-btn ai-drawer-trigger ${isPortalOpen ? 'is-open' : ''}`}
            aria-expanded={isPortalOpen}
            aria-controls="ai-assistant-drawer"
            title={t.aiTriggerTitle}
          >
            <FiMessageCircle aria-hidden="true" />
            <span>{t.navAiPortal}</span>
          </button>

          <button
            type="button"
            onClick={() => onRoleChange && onRoleChange(role === 'eoc' ? 'public' : 'eoc')}
            className={`nav-util-btn role-toggle-btn ${role === 'public' ? 'is-public' : 'is-eoc'}`}
            title={t.roleToggleTitle}
            aria-label={role === 'public' ? t.rolePublic : t.roleEoc}
          >
            <FiShield aria-hidden="true" />
            <span>{role === 'public' ? t.rolePublicShort : t.roleEocShort}</span>
          </button>

          <Link to="/report" className="nav-util-btn nav-link-btn">
            <FiPlus aria-hidden="true" />
            <span>{t.navReport}</span>
          </Link>

          <button
            type="button"
            onClick={onContactClick}
            className="nav-util-btn contact-btn"
          >
            <FiMail aria-hidden="true" />
            <span>{t.navContact}</span>
          </button>
        </div>
      </div>
    </nav>
  );
}

export default Navbar;
