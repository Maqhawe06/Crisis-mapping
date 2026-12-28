import React, { useState } from 'react';
import './ContactModal.css';
import { FiX, FiMail, FiUser, FiCheck } from 'react-icons/fi';
import { FormField, FormSelect, FormAlert } from './forms';

function ContactModal({ isOpen, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subscription_type: 'newsletter'
  });
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData({
      ...formData,
      [name]: value,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await fetch('/api/contacts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData),
      });

      let data = {};
      try {
        data = await response.json();
      } catch (_parseErr) {
        data = {};
      }

      if (response.ok) {
        setSuccess(true);
        if (onSuccess) {
          onSuccess(data.contact);
        }
        // Auto close after 2 seconds
        setTimeout(() => {
          onClose();
          setSuccess(false);
          setFormData({ name: '', email: '', subscription_type: 'newsletter' });
        }, 2000);
      } else {
        setError(data.error || 'Failed to register. Please try again.');
      }
    } catch (error) {
      console.error('Error registering contact:', error);
      setError('Network error. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2><FiMail aria-hidden="true" /> Stay Informed</h2>
          <button
            type="button"
            className="close-button"
            onClick={onClose}
            aria-label="Close modal"
          >
            <FiX aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          {success ? (
            <div className="success-message">
              <FiCheck className="success-icon" aria-hidden="true" />
              <h3>Thank you for registering!</h3>
              <p>You will receive updates about crisis situations in your area.</p>
            </div>
          ) : (
            <>
              <p className="modal-description">
                Register to receive important updates about crisis situations, emergency alerts, and response efforts in your community.
              </p>

              <form onSubmit={handleSubmit} className="contact-form">
                <FormField
                  label="Full Name"
                  labelIcon={<FiUser />}
                  type="text"
                  name="name"
                  autoComplete="name"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="Enter your full name"
                  required
                />

                <FormField
                  label="Email Address"
                  labelIcon={<FiMail />}
                  type="email"
                  name="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="your.email@example.com"
                  required
                />

                <FormSelect
                  label="Subscription Type"
                  name="subscription_type"
                  value={formData.subscription_type}
                  onChange={handleChange}
                >
                  <option value="newsletter">Newsletter Updates</option>
                  <option value="alerts">Emergency Alerts Only</option>
                  <option value="updates">Response Updates</option>
                  <option value="all">All Communications</option>
                </FormSelect>

                <FormAlert message={error} />

                <div className="form-actions">
                  <button type="button" className="btn-secondary" onClick={onClose}>
                    Cancel
                  </button>
                  <button type="submit" className="btn-primary" disabled={loading}>
                    {loading ? 'Registering...' : 'Register'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default ContactModal;