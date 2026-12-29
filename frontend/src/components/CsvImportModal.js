import React, { useState, useRef } from 'react';
import {
  FiUpload,
  FiX,
  FiCheckCircle,
  FiAlertTriangle,
  FiDownload,
  FiRefreshCw,
  FiChevronDown,
  FiChevronUp,
} from 'react-icons/fi';
import './CsvImportModal.css';

const MAX_FILE_BYTES = 2 * 1024 * 1024;

const DEFAULT_FIELDS = [
  { key: 'title', label: 'Title', required: true },
  { key: 'category', label: 'Category', required: true },
  { key: 'severity', label: 'Severity', required: true },
  { key: 'latitude', label: 'Latitude', required: true },
  { key: 'longitude', label: 'Longitude', required: true },
  { key: 'location_name', label: 'Location Name', required: true },
  { key: 'reported_by', label: 'Reported By', required: true },
  { key: 'description', label: 'Description', required: false },
  { key: 'status', label: 'Status', required: false },
  { key: 'reporter_type', label: 'Reporter Type', required: false },
  { key: 'reporter_organization', label: 'Reporter Organization', required: false },
  { key: 'reporter_contact', label: 'Reporter Contact', required: false },
  { key: 'reporter_email', label: 'Reporter Email', required: false },
  { key: 'affected_people', label: 'Affected People', required: false },
  { key: 'affected_women', label: 'Affected Women', required: false },
  { key: 'affected_children', label: 'Affected Children', required: false },
  { key: 'affected_elderly', label: 'Affected Elderly', required: false },
  { key: 'affected_disabilities', label: 'Affected PWD', required: false },
  { key: 'estimated_damage', label: 'Estimated Damage', required: false },
];

