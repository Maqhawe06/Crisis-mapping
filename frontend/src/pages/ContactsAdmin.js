import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import './ContactsAdmin.css';
import { FiDownload, FiMail, FiUser, FiTrash2, FiEye } from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';

function ContactsAdmin() {
  const { user, loading: authLoading, clearUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const handleUnauthorized = useCallback(() => {
    clearUser();
    navigate('/login', { replace: true, state: { from: location } });
  }, [clearUser, navigate, location]);

  const fetchContacts = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await fetch('/api/contacts', {
        credentials: 'include',
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.status === 403) {
        setError('Access denied: Administrator privileges are required to view contacts.');
        setContacts([]);
        return;
      }
      if (!response.ok) {
        throw new Error('Failed to load contacts');
      }
      const data = await response.json();
      setContacts(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching contacts:', error);
      setError('Failed to load contacts');
    } finally {
      setLoading(false);
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login', { replace: true, state: { from: location } });
      return;
    }
    if (user.role !== 'admin') {
      setLoading(false);
      setError('Access denied: Administrator privileges are required to view contacts.');
      return;
    }
    fetchContacts();
  }, [authLoading, user, navigate, location, fetchContacts]);

  const handleExportExcel = async () => {
    try {
      const response = await fetch('/api/contacts/export', {
        credentials: 'include',
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.status === 403) {
        setError('Access denied: Administrator privileges are required to export contacts.');
        return;
      }
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `crisis_mapping_contacts_${new Date().toISOString().split('T')[0]}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
      } else {
        setError('Failed to export contacts');
      }
    } catch (error) {
      console.error('Error exporting contacts:', error);
      setError('Failed to export contacts');
    }
  };

  const handleDeleteContact = async (id) => {
    if (!window.confirm('Are you sure you want to delete this contact?')) {
      return;
    }

    try {
      const response = await fetch(`/api/contacts/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.status === 403) {
        setError('Access denied: Administrator privileges are required to delete contacts.');
        return;
      }

      if (response.ok) {
        setContacts(contacts.filter(contact => contact.id !== id));
      } else {
        setError('Failed to delete contact');
      }
    } catch (error) {
      console.error('Error deleting contact:', error);
      setError('Failed to delete contact');
    }
  };

  if (authLoading || loading) {
    return <div className="contacts-admin"><div className="loading">Loading contacts...</div></div>;
  }

  return (
    <div className="contacts-admin">
      <div className="admin-header">
        <h1><FiMail /> Contact Management</h1>
        <div className="admin-actions">
          <button onClick={handleExportExcel} className="btn-export">
            <FiDownload /> Export to Excel
          </button>
          <button onClick={fetchContacts} className="btn-refresh">
            <FiEye /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      <div className="contacts-stats">
        <div className="stat-card">
          <h3>Total Contacts</h3>
          <span className="stat-number">{contacts.length}</span>
        </div>
        <div className="stat-card">
          <h3>Newsletter Subscribers</h3>
          <span className="stat-number">
            {contacts.filter(c => c.subscription_type === 'newsletter').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>Emergency Alerts</h3>
          <span className="stat-number">
            {contacts.filter(c => c.subscription_type === 'alerts').length}
          </span>
        </div>
      </div>

      <div className="contacts-table-container">
        <table className="contacts-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Subscription Type</th>
              <th>Registration Date</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {contacts.map((contact) => (
              <tr key={contact.id}>
                <td>
                  <div className="contact-name">
                    <FiUser />
                    {contact.name}
                  </div>
                </td>
                <td>
                  <div className="contact-email">
                    <FiMail />
                    {contact.email}
                  </div>
                </td>
                <td>
                  <span className={`subscription-badge ${contact.subscription_type}`}>
                    {contact.subscription_type}
                  </span>
                </td>
                <td>
                  {new Date(contact.created_at).toLocaleDateString()}
                </td>
                <td>
                  <button
                    onClick={() => handleDeleteContact(contact.id)}
                    className="btn-delete"
                    title="Delete contact"
                  >
                    <FiTrash2 />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {contacts.length === 0 && (
          <div className="no-contacts">
            <FiMail />
            <p>No contacts registered yet</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default ContactsAdmin;