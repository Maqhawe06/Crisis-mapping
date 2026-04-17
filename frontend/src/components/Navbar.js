import React from 'react';
import { Link } from 'react-router-dom';
import './Navbar.css';
import { FiMapPin, FiPlus, FiList, FiActivity, FiMail, FiSettings, FiAlertTriangle } from 'react-icons/fi';

function Navbar({ onContactClick }) {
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
            <Link to="/report" className="nav-link nav-link-btn">
              <FiPlus /> Report
            </Link>
          </li>
          <li className="nav-item">
            <button onClick={onContactClick} className="nav-link nav-link-btn contact-btn">
              <FiMail /> Contact
            </button>
          </li>
        </ul>
      </div>
    </nav>
  );
}

export default Navbar;
