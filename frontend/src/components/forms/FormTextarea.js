import React, { useId } from 'react';
import './forms.css';

function FormTextarea({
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
  'aria-describedby': ariaDescribedByProp,
  ...textareaProps
}) {
  const generatedId = useId();
  const textareaId = id || generatedId;
  const errorId = `${textareaId}-error`;
  const helpId = `${textareaId}-help`;

  const describedByIds = [
    helpText ? helpId : null,
    error ? errorId : null,
    ariaDescribedByProp || null,
  ].filter(Boolean);

  return (
    <div className={wrapperClassName} style={wrapperStyle}>
      <label
        htmlFor={textareaId}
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
      <textarea
        id={textareaId}
        className={className}
        required={required}
        aria-required={required ? 'true' : undefined}
        autoComplete={autoComplete}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedByIds.length > 0 ? describedByIds.join(' ') : undefined}
        {...textareaProps}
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

export default FormTextarea;
