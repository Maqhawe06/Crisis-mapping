import React, { useId } from 'react';
import './forms.css';

function FormSelect({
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
  options,
  children,
  'aria-describedby': ariaDescribedByProp,
  ...selectProps
}) {
  const generatedId = useId();
  const selectId = id || generatedId;
  const errorId = `${selectId}-error`;
  const helpId = `${selectId}-help`;

  const describedByIds = [
    helpText ? helpId : null,
    error ? errorId : null,
    ariaDescribedByProp || null,
  ].filter(Boolean);

  return (
    <div className={wrapperClassName} style={wrapperStyle}>
      <label
        htmlFor={selectId}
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
      <select
        id={selectId}
        className={className}
        required={required}
        aria-required={required ? 'true' : undefined}
        autoComplete={autoComplete}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedByIds.length > 0 ? describedByIds.join(' ') : undefined}
        {...selectProps}
      >
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))
          : children}
      </select>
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

export default FormSelect;
