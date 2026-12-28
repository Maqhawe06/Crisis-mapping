import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import './Navbar.css';
import { FiMapPin, FiPlus, FiList, FiActivity, FiMail, FiSettings, FiAlertTriangle, FiLayers, FiShield, FiLogIn, FiLogOut } from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';

function Navbar({ onContactClick, role = 'eoc', onRoleChange }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <nav className="navbar">
      <div className="navbar-container">
        <Link to="/" className="navbar-logo">
          <FiMapPin /> Crisis Mapping
        </Link>
        <ul className="nav-menu">
          <li className="nav-item">
            <Link to="/" className="nav-link">
              <FiActivity /> Dashboard
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/map" className="nav-link">
              <FiMapPin /> Map
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/coordination" className="nav-link">
              <FiLayers /> 3W &amp; SitRep
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/incidents" className="nav-link">
              <FiList /> Incidents
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/admin/incidents" className="nav-link">
              <FiAlertTriangle /> Admin
            </Link>
          </li>
          <li className="nav-item">
            <Link to="/admin/contacts" className="nav-link">
              <FiSettings /> Contacts
            </Link>
          </li>
          <li className="nav-item">
            <button
              type="button"
              onClick={() => onRoleChange && onRoleChange(role === 'eoc' ? 'public' : 'eoc')}
              className={`nav-link role-toggle-btn ${role === 'public' ? 'is-public' : 'is-eoc'}`}
              title="Toggle between EOC Commander (full PII) and Public View (Do No Harm redaction)"
            >
              <FiShield /> {role === 'public' ? 'Public (Redacted)' : 'EOC Commander'}
            </button>
          </li>
          <li className="nav-item">
            <Link to="/report" className="nav-link nav-link-btn">
              <FiPlus /> Report
            </Link>
          </li>
          <li className="nav-item">
            <button onClick={onContactClick} className="nav-link nav-link-btn contact-btn">
              <FiMail /> Contact
            </button>
          </li>
          <li className="nav-item">
            {user ? (
              <button
                type="button"
                onClick={handleLogout}
                className="nav-link auth-nav-btn"
                title={`Signed in as ${user.email} (${user.role})`}
              >
                <FiLogOut /> Sign Out
              </button>
            ) : (
              <Link to="/login" className="nav-link auth-nav-btn">
                <FiLogIn /> Sign In
              </Link>
            )}
          </li>
        </ul>
      </div>
    </nav>
  );
}

export default Navbar;
