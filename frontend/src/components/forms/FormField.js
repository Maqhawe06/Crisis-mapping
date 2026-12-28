import React, { useId } from 'react';
import './forms.css';

function FormField({
  id,
  label,
  labelIcon,
  visuallyHiddenLabel = false,
  required = false,
  autoComplete,
  error,
  helpText,
  wrapperClassName = 'form-group',
  wrapperStyle,
  className,
  type = 'text',
  'aria-describedby': ariaDescribedByProp,
  ...inputProps
}) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const errorId = `${inputId}-error`;
  const helpId = `${inputId}-help`;

  const describedByIds = [
    helpText ? helpId : null,
    error ? errorId : null,
    ariaDescribedByProp || null,
  ].filter(Boolean);

  return (
    <div className={wrapperClassName} style={wrapperStyle}>
      <label
        htmlFor={inputId}
        className={visuallyHiddenLabel ? 'sr-only' : undefined}
      >
        {labelIcon && (
          <span className="form-label-icon" aria-hidden="true">
            {labelIcon}
          </span>
        )}
        <span>{label}</span>
        {required && !visuallyHiddenLabel && (
          <span className="form-required-indicator" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <input
        id={inputId}
        type={type}
        className={className}
        required={required}
        aria-required={required ? 'true' : undefined}
        autoComplete={autoComplete}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedByIds.length > 0 ? describedByIds.join(' ') : undefined}
        {...inputProps}
      />
      {helpText && (
        <p id={helpId} className="form-field-help">
          {helpText}
        </p>
      )}
      {error && (
        <p id={errorId} className="form-field-error">
          {error}
        </p>
      )}
    </div>
  );
}

export default FormField;
