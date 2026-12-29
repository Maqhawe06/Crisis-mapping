import React, { useState, useEffect, useCallback } from 'react';
import './ContactsAdmin.css';
import { FiDownload, FiMail, FiUser, FiTrash2, FiEye } from 'react-icons/fi';
import { useLanguage } from '../context/LanguageContext';

function ContactsAdmin() {
  const { t, translate } = useLanguage();
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchContacts = useCallback(async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/contacts');
      const data = await response.json();
      setContacts(data);
    } catch (error) {
      console.error('Error fetching contacts:', error);
      setError(translate('admin.contacts.loadError'));
    } finally {
      setLoading(false);
    }
  }, [translate]);

  useEffect(() => {
    fetchContacts();
  }, [fetchContacts]);

  const handleExportExcel = async () => {
    try {
      const response = await fetch('/api/contacts/export');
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
        setError(translate('admin.contacts.exportError'));
      }
    } catch (error) {
      console.error('Error exporting contacts:', error);
      setError(translate('admin.contacts.exportError'));
    }
  };

  const handleDeleteContact = async (id) => {
    if (!window.confirm(translate('admin.contacts.deleteConfirm'))) {
      return;
    }

    try {
      const response = await fetch(`/api/contacts/${id}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setContacts(contacts.filter(contact => contact.id !== id));
      } else {
        setError(translate('admin.contacts.deleteError'));
      }
    } catch (error) {
      console.error('Error deleting contact:', error);
      setError(translate('admin.contacts.deleteError'));
    }
  };

  if (loading) {
    return <div className="contacts-admin"><div className="loading">{translate('admin.contacts.loading')}</div></div>;
  }

  return (
    <div className="contacts-admin">
      <div className="admin-header">
        <h1><FiMail /> {translate('admin.contacts.title')}</h1>
        <div className="admin-actions">
          <button onClick={handleExportExcel} className="btn-export">
            <FiDownload /> {translate('admin.contacts.exportExcelBtn')}
          </button>
          <button onClick={fetchContacts} className="btn-refresh">
            <FiEye /> {translate('common.refresh')}
          </button>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      <div className="contacts-stats">
        <div className="stat-card">
          <h3>{translate('admin.contacts.statTotal')}</h3>
          <span className="stat-number">{contacts.length}</span>
        </div>
        <div className="stat-card">
          <h3>{translate('admin.contacts.statNewsletter')}</h3>
          <span className="stat-number">
            {contacts.filter(c => c.subscription_type === 'newsletter').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>{translate('admin.contacts.statAlerts')}</h3>
          <span className="stat-number">
            {contacts.filter(c => c.subscription_type === 'alerts').length}
          </span>
        </div>
      </div>

      <div className="contacts-table-container">
        <table className="contacts-table">
          <thead>
            <tr>
              <th>{translate('admin.contacts.colName')}</th>
              <th>{translate('admin.contacts.colEmail')}</th>
              <th>{translate('admin.contacts.colSubscription')}</th>
              <th>{translate('admin.contacts.colRegistrationDate')}</th>
              <th>{translate('admin.contacts.colActions')}</th>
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
                    {t.common.subscriptionTypes[contact.subscription_type] || contact.subscription_type}
                  </span>
                </td>
                <td>
                  {new Date(contact.created_at).toLocaleDateString()}
                </td>
                <td>
                  <button
                    onClick={() => handleDeleteContact(contact.id)}
                    className="btn-delete"
                    title={translate('admin.contacts.deleteTooltip')}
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
            <p>{translate('admin.contacts.empty')}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default ContactsAdmin;