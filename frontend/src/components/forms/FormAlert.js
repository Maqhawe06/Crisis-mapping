import React from 'react';
import './forms.css';

function FormAlert({ message, children, className = 'error-message form-alert' }) {
  const content = message || children || null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      className={content ? className : 'form-alert-empty'}
    >
      {content}
    </div>
  );
}

export default FormAlert;