function CsvImportModal({ isOpen, onClose, onImported, role = 'eoc' }) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [mapping, setMapping] = useState({});
  const [dryRunResult, setDryRunResult] = useState(null);
  const [commitResult, setCommitResult] = useState(null);
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  if (!isOpen) return null;

  const resetState = () => {
    setSelectedFile(null);
    setMapping({});
    setDryRunResult(null);
    setCommitResult(null);
    setShowOptionalFields(false);
    setError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    if (loading || committing) return;
    resetState();
    onClose();
  };

  const runDryRun = async (file, nextMapping = null) => {
    setLoading(true);
    setError('');
    setCommitResult(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('dry_run', 'true');
      if (nextMapping && Object.keys(nextMapping).length > 0) {
        formData.append('column_mapping', JSON.stringify(nextMapping));
      }

      const response = await fetch('/api/incidents/import/csv', {
        method: 'POST',
        headers: { 'x-role': role || 'eoc' },
        body: formData,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || `Failed to analyze CSV (${response.status})`);
        setDryRunResult(null);
        return;
      }

      setDryRunResult(data);
      setMapping(data.applied_mapping || data.suggested_mapping || {});
    } catch (err) {
      console.error('CSV dry-run error:', err);
      setError('Unable to analyze CSV file. Please verify the backend server is running.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_FILE_BYTES) {
      setError('File exceeds the 2 MB maximum CSV size limit. Please split the file into smaller batches.');
      setSelectedFile(null);
      setDryRunResult(null);
      return;
    }

    setSelectedFile(file);
    runDryRun(file);
  };

  const handleMappingChange = (fieldKey, headerName) => {
    const nextMapping = { ...mapping };
    if (headerName) {
      nextMapping[fieldKey] = headerName;
    } else {
      delete nextMapping[fieldKey];
    }
    setMapping(nextMapping);
    if (selectedFile) {
      runDryRun(selectedFile, nextMapping);
    }
  };

  const handleCommitImport = async () => {
    if (!selectedFile || !dryRunResult || dryRunResult.valid_rows === 0) return;

    setCommitting(true);
    setError('');

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('dry_run', 'false');
      formData.append('column_mapping', JSON.stringify(mapping));

      const response = await fetch('/api/incidents/import/csv', {
        method: 'POST',
        headers: { 'x-role': role || 'eoc' },
        body: formData,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || `Failed to import CSV (${response.status})`);
        return;
      }

      setCommitResult(data);
      if (onImported) {
        await onImported(data);
      }
    } catch (err) {
      console.error('CSV commit error:', err);
      setError('Failed to import CSV incidents. Please try again.');
    } finally {
      setCommitting(false);
    }
  };

  const handleDownloadErrorReport = (errorsList) => {
    if (!Array.isArray(errorsList) || errorsList.length === 0) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['Row Number', 'Field', 'Error Message'].map(esc).join(','),
      ...errorsList.flatMap((rowErr) =>
        (rowErr.errors || []).map((errItem) =>
          [rowErr.row, errItem.field, errItem.message].map(esc).join(',')
        )
      ),
    ];

    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv; charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `csv_import_errors_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  };

  const fields = dryRunResult?.fields || DEFAULT_FIELDS;
  const requiredFields = fields.filter((f) => f.required);
  const optionalFields = fields.filter((f) => !f.required);
  const mappedOptionalCount = optionalFields.filter((f) => Boolean(mapping[f.key])).length;
  const headers = dryRunResult?.headers || [];
  const activeErrors = commitResult ? commitResult.errors : (dryRunResult?.errors || []);

  return (
    <div className="csv-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="csv-import-modal-title">
      <div className="csv-modal">
        <div className="csv-modal-header">
          <div>
            <h2 id="csv-import-modal-title">Import Incidents from CSV</h2>
            <p className="csv-modal-subtitle">
              Upload a CSV file (up to 2 MB and 2,000 rows), map headers to incident fields, and validate before importing.
            </p>
          </div>
          <button type="button" className="csv-modal-close" onClick={handleClose} aria-label="Close modal">
            <FiX />
          </button>
        </div>

        <div className="csv-modal-body">
          {/* Step 1: File Selection */}
          <div className="csv-step-card">
            <div className="csv-step-header">
              <span className="csv-step-badge">1</span>
              <h3>Select CSV File</h3>
            </div>
            <div className="csv-upload-row">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="csv-file-input"
                aria-label="Select CSV file"
              />
              {selectedFile && (
                <span className="csv-file-meta">
                  {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                </span>
              )}
              {dryRunResult?.hxl_row_detected && (
                <span className="csv-hxl-badge">UN OCHA HXL Tags Detected</span>
              )}
            </div>
          </div>

          {error && (
            <div className="csv-error-banner" role="alert">
              <FiAlertTriangle />
              <span>{error}</span>
            </div>
          )}

          {loading && (
            <div className="csv-loading-banner">
              <FiRefreshCw className="spin" /> Analyzing CSV headers and validating rows...
            </div>
          )}

          {/* Commit Success Summary */}
          {commitResult && (
            <div className="csv-success-banner">
              <div className="csv-success-main">
                <FiCheckCircle />
                <div>
                  <strong>
                    Import complete: {commitResult.imported_count} incident(s) imported
                  </strong>
                  {commitResult.skipped_count > 0 && (
                    <span> • {commitResult.skipped_count} invalid row(s) skipped</span>
                  )}
                </div>
              </div>
              {commitResult.errors && commitResult.errors.length > 0 && (
                <button
                  type="button"
                  className="csv-btn-secondary"
                  onClick={() => handleDownloadErrorReport(commitResult.errors)}
                >
                  <FiDownload /> Download Skipped Rows CSV
                </button>
              )}
            </div>
          )}

          {/* Step 2: Column Mapping */}
          {dryRunResult && !commitResult && (
            <div className="csv-step-card">
              <div className="csv-step-header csv-step-header-between">
                <div className="csv-step-title-group">
                  <span className="csv-step-badge">2</span>
                  <h3>Map CSV Columns to Incident Fields</h3>
                </div>
                <button
                  type="button"
                  className="csv-btn-link"
                  onClick={() => selectedFile && runDryRun(selectedFile, mapping)}
                  disabled={loading}
                >
                  <FiRefreshCw /> Re-validate
                </button>
              </div>

              <div className="csv-mapping-grid">
                {requiredFields.map((field) => (
                  <div key={field.key} className="csv-mapping-item">
                    <label htmlFor={`map-${field.key}`}>
                      {field.label} <span className="csv-required-star">*</span>
                    </label>
                    <select
                      id={`map-${field.key}`}
                      value={mapping[field.key] || ''}
                      onChange={(e) => handleMappingChange(field.key, e.target.value)}
                      className={!mapping[field.key] ? 'unmapped' : ''}
                    >
                      <option value="">-- Not mapped --</option>
                      {headers.map((header) => (
                        <option key={header} value={header}>
                          {header}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <button
                type="button"
                className="csv-optional-toggle"
                onClick={() => setShowOptionalFields((prev) => !prev)}
              >
                {showOptionalFields ? <FiChevronUp /> : <FiChevronDown />}
                {showOptionalFields ? 'Hide' : 'Show'} Optional Fields ({mappedOptionalCount}/{optionalFields.length} mapped)
              </button>

              {showOptionalFields && (
                <div className="csv-mapping-grid optional-grid">
                  {optionalFields.map((field) => (
                    <div key={field.key} className="csv-mapping-item">
                      <label htmlFor={`map-${field.key}`}>{field.label}</label>
                      <select
                        id={`map-${field.key}`}
                        value={mapping[field.key] || ''}
                        onChange={(e) => handleMappingChange(field.key, e.target.value)}
                      >
                        <option value="">-- Not mapped --</option>
                        {headers.map((header) => (
                          <option key={header} value={header}>
                            {header}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Step 3: Validation Preview */}
          {dryRunResult && !commitResult && (
            <div className="csv-step-card">
              <div className="csv-step-header csv-step-header-between">
                <div className="csv-step-title-group">
                  <span className="csv-step-badge">3</span>
                  <h3>Validation Preview</h3>
                </div>
                {activeErrors.length > 0 && (
                  <button
                    type="button"
                    className="csv-btn-secondary"
                    onClick={() => handleDownloadErrorReport(activeErrors)}
                  >
                    <FiDownload /> Download Errors ({activeErrors.length})
                  </button>
                )}
              </div>

              <div className="csv-summary-pills">
                <span className="csv-pill total">Total Rows: {dryRunResult.total_rows}</span>
                <span className="csv-pill valid">Valid: {dryRunResult.valid_rows}</span>
                <span className="csv-pill invalid">Invalid: {dryRunResult.invalid_rows}</span>
              </div>

              <div className="csv-preview-table-wrap">
                <table className="csv-preview-table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Status</th>
                      <th>Title</th>
                      <th>Category</th>
                      <th>Severity</th>
                      <th>Location</th>
                      <th>Coordinates</th>
                      <th>Reported By</th>
                      <th>Validation Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(dryRunResult.preview || []).map((item) => (
                      <tr key={item.row} className={item.valid ? 'row-valid' : 'row-invalid'}>
                        <td>{item.row}</td>
                        <td>
                          <span className={`csv-status-pill ${item.valid ? 'valid' : 'invalid'}`}>
                            {item.valid ? 'Valid' : 'Invalid'}
                          </span>
                        </td>
                        <td>{item.incident.title || '—'}</td>
                        <td>{item.incident.category || '—'}</td>
                        <td>{item.incident.severity || '—'}</td>
                        <td>{item.incident.location_name || '—'}</td>
                        <td>
                          {item.incident.latitude !== null && item.incident.longitude !== null
                            ? `${item.incident.latitude}, ${item.incident.longitude}`
                            : '—'}
                        </td>
                        <td>{item.incident.reported_by || '—'}</td>
                        <td>
                          {item.valid ? (
                            <span className="csv-ok-text">Ready to import</span>
                          ) : (
                            <ul className="csv-row-errors">
                              {item.errors.map((errItem, idx) => (
                                <li key={`${item.row}-${errItem.field}-${idx}`}>
                                  <strong>{errItem.field}:</strong> {errItem.message}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {dryRunResult.total_rows > 50 && (
                <p className="csv-preview-note">
                  Showing first 50 of {dryRunResult.total_rows} rows. All rows are validated before import.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="csv-modal-footer">
          <button type="button" className="csv-btn-secondary" onClick={handleClose} disabled={committing}>
            {commitResult ? 'Close' : 'Cancel'}
          </button>
          {commitResult ? (
            <button type="button" className="csv-btn-primary" onClick={resetState}>
              <FiUpload /> Import Another CSV
            </button>
          ) : (
            <button
              type="button"
              className="csv-btn-primary"
              onClick={handleCommitImport}
              disabled={!dryRunResult || dryRunResult.valid_rows === 0 || loading || committing}
            >
              <FiUpload />{' '}
              {committing
                ? 'Importing...'
                : `Import ${dryRunResult?.valid_rows || 0} Valid Incident${dryRunResult?.valid_rows === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default CsvImportModal;
