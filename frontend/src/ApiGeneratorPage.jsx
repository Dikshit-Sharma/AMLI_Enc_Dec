import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import JSZip from 'jszip';
import apiStandard from '../../docs/api-generator/api-standard.json';
import StructureEditor from './apiGenerator/StructureEditor';
import { generateApiFiles } from './apiGenerator/generateApi';
import { inferFromSamples } from './apiGenerator/inferFromJson';
import { buildOutputPreview } from './apiGenerator/previewOutput';
import {
  CIPHER_CONTENT_OPTIONS,
  STRUCTURE_SECTIONS,
  cipherLayoutForContent,
  cloneJson,
  countFields,
  createReferenceConfig,
  leafFieldPaths,
  cipherForRequestHeaderMode,
  envelopeForRequestHeaderMode,
  formatLabel,
  securityForRequestHeaderMode,
  toFolderName,
  toPackagePath,
  uid,
  validateConfig,
} from './apiGenerator/model';
import './ApiGenerator.css';

const STORAGE_KEY = 'api-generator-config-v2';

function asBooleanConfig(value) {
  return value === true || value === 'true';
}

function friendlyLabel(key) {
  return formatLabel(String(key).replace(/Api/g, 'API').replace(/MsgInfo/g, 'Message info').replace(/Dao/g, 'DAO'));
}

function optionLabel(option) {
  return typeof option === 'string' ? option : option.label;
}

function optionValue(option) {
  return typeof option === 'string' ? option : option.value;
}

const TABS = [
  {
    id: 'json',
    label: 'Paste samples',
    title: 'Start with example JSON',
    summary: 'Paste request and response examples. The generator reads field names, types, paths and envelope shapes from them.',
    tip: 'Use real-looking values. Do not paste secrets or live tokens; ciphertext values can be placeholder text.',
    needs: ['Encrypted and decrypted request examples', 'Encrypted and decrypted response examples', 'Backend examples if a backend is called'],
  },
  {
    id: 'identity',
    label: 'API identity',
    title: 'Name the API and its output location',
    summary: 'Set the endpoint, folder and package names. These values decide where the generated Java files are placed.',
    tip: 'Keep the folder lowercase with dashes. The API name becomes the Java class prefix.',
    needs: ['API name', 'Endpoint path', 'Jira reference', 'Base package'],
  },
  {
    id: 'security',
    label: 'Security',
    title: 'Choose how headers and keys work',
    summary: 'Select how the SOA header arrives and provide property placeholders for keys. No literal secrets are accepted.',
    tip: 'Use http-appid when HTTP carries only APPID. Use body-header when the header is inside the JSON body.',
    needs: ['Property placeholder names', 'Allowed APPID placeholder', 'Header arrival mode'],
  },
  {
    id: 'layouts',
    label: 'Envelopes',
    title: 'Decide what the AES string contains',
    summary: 'Configure each side separately: business payload only, payload with header, payload with msgInfo, or the full envelope.',
    tip: 'A blank payload path means the business payload is the root of the decrypted JSON.',
    needs: ['Cipher content for each side', 'Outer envelope paths', 'Paths inside the decrypted JSON'],
  },
  {
    id: 'structures',
    label: 'Fields',
    title: 'Review the editable field trees',
    summary: 'Check detected fields, types, validation rules and source kinds. Add, edit or remove anything that differs from the sample.',
    tip: 'Open each structure tab in order. Encrypted trees describe the visible JSON; decrypted trees describe plaintext after decryption.',
    needs: ['Correct Java types', 'Mandatory rules', 'Header, msgInfo and cipher source kinds'],
  },
  {
    id: 'mapping',
    label: 'Mapping',
    title: 'Connect inbound fields to backend fields',
    summary: 'Map each source path to the matching target path. Leave a target empty when a field should not be sent.',
    tip: 'Mappings can rename fields. Use the field trees from the previous step if a path is missing.',
    needs: ['Request mappings to backend', 'Response mappings back to API'],
  },
  {
    id: 'backend',
    label: 'Backend',
    title: 'Configure the downstream call',
    summary: 'Set backend placeholders and error descriptions. The generated service calls HttpUtils.makeHttpCall only.',
    tip: 'If there is no backend, turn the backend call off in this step.',
    needs: ['Backend URL placeholder', 'Backend key placeholder', 'Error descriptions'],
  },
  {
    id: 'database',
    label: 'DB & flow',
    title: 'Tune optional persistence and steps',
    summary: 'Enable DAO persistence only when needed, then confirm which flow steps the generated service should perform.',
    tip: 'Most APIs leave database persistence off. Keep validation, decryption, backend mapping and encryption on.',
    needs: ['DAO decision', 'Datasource placeholder if enabled', 'Flow confirmations'],
  },
  {
    id: 'review',
    label: 'Generate',
    title: 'Check the result and download',
    summary: 'Review validation, generate deterministic files, preview them and download the complete API folder as a ZIP.',
    tip: 'Download the config too, so the same inputs can be reviewed or regenerated later.',
    needs: ['No blocking validation errors', 'Generated file preview', 'ZIP download'],
  },
];

const CIPHER_SIDES = [
  { key: 'apiRequest', label: 'API request', description: 'JSON arriving from the consumer' },
  { key: 'apiResponse', label: 'API response', description: 'JSON returned to the consumer' },
  { key: 'backendRequest', label: 'Backend request', description: 'JSON sent to the backend', backend: true },
  { key: 'backendResponse', label: 'Backend response', description: 'JSON received from the backend', backend: true },
];

const CIPHER_CONTENT_LABELS = {
  'payload-only': 'Business payload only',
  'payload-and-header': 'Business payload + header',
  'payload-and-msg-info': 'Business payload + msgInfo',
  'payload-header-and-msg-info': 'Business payload + header + msgInfo',
  'full-envelope': 'Full decrypted envelope',
};

const PREVIEW_MODES = [
  { value: 'visible', label: 'Visible envelope' },
  { value: 'decrypted', label: 'Decrypted envelope' },
  { value: 'cipher', label: 'AES plaintext' },
];

const SAMPLE_FIELDS = [
  { key: 'encryptedRequest', label: 'Encrypted request', group: 'required', placeholder: '{\n  "request": { "payload": "CIPHERTEXT" }\n}' },
  { key: 'decryptedRequest', label: 'Decrypted request', group: 'required', placeholder: '{\n  "request": { "header": {}, "payload": {} }\n}' },
  { key: 'encryptedResponse', label: 'Encrypted response', group: 'required', placeholder: '{\n  "response": { "header": {}, "msgInfo": {}, "payload": "CIPHERTEXT" }\n}' },
  { key: 'decryptedResponse', label: 'Decrypted response', group: 'required', placeholder: '{\n  "response": { "header": {}, "msgInfo": {}, "payload": {} }\n}' },
  { key: 'backendDecryptedRequest', label: 'Backend decrypted request', group: 'backend', placeholder: '{\n  "request": { "header": {}, "payload": {} }\n}' },
  { key: 'backendDecryptedResponse', label: 'Backend decrypted response', group: 'backend', placeholder: '{\n  "response": { "payload": {} }\n}' },
  { key: 'backendEncryptedRequest', label: 'Backend encrypted request', group: 'backendEncrypted', placeholder: '{\n  "request": { "header": {}, "payload": "CIPHERTEXT" }\n}' },
  { key: 'backendEncryptedResponse', label: 'Backend encrypted response', group: 'backendEncrypted', placeholder: '{\n  "response": { "payload": "CIPHERTEXT" }\n}' },
];

function mergeConfig(defaults, saved) {
  if (!saved || typeof saved !== 'object') return defaults;
  const merged = { ...defaults, ...saved };
  ['basic', 'envelopes', 'cipher', 'security', 'backend', 'database', 'flow', 'structures', 'sampleJson', 'mappings'].forEach((key) => {
    merged[key] = { ...(defaults[key] || {}), ...(saved[key] || {}) };
  });
  ['apiRequest', 'apiResponse', 'backendRequest', 'backendResponse'].forEach((side) => {
    const savedSide = saved.cipher?.[side] || {};
    const content = savedSide.content || defaults.cipher?.[side]?.content || 'payload-only';
    const layout = cipherLayoutForContent(content, side.endsWith('Response') ? 'response' : 'request');
    merged.cipher[side] = {
      ...(defaults.cipher[side] || {}),
      payloadPath: layout.payloadPath,
      headerPath: layout.headerPath,
      msgInfoPath: layout.msgInfoPath,
      headerInCipher: layout.headerInCipher,
      msgInfoInCipher: layout.msgInfoInCipher,
      ...savedSide,
    };
  });
  return merged;
}

function loadConfig() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? mergeConfig(createReferenceConfig(), JSON.parse(raw)) : createReferenceConfig();
  } catch {
    return createReferenceConfig();
  }
}

function TextField({ label, value, onChange, placeholder = '', type = 'text', hint = '', badge = '', wide = false }) {
  return (
    <label className={`ag-field${wide ? ' wide' : ''}`}>
      <span className="ag-field-label">{label}{badge && <em>{badge}</em>}</span>
      <input type={type} value={value ?? ''} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      {hint && <small className="ag-field-hint">{hint}</small>}
    </label>
  );
}

function SelectField({ label, value, onChange, options, hint = '', badge = '' }) {
  return (
    <label className="ag-field">
      <span className="ag-field-label">{label}{badge && <em>{badge}</em>}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={optionValue(option)} value={optionValue(option)}>{optionLabel(option)}</option>)}
      </select>
      {hint && <small className="ag-field-hint">{hint}</small>}
    </label>
  );
}

function PathSelectField({ label, value, onChange, options }) {
  const paths = options.map((item) => item.path);
  return (
    <label className="ag-field">
      <span className="ag-field-label">{label}</span>
      <select value={value || ''} onChange={(event) => onChange(event.target.value)}>
        <option value="">Do not send</option>
        {value && !paths.includes(value) && <option value={value}>{value}</option>}
        {paths.map((path) => <option key={path} value={path}>{path}</option>)}
      </select>
      <small className="ag-field-hint">Choose blank to skip this field.</small>
    </label>
  );
}

function ToggleField({ label, checked, onChange, hint = '' }) {
  return (
    <label className="ag-toggle">
      <input type="checkbox" checked={!!checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
      {hint && <small className="ag-field-hint">{hint}</small>}
    </label>
  );
}

function downloadBlob(content, type, name) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function reIdFields(fields) {
  return fields.map((field) => ({
    ...field,
    id: uid(),
    children: field.children?.length ? reIdFields(field.children) : [],
  }));
}

export default function ApiGeneratorPage({ theme, toggleTheme }) {
  const [config, setConfig] = useState(loadConfig);
  const [activeTab, setActiveTab] = useState('json');
  const [activeStructure, setActiveStructure] = useState('apiRequestPayload');
  const [samples, setSamples] = useState(() => loadConfig().sampleJson || createReferenceConfig().sampleJson);
  const [detection, setDetection] = useState(null);
  const [headerModeChoice, setHeaderModeChoice] = useState('body-header');
  const [applyChoices, setApplyChoices] = useState({
    envelopes: true,
    header: true,
    request: true,
    response: true,
    backendRequest: true,
    backendResponse: true,
    encrypted: true,
    cipher: true,
    mappings: true,
  });
  const [errors, setErrors] = useState([]);
  const [generated, setGenerated] = useState(null);
  const [selectedFile, setSelectedFile] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileQuery, setFileQuery] = useState('');
  const [copiedFile, setCopiedFile] = useState('');
  const [previewSide, setPreviewSide] = useState('apiResponse');
  const [previewMode, setPreviewMode] = useState('visible');

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  }, [config]);

  const patchSection = (section, key, value) => setConfig((current) => ({
    ...current,
    [section]: { ...current[section], [key]: value },
  }));

  const patchCipher = (side, key, value) => setConfig((current) => ({
    ...current,
    cipher: {
      ...current.cipher,
      [side]: { ...(current.cipher?.[side] || {}), [key]: value },
    },
  }));

  const patchCipherContent = (side, content) => setConfig((current) => {
    const next = cloneJson(current);
    const root = side.endsWith('Response') ? 'response' : 'request';
    const layout = cipherLayoutForContent(content, root);
    next.cipher[side] = {
      ...(next.cipher?.[side] || {}),
      content,
      payloadPath: layout.payloadPath,
      headerPath: layout.headerPath,
      msgInfoPath: layout.msgInfoPath,
      headerInCipher: layout.headerInCipher,
      msgInfoInCipher: layout.msgInfoInCipher,
    };
    return next;
  });

  const setRequestHeaderMode = (mode) => setConfig((current) => {
    const next = cloneJson(current);
    next.security = securityForRequestHeaderMode(mode, next.security);
    next.envelopes = envelopeForRequestHeaderMode(mode, next.envelopes);
    next.cipher = {
      ...next.cipher,
      apiRequest: cipherForRequestHeaderMode(mode, next.cipher?.apiRequest),
    };
    return next;
  });

  const patchErrors = (value) => setConfig((current) => ({
    ...current,
    errors: typeof value === 'function' ? value(current.errors || []) : value,
  }));

  const patchStructure = (key, value) => setConfig((current) => ({
    ...current,
    structures: {
      ...current.structures,
      [key]: typeof value === 'function' ? value(current.structures[key] || []) : value,
    },
  }));

  const setSample = (key, value) => {
    setSamples((current) => ({ ...current, [key]: value }));
    setConfig((current) => ({ ...current, sampleJson: { ...current.sampleJson, [key]: value } }));
  };

  const patchMapping = (type, index, key, value) => setConfig((current) => ({
    ...current,
    mappings: {
      ...current.mappings,
      [type]: (current.mappings?.[type] || []).map((mapping, mappingIndex) => (
        mappingIndex === index ? { ...mapping, [key]: value } : mapping
      )),
    },
  }));

  const addMapping = (type) => setConfig((current) => ({
    ...current,
    mappings: {
      ...current.mappings,
      [type]: [...(current.mappings?.[type] || []), { id: uid(), source: '', target: '' }],
    },
  }));

  const removeMapping = (type, index) => setConfig((current) => ({
    ...current,
    mappings: {
      ...current.mappings,
      [type]: (current.mappings?.[type] || []).filter((_, mappingIndex) => mappingIndex !== index),
    },
  }));

  const analyzeSamples = () => {
    const result = inferFromSamples(samples);
    setDetection(result);
    setHeaderModeChoice(result.requestHeaderMode || 'body-header');
  };

  const applyDetection = () => {
    if (!detection) return;
    setConfig((current) => {
      const next = cloneJson(current);
      const envelopeSuggestions = Object.fromEntries(
        Object.entries(detection.suggestions.envelopes).filter(([, value]) => String(value || '').trim()),
      );
      if (applyChoices.envelopes) next.envelopes = { ...next.envelopes, ...envelopeSuggestions };
      if (applyChoices.cipher) {
        next.cipher = { ...next.cipher };
        Object.entries(detection.suggestions.cipher || {}).forEach(([side, layout]) => {
          next.cipher[side] = { ...(next.cipher[side] || {}), ...layout };
        });
      }
      if (applyChoices.header) {
        const suggestion = detection.suggestions.security;
        next.security = securityForRequestHeaderMode(headerModeChoice, { ...next.security, ...suggestion });
        next.envelopes = envelopeForRequestHeaderMode(headerModeChoice, {
          ...next.envelopes,
          ...detection.suggestions.envelopes,
        });
      }
      if (applyChoices.request) {
        next.structures.apiRequestPayload = reIdFields(detection.requestFields);
        if (detection.structures?.apiRequestEnvelope) next.structures.apiRequestEnvelope = reIdFields(detection.structures.apiRequestEnvelope);
      }
      if (applyChoices.response) {
        next.structures.apiResponsePayload = reIdFields(detection.responseFields);
        if (detection.structures?.apiResponseEnvelope) next.structures.apiResponseEnvelope = reIdFields(detection.structures.apiResponseEnvelope);
      }
      if (applyChoices.encrypted && detection.structures) {
        Object.entries(detection.structures).forEach(([key, fields]) => {
          if (key.includes('Encrypted')) next.structures[key] = reIdFields(fields);
        });
      }
      if (applyChoices.backendRequest) {
        next.structures.backendRequestPayload = reIdFields(detection.requestFields);
        if (detection.structures?.backendRequestEnvelope) next.structures.backendRequestEnvelope = reIdFields(detection.structures.backendRequestEnvelope);
      }
      if (applyChoices.backendResponse) {
        next.structures.backendResponsePayload = reIdFields(detection.responseFields);
        if (detection.structures?.backendResponseEnvelope) next.structures.backendResponseEnvelope = reIdFields(detection.structures.backendResponseEnvelope);
      }
      if (applyChoices.mappings) next.mappings = cloneJson(detection.mappings);
      next.sampleJson = cloneJson(samples);
      return next;
    });
    setErrors([]);
    setGenerated(null);
  };

  const visibleStructures = useMemo(() => STRUCTURE_SECTIONS.filter((section) => {
    if (!asBooleanConfig(config.backend.enabled) && section.key.startsWith('backend')) return false;
    if (section.key.includes('Plain') && asBooleanConfig(config.security.backendEncryption)) return false;
    if (!section.key.includes('Plain') && section.key.startsWith('backend') && !asBooleanConfig(config.security.backendEncryption)) return false;
    return true;
  }), [config.backend.enabled, config.security.backendEncryption]);

  const mappingOptions = useMemo(() => ({
    request: {
      sources: leafFieldPaths(config.structures.apiRequestEnvelope || config.structures.apiRequestPayload || []),
      targets: leafFieldPaths(config.structures.backendRequestEnvelope || config.structures.backendRequestPayload || []),
    },
    response: {
      sources: leafFieldPaths(config.structures.backendResponseEnvelope || config.structures.backendResponsePayload || []),
      targets: leafFieldPaths(config.structures.apiResponseEnvelope || config.structures.apiResponsePayload || []),
    },
  }), [config.structures.apiRequestEnvelope, config.structures.apiRequestPayload, config.structures.backendRequestEnvelope, config.structures.backendRequestPayload, config.structures.backendResponseEnvelope, config.structures.backendResponsePayload, config.structures.apiResponseEnvelope, config.structures.apiResponsePayload]);

  const currentStructure = visibleStructures.find((section) => section.key === activeStructure) || visibleStructures[0];
  const folderPath = `src/main/java/${toPackagePath(config.basic.basePackage)}/${toFolderName(config.basic.apiFolder || config.basic.apiName)}`;
  const fieldCount = Object.values(config.structures).reduce((total, fields) => total + countFields(fields || []), 0);
  const activeStepIndex = Math.max(0, TABS.findIndex((tab) => tab.id === activeTab));
  const activeStep = TABS[activeStepIndex];
  const previousStep = TABS[activeStepIndex - 1];
  const nextStep = TABS[activeStepIndex + 1];
  const liveErrors = useMemo(() => validateConfig(config), [config]);
  const outputPreview = useMemo(() => buildOutputPreview(config), [config]);

  const generateResult = useCallback(() => {
    const foundErrors = validateConfig(config);
    setErrors(foundErrors);
    if (foundErrors.length) {
      setGenerated(null);
      return;
    }
    try {
      const result = generateApiFiles(config);
      setGenerated(result);
      setSelectedFile((current) => (result.files[current] ? current : Object.keys(result.files)[0] || ''));
    } catch (error) {
      setErrors([error?.message || String(error)]);
      setGenerated(null);
    }
  }, [config]);

  const runGeneration = () => generateResult();

  useEffect(() => {
    if (activeTab !== 'review') return;
    generateResult();
  }, [activeTab, generateResult]);

  const copyGeneratedFile = async () => {
    if (!generated || !selectedFile) return;
    try {
      await navigator.clipboard.writeText(generated.files[selectedFile]);
      setCopiedFile(selectedFile);
    } catch {
      setCopiedFile('');
    }
  };

  const downloadZip = async () => {
    if (!generated) return;
    setBusy(true);
    try {
      const zip = new JSZip();
      Object.entries(generated.files).forEach(([path, content]) => zip.file(path, content));
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${toFolderName(config.basic.apiFolder || config.basic.apiName)}-api.zip`;
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  };

  const renderMappingPanel = (type, title, sourceLabel, targetLabel) => (
    <div className="ag-panel">
      <h3>{title}</h3>
      <p className="ag-note">Choose a source on the left and the matching target on the right. Use <b>Do not send</b> for fields that should be skipped.</p>
      {(config.mappings?.[type] || []).map((mapping, index) => (
        <div className="ag-field-map-row" key={mapping.id}>
          <PathSelectField
            label={sourceLabel}
            value={mapping.source}
            options={mappingOptions[type].sources}
            onChange={(value) => patchMapping(type, index, 'source', value)}
          />
          <PathSelectField
            label={targetLabel}
            value={mapping.target}
            options={mappingOptions[type].targets}
            onChange={(value) => patchMapping(type, index, 'target', value)}
          />
          <button type="button" className="ag-remove-button" onClick={() => removeMapping(type, index)}>Remove</button>
        </div>
      ))}
      <button type="button" className="ag-tool-button" onClick={() => addMapping(type)}>Add mapping</button>
    </div>
  );

  const renderMapping = () => (
    <div className="ag-panel-grid">
      {renderMappingPanel('request', 'Request to backend', 'Inbound source', 'Backend target')}
      {renderMappingPanel('response', 'Backend to response', 'Backend source', 'Response target')}
    </div>
  );

  const renderSampleGroup = (group, title, description, badge) => {
    const fields = SAMPLE_FIELDS.filter((field) => field.group === group);
    if (!fields.length) return null;
    return (
      <div className="ag-panel">
        <div className="ag-panel-heading">
          <div>
            <h3>{title}</h3>
            <p className="ag-note">{description}</p>
          </div>
          <span className="ag-badge">{badge}</span>
        </div>
        <div className="ag-json-grid">
          {fields.map((field) => (
            <label className="ag-json-field" key={field.key}>
              <span>{field.label}</span>
              <textarea value={samples[field.key] || ''} placeholder={field.placeholder} onChange={(event) => setSample(field.key, event.target.value)} spellCheck="false" />
              {detection?.errors[field.key] && <small className="ag-json-error">{detection.errors[field.key]}</small>}
            </label>
          ))}
        </div>
      </div>
    );
  };

  const renderJson = () => (
    <div className="ag-json-page">
      <div className="ag-callout">
        <strong>New here? Do this first.</strong>
        <ol>
          <li>Paste the four core samples below.</li>
          <li>Select <b>Analyze examples</b>.</li>
          <li>Review what was detected, choose what to apply, then continue.</li>
        </ol>
      </div>

      {renderSampleGroup('required', 'Core samples', 'These four examples are the main input. Encrypted samples show the outer JSON; decrypted samples show the real fields.', 'Required')}
      {asBooleanConfig(config.backend.enabled) && renderSampleGroup('backend', 'Backend plaintext samples', 'Add these when the API sends a request to a backend service.', 'If backend is on')}
      {asBooleanConfig(config.backend.enabled) && asBooleanConfig(config.security.backendEncryption) && renderSampleGroup('backendEncrypted', 'Backend encrypted samples', 'Add these when the backend also encrypts its request and response.', 'If backend AES is on')}

      <div className="ag-panel ag-analyze-panel">
        <div className="ag-panel-heading">
          <div>
            <h3>Analyze the examples</h3>
            <p className="ag-note">Nothing is changed until you press Apply. You can review and uncheck anything you do not want.</p>
          </div>
          {detection && <span className="ag-status-pill ready">Analysis ready</span>}
        </div>
        <button type="button" className="ag-primary-button" onClick={analyzeSamples}>Analyze examples</button>
      </div>

      {detection && (
        <>
          <div className="ag-status-banner">
            <strong>Analysis complete.</strong>
            <span>Review the detected envelopes and fields below, choose what to apply, then press the apply button.</span>
          </div>
          <div className="ag-detect-grid">
            <div className="ag-panel">
              <h3>Detected request envelope</h3>
              <ul className="ag-detect-list">
                <li><span>Root</span><code>{detection.requestEnvelope.root || 'not found'}</code></li>
                <li><span>Header path</span><code>{detection.requestEnvelope.headerPath || 'not found'}</code></li>
                <li><span>Payload path</span><code>{detection.requestEnvelope.payloadPath || 'not found'}</code></li>
                <li><span>Payload type</span><code>{detection.requestEnvelope.payloadType}</code></li>
                <li><span>Request header mode</span><code>{detection.requestHeaderMode}</code></li>
              </ul>
            </div>
            <div className="ag-panel">
              <h3>Detected response envelope</h3>
              <ul className="ag-detect-list">
                <li><span>Root</span><code>{detection.responseEnvelope.root || 'not found'}</code></li>
                <li><span>Header path</span><code>{detection.responseEnvelope.headerPath || 'not found'}</code></li>
                <li><span>Message info path</span><code>{detection.responseEnvelope.msgInfoPath || 'not found'}</code></li>
                <li><span>Payload path</span><code>{detection.responseEnvelope.payloadPath || 'not found'}</code></li>
              </ul>
            </div>
            <div className="ag-panel">
              <h3>Detected backend envelope</h3>
              <ul className="ag-detect-list">
                <li><span>Request root</span><code>{detection.backendEncryptedRequestEnvelope.root || detection.backendDecryptedRequestEnvelope.root || 'not found'}</code></li>
                <li><span>Request payload path</span><code>{detection.suggestions.envelopes.backendRequestDecryptedPayloadPath || 'not found'}</code></li>
                <li><span>Response root</span><code>{detection.backendEncryptedResponseEnvelope.root || detection.backendDecryptedResponseEnvelope.root || 'not found'}</code></li>
                <li><span>Response payload path</span><code>{detection.suggestions.envelopes.backendResponseDecryptedPayloadPath || 'not found'}</code></li>
                <li><span>Backend request fields</span><code>{detection.structures.backendRequestEnvelope.length}</code></li>
              </ul>
            </div>
            <div className="ag-panel">
              <h3>Extracted fields</h3>
              <div className="ag-detect-chips">
                <strong>Request</strong>
                {detection.requestFields.map((field) => <code key={field.id}>{field.sourcePath} : {field.javaType}</code>)}
                <strong>Response</strong>
                {detection.responseFields.map((field) => <code key={field.id}>{field.sourcePath} : {field.javaType}</code>)}
              </div>
            </div>
            <div className="ag-panel ag-apply-panel">
              <h3>Choose what to apply</h3>
              <p className="ag-note">All detected items are selected by default. Uncheck anything you want to keep as it was.</p>
              <div className="ag-field-grid">
                <SelectField
                  label="Request header mode"
                  value={headerModeChoice}
                  onChange={setHeaderModeChoice}
                  hint="http-appid: HTTP carries only APPID. body-header: header is in the JSON body."
                  options={[
                    { value: 'http-appid', label: 'HTTP APPID + header inside decrypted payload' },
                    { value: 'body-header', label: 'Plain header inside the JSON body' },
                  ]}
                />
              </div>
              <div className="ag-choice-list">
                <ToggleField label="Envelope names and paths" checked={applyChoices.envelopes} onChange={(value) => setApplyChoices((current) => ({ ...current, envelopes: value }))} />
                <ToggleField label="Cipher content and paths" checked={applyChoices.cipher} onChange={(value) => setApplyChoices((current) => ({ ...current, cipher: value }))} />
                <ToggleField label="Encrypted envelope structures" checked={applyChoices.encrypted} onChange={(value) => setApplyChoices((current) => ({ ...current, encrypted: value }))} />
                <ToggleField label="Header mode and path" checked={applyChoices.header} onChange={(value) => setApplyChoices((current) => ({ ...current, header: value }))} />
                <ToggleField label="Inbound request fields" checked={applyChoices.request} onChange={(value) => setApplyChoices((current) => ({ ...current, request: value }))} />
                <ToggleField label="Outbound response fields" checked={applyChoices.response} onChange={(value) => setApplyChoices((current) => ({ ...current, response: value }))} />
                <ToggleField label="Reuse request fields for backend request" checked={applyChoices.backendRequest} onChange={(value) => setApplyChoices((current) => ({ ...current, backendRequest: value }))} />
                <ToggleField label="Reuse response fields for backend response" checked={applyChoices.backendResponse} onChange={(value) => setApplyChoices((current) => ({ ...current, backendResponse: value }))} />
                <ToggleField label="Create editable field mappings" checked={applyChoices.mappings} onChange={(value) => setApplyChoices((current) => ({ ...current, mappings: value }))} />
              </div>
              <div className="ag-actions">
                <button type="button" className="ag-primary-button" onClick={applyDetection}>Apply selected items</button>
                <span className="ag-inline-status">You can change everything later.</span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );

  const renderIdentity = () => (
    <div className="ag-panel-grid">
      <div className="ag-panel">
        <div className="ag-panel-heading">
          <div>
            <h3>API details</h3>
            <p className="ag-note">These values appear in the controller, Swagger documentation and output folder path.</p>
          </div>
          <span className="ag-badge">Required</span>
        </div>
        <div className="ag-field-grid">
          <TextField label="API name" badge="Required" value={config.basic.apiName} onChange={(value) => patchSection('basic', 'apiName', value)} hint="Used as the Java class prefix." />
          <TextField label="Jira reference" badge="Required" value={config.basic.jira} onChange={(value) => patchSection('basic', 'jira', value)} />
          <TextField label="Endpoint" badge="Required" value={config.basic.endpoint} onChange={(value) => patchSection('basic', 'endpoint', value)} placeholder="/ume/example" hint="Must start with /." />
          <SelectField label="HTTP method" value={config.basic.httpMethod} onChange={(value) => patchSection('basic', 'httpMethod', value)} options={['POST', 'PUT', 'PATCH', 'GET', 'DELETE']} />
          <TextField label="Consumer" value={config.basic.consumer} onChange={(value) => patchSection('basic', 'consumer', value)} />
          <TextField label="API folder" value={config.basic.apiFolder} onChange={(value) => patchSection('basic', 'apiFolder', value)} hint="Output folder name, usually lowercase with dashes." />
          <TextField label="Base package" badge="Required" value={config.basic.basePackage} onChange={(value) => patchSection('basic', 'basePackage', value)} hint="Root Java package for generated files." />
          <TextField label="Shared utility package" badge="Required" value={config.basic.commonPackage} onChange={(value) => patchSection('basic', 'commonPackage', value)} hint="Package containing beans, utilities and constants." />
          <TextField label="Service bean" value={config.basic.serviceBean} onChange={(value) => patchSection('basic', 'serviceBean', value)} />
        </div>
        <TextField label="Description" value={config.basic.description} onChange={(value) => patchSection('basic', 'description', value)} placeholder="Short API purpose for Swagger" wide hint="One sentence is enough." />
      </div>
      <div className="ag-panel">
        <div className="ag-panel-heading">
          <div>
            <h3>Envelope names and paths</h3>
            <p className="ag-note">Use the JSON names from your samples. Blank values are allowed where a field does not exist.</p>
          </div>
          <span className="ag-badge">Review</span>
        </div>
        <div className="ag-field-grid">
          {Object.keys(config.envelopes).map((key) => (key.endsWith('InPayload')
            ? <SelectField label={friendlyLabel(key)} key={key} value={config.envelopes[key] === true || config.envelopes[key] === 'true' ? 'Yes' : 'No'} onChange={(value) => patchSection('envelopes', key, value === 'Yes')} options={['Yes', 'No']} />
            : <TextField label={friendlyLabel(key)} key={key} value={config.envelopes[key]} onChange={(value) => patchSection('envelopes', key, value)} />))}
        </div>
      </div>
    </div>
  );

  const renderSecurity = () => (
    <div className="ag-panel-grid">
      <div className="ag-panel">
        <div className="ag-panel-heading">
          <div>
            <h3>AES/GCM keys</h3>
            <p className="ag-note">Use property placeholders, never literal key values.</p>
          </div>
          <span className="ag-badge">Always on for API</span>
        </div>
        <div className="ag-field-grid">
          <TextField label="Algorithm" value={config.security.algorithm} onChange={() => {}} hint="Fixed by the shared encryption utility." />
          <TextField label="API key placeholder" badge="Required" value={config.security.apiKeyPlaceholder} onChange={(value) => patchSection('security', 'apiKeyPlaceholder', value)} placeholder="${property.name}" hint="Example: ${underwriteme.api.key}" />
          <TextField label="Backend key placeholder" value={config.security.backendKeyPlaceholder} onChange={(value) => patchSection('security', 'backendKeyPlaceholder', value)} placeholder="${property.name}" hint="Needed only when backend encryption is on." />
          <SelectField
            label="Backend encryption"
            value={config.security.backendEncryption ? 'Yes' : 'No'}
            onChange={(value) => patchSection('security', 'backendEncryption', value === 'Yes')}
            options={['Yes', 'No']}
            hint="Turn on when the downstream service also encrypts its JSON."
          />
        </div>
        <p className="ag-note">API-side inbound decryption and outbound encryption are always enabled. Literal secrets are rejected by validation.</p>
      </div>
      <div className="ag-panel">
        <div className="ag-panel-heading">
          <div>
            <h3>Header arrival and validation</h3>
            <p className="ag-note">Choose where the SOA header comes from before the service validates APPID.</p>
          </div>
          <span className="ag-badge">Required choice</span>
        </div>
        <div className="ag-field-grid">
          <SelectField
            label="Request header mode"
            value={config.security.requestHeaderMode}
            onChange={setRequestHeaderMode}
            options={[
              { value: 'http-appid', label: 'HTTP APPID + header inside decrypted payload' },
              { value: 'body-header', label: 'Plain header inside the JSON body' },
            ]}
            hint="Changing this updates related envelope and cipher paths automatically."
          />
          <TextField label="Allowed app IDs placeholder" badge="Required" value={config.security.allowedAppIdsPlaceholder} onChange={(value) => patchSection('security', 'allowedAppIdsPlaceholder', value)} placeholder="${property.name}" />
          {config.security.requestHeaderMode === 'http-appid' && <TextField label="APPID header name" value={config.security.appIdHeaderName} onChange={(value) => patchSection('security', 'appIdHeaderName', value)} hint="HTTP header name containing only the APPID." />}
          <TextField label="Max request size" value={config.security.maxRequestSize} onChange={(value) => patchSection('security', 'maxRequestSize', value)} />
        </div>
        <p className="ag-note">{config.security.requestHeaderMode === 'http-appid'
          ? 'HTTP headers contain only APPID. FormatUtility.headerValidation matches APPID with decrypted request header soaAppId; soaCorrelationId is read from the decrypted request.'
          : 'No HTTP headers are read. The plain request header is validated inline and soaCorrelationId is echoed from that header, matching call event.'}</p>
        <div className="ag-toggle-row">
          <ToggleField label="VAPT header field validation" checked={config.security.headerFieldValidation} onChange={(value) => patchSection('security', 'headerFieldValidation', value)} />
          <ToggleField label="Request size validation" checked={config.security.requestSizeValidation} onChange={(value) => patchSection('security', 'requestSizeValidation', value)} />
        </div>
      </div>
    </div>
  );

  const renderLayouts = () => (
    <div className="ag-layout-page">
      <div className="ag-callout compact">
        <strong>Read this once.</strong>
        <p>Each side is independent. First choose what the encrypted string contains, then say where each part appears in the visible JSON.</p>
      </div>
      <div className="ag-panel-grid">
        {CIPHER_SIDES.filter((side) => !side.backend || asBooleanConfig(config.backend.enabled)).map((side) => {
          const layout = config.cipher?.[side.key] || {};
          return (
            <div className="ag-panel" key={side.key}>
              <div className="ag-panel-heading">
                <div>
                  <h3>{side.label}</h3>
                  <p className="ag-note">{side.description}</p>
                </div>
                <span className="ag-badge">{side.backend ? 'Backend' : 'API'}</span>
              </div>
              <SelectField
                label="What does the AES string contain?"
                value={layout.content || 'payload-only'}
                onChange={(value) => patchCipherContent(side.key, value)}
                options={CIPHER_CONTENT_OPTIONS.map((option) => ({ value: option, label: CIPHER_CONTENT_LABELS[option] }))}
                hint="This is the plaintext JSON that gets encrypted into the cipher string."
              />
              <div className="ag-subsection">
                <h4>Where header and message info appear</h4>
                <div className="ag-toggle-grid">
                  <ToggleField label="Header inside encrypted string" checked={asBooleanConfig(layout.headerInCipher)} onChange={(value) => patchCipher(side.key, 'headerInCipher', value)} />
                  <ToggleField label="Header outside encrypted string" checked={asBooleanConfig(layout.headerOutsideCipher)} onChange={(value) => patchCipher(side.key, 'headerOutsideCipher', value)} />
                  <ToggleField label="Message info inside encrypted string" checked={asBooleanConfig(layout.msgInfoInCipher)} onChange={(value) => patchCipher(side.key, 'msgInfoInCipher', value)} />
                  <ToggleField label="Message info outside encrypted string" checked={asBooleanConfig(layout.msgInfoOutsideCipher)} onChange={(value) => patchCipher(side.key, 'msgInfoOutsideCipher', value)} />
                </div>
                <p className="ag-note">Turn on both to place the same field inside the cipher and in the visible envelope.</p>
              </div>
              <div className="ag-subsection">
                <h4>Paths inside the encrypted string</h4>
                <div className="ag-field-grid">
                  <TextField label="Payload path" value={layout.payloadPath} onChange={(value) => patchCipher(side.key, 'payloadPath', value)} placeholder="/payload" hint="Blank means the payload is the root." />
                  <TextField label="Header path" value={layout.headerPath} onChange={(value) => patchCipher(side.key, 'headerPath', value)} placeholder="/header" />
                  <TextField label="Message info path" value={layout.msgInfoPath} onChange={(value) => patchCipher(side.key, 'msgInfoPath', value)} placeholder="/msgInfo" />
                </div>
              </div>
              <div className="ag-subsection">
                <h4>Paths in the visible JSON</h4>
                <div className="ag-field-grid">
                  <TextField label="Cipher field path" value={layout.encryptedCipherPath} onChange={(value) => patchCipher(side.key, 'encryptedCipherPath', value)} placeholder="/request/payload" hint="Where the encrypted string is placed." />
                  <TextField label="Header field path" value={layout.encryptedHeaderPath} onChange={(value) => patchCipher(side.key, 'encryptedHeaderPath', value)} placeholder="/request/header" />
                  <TextField label="Message info field path" value={layout.encryptedMsgInfoPath} onChange={(value) => patchCipher(side.key, 'encryptedMsgInfoPath', value)} placeholder="/response/msgInfo" />
                  <TextField label="Decrypted payload path" value={layout.decryptedPayloadPath} onChange={(value) => patchCipher(side.key, 'decryptedPayloadPath', value)} placeholder="/response/payload" hint="Where the generator reads business fields after decryption." />
                  <TextField label="Decrypted header path" value={layout.decryptedHeaderPath} onChange={(value) => patchCipher(side.key, 'decryptedHeaderPath', value)} placeholder="/response/header" />
                  <TextField label="Decrypted message info path" value={layout.decryptedMsgInfoPath} onChange={(value) => patchCipher(side.key, 'decryptedMsgInfoPath', value)} placeholder="/response/msgInfo" />
                </div>
              </div>
              <p className="ag-note">Outside placement writes the assembled value at the visible path. The field-tree editor controls ordinary JSON fields.</p>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderBackend = () => (
    <div className="ag-panel-grid">
      <div className="ag-panel">
        <h3>Backend call</h3>
        <div className="ag-toggle-row">
          <ToggleField label="Backend call enabled" checked={config.backend.enabled} onChange={(value) => patchSection('backend', 'enabled', value)} />
        </div>
        <div className="ag-field-grid">
          <TextField label="URL placeholder" value={config.backend.urlPlaceholder} onChange={(value) => patchSection('backend', 'urlPlaceholder', value)} placeholder="${property.name}" />
          <TextField label="API key placeholder" value={config.backend.apiKeyPlaceholder} onChange={(value) => patchSection('backend', 'apiKeyPlaceholder', value)} placeholder="${property.name}" />
          <TextField label="Timeout placeholder" value={config.backend.timeoutPlaceholder} onChange={(value) => patchSection('backend', 'timeoutPlaceholder', value)} placeholder="${property.name:10000}" />
          <TextField label="Content type" value={config.backend.contentType} onChange={(value) => patchSection('backend', 'contentType', value)} />
          <TextField label="Correlation header" value={config.backend.correlationHeader} onChange={(value) => patchSection('backend', 'correlationHeader', value)} />
          <TextField label="Success codes" value={config.backend.successCodes.join(',')} onChange={(value) => patchSection('backend', 'successCodes', value.split(',').map((item) => item.trim()).filter(Boolean))} />
        </div>
        <p className="ag-note">Backend calls are generated through HttpUtils.makeHttpCall only.</p>
      </div>
      <div className="ag-panel">
        <h3>Error mappings</h3>
        {(config.errors || []).map((item, index) => (
          <div className="ag-mapping-row" key={`${item.status}-${index}`}>
            <TextField label="Status" type="number" value={item.status} onChange={(value) => {
              const next = cloneJson(config.errors);
              next[index].status = Number(value);
              patchErrors(next);
            }} />
            <TextField label="Code" value={item.code} onChange={(value) => {
              const next = cloneJson(config.errors);
              next[index].code = value;
              patchErrors(next);
            }} />
            <TextField label="Description" value={item.description} onChange={(value) => {
              const next = cloneJson(config.errors);
              next[index].description = value;
              patchErrors(next);
            }} />
            <button type="button" className="se-danger" onClick={() => patchErrors(config.errors.filter((_, i) => i !== index))}>Remove</button>
          </div>
        ))}
        <button type="button" className="ag-tool-button" onClick={() => patchErrors([...(config.errors || []), { status: 400, code: '400', description: '' }])}>Add mapping</button>
      </div>
    </div>
  );

  const renderDatabase = () => (
    <div className="ag-panel-grid">
      <div className="ag-panel">
        <h3>Database</h3>
        <div className="ag-toggle-row">
          <ToggleField label="DAO / DAOImpl enabled" checked={config.database.enabled} onChange={(value) => patchSection('database', 'enabled', value)} />
        </div>
        <div className="ag-field-grid">
          <TextField label="Datasource placeholder" value={config.database.datasourcePlaceholder} onChange={(value) => patchSection('database', 'datasourcePlaceholder', value)} placeholder="${property.name}" />
          <TextField label="Schema" value={config.database.schema} onChange={(value) => patchSection('database', 'schema', value)} />
          <TextField label="Procedure" value={config.database.procedure} onChange={(value) => patchSection('database', 'procedure', value)} />
          <TextField label="No record code" value={config.database.noRecordCode} onChange={(value) => patchSection('database', 'noRecordCode', value)} />
        </div>
      </div>
      <div className="ag-panel">
        <h3>Execution flow</h3>
        {Object.keys(config.flow).map((key) => (
          <ToggleField key={key} label={formatLabel(key)} checked={config.flow[key]} onChange={(value) => patchSection('flow', key, value)} />
        ))}
      </div>
    </div>
  );

  const renderStructures = () => (
    <div className="ag-structure-page">
      <div className="ag-callout compact">
        <strong>How to use these tabs.</strong>
        <p>Open each tab from left to right. Encrypted trees are the JSON users see. Decrypted trees are the plaintext JSON after decryption. Business trees contain only the fields you map and validate.</p>
      </div>
      <div className="ag-structure-tabs">
        {visibleStructures.map((section) => (
          <button
            type="button"
            key={section.key}
            className={currentStructure?.key === section.key ? 'active' : ''}
            onClick={() => setActiveStructure(section.key)}
          >
            {section.label}
          </button>
        ))}
      </div>
      {currentStructure && (
        <StructureEditor
          title={currentStructure.label}
          hint={currentStructure.hint}
          fields={config.structures[currentStructure.key] || []}
          onChange={(value) => patchStructure(currentStructure.key, value)}
          showSourceKind={currentStructure.key.includes('Encrypted')}
        />
      )}
      <div className="ag-coverage-grid">
        {apiStandard.formSections.map((section) => (
          <div className="ag-coverage-card" key={section}>
            <h3>{formatLabel(section)}</h3>
            <code>{section}</code>
          </div>
        ))}
      </div>
    </div>
  );

  const renderReview = () => {
    const previewSideData = outputPreview.sides.find((side) => side.key === previewSide) || outputPreview.sides[0];
    const previewJson = previewSideData?.[previewMode] || {};
    const fileEntries = generated
      ? Object.entries(generated.files).filter(([path]) => path.toLowerCase().includes(fileQuery.trim().toLowerCase()))
      : [];
    return (
      <div className="ag-review">
      <div className="ag-panel">
        <div className="ag-panel-heading">
          <div>
            <h3>Before you generate</h3>
            <p className="ag-note">This checklist updates automatically as you complete the form.</p>
          </div>
          <span className="ag-badge">{liveErrors.length ? 'Needs attention' : 'Ready'}</span>
        </div>
        <div className="ag-checklist">
          <div className={detection ? 'done' : ''}><span>{detection ? '✓' : '1'}</span><strong>Examples analyzed</strong><small>{detection ? 'Detected structure available' : 'Go to step 1 and analyze examples'}</small></div>
          <div className={config.basic.apiName && config.basic.endpoint ? 'done' : ''}><span>{config.basic.apiName && config.basic.endpoint ? '✓' : '2'}</span><strong>Identity complete</strong><small>{config.basic.apiName || 'API name missing'}</small></div>
          <div className={liveErrors.length ? '' : 'done'}><span>{liveErrors.length ? '!' : '✓'}</span><strong>Required values valid</strong><small>{liveErrors.length ? `${liveErrors.length} issue(s) to fix` : 'No blocking issues'}</small></div>
          <div className={generated ? 'done' : ''}><span>{generated ? '✓' : '4'}</span><strong>Files generated</strong><small>{generated ? `${Object.keys(generated.files).length} files ready` : 'Generate to preview files'}</small></div>
        </div>
      </div>
      <div className="ag-panel">
        <h3>Validation details</h3>
        {errors.length ? (
          <ul className="ag-error-list">
            {errors.map((error, index) => <li key={`${error}-${index}`}>{error}</li>)}
          </ul>
        ) : <p className="ag-ok">No blocking validation errors.</p>}
        <div className="ag-actions">
          <button type="button" className="ag-primary-button" onClick={runGeneration}>Generate files</button>
          <button type="button" className="ag-tool-button" onClick={() => downloadBlob(JSON.stringify(config, null, 2), 'application/json', 'api-generator-config.json')}>Download config</button>
          <button type="button" className="ag-tool-button" onClick={() => {
            const reference = createReferenceConfig();
            setConfig(reference);
            setSamples(reference.sampleJson);
            setDetection(null);
            setGenerated(null);
            setErrors([]);
          }}>Load reference</button>
        </div>
      </div>
      <div className="ag-panel">
        <div className="ag-panel-heading">
          <div>
            <h3>JSON output shapes</h3>
            <p className="ag-note">Live preview of the envelope and AES plaintext. Cipher values are placeholders.</p>
          </div>
          <span className="ag-badge">Live</span>
        </div>
        <div className="ag-preview-controls">
          <SelectField label="Side" value={previewSide} onChange={setPreviewSide} options={outputPreview.sides.map((side) => ({ value: side.key, label: side.label }))} />
          <SelectField label="View" value={previewMode} onChange={setPreviewMode} options={PREVIEW_MODES} />
        </div>
        <pre className="ag-code-preview ag-json-preview">{JSON.stringify(previewJson, null, 2)}</pre>
      </div>
      {generated && (
        <div className="ag-generated-grid">
          <div className="ag-panel">
            <div className="ag-panel-heading">
              <div>
                <h3>Files</h3>
                <p className="ag-note">{Object.keys(generated.files).length} files ready to download.</p>
              </div>
              <span className="ag-badge">Preview</span>
            </div>
            <TextField label="Filter files" value={fileQuery} onChange={setFileQuery} placeholder="ServiceImpl.java" />
            <div className="ag-file-list">
              {fileEntries.map(([path]) => (
                <button type="button" key={path} className={selectedFile === path ? 'active' : ''} onClick={() => setSelectedFile(path)}>{path}</button>
              ))}
            </div>
            <button type="button" className="ag-primary-button" disabled={busy} onClick={downloadZip}>
              {busy ? 'Preparing...' : 'Download API folder'}
            </button>
          </div>
          <div className="ag-panel">
            <div className="ag-code-heading">
              <h3>{selectedFile}</h3>
              <button type="button" className="ag-tool-button" onClick={copyGeneratedFile}>{copiedFile === selectedFile ? 'Copied' : 'Copy file'}</button>
            </div>
            <pre className="ag-code-preview">{generated.files[selectedFile]}</pre>
          </div>
        </div>
      )}
      <div className="ag-panel">
        <h3>Output summary</h3>
        <div className="ag-summary-grid">
          <div><strong>{folderPath}/</strong><span>Root folder</span></div>
          <div><strong>{fieldCount}</strong><span>Configured fields</span></div>
          <div><strong>{generated ? Object.keys(generated.files).length : '0'}</strong><span>Generated files</span></div>
          <div><strong>{config.security.algorithm}</strong><span>Encryption</span></div>
        </div>
      </div>
    </div>
    );
  };

  const renderTab = () => {
    if (activeTab === 'json') return renderJson();
    if (activeTab === 'mapping') return renderMapping();
    if (activeTab === 'identity') return renderIdentity();
    if (activeTab === 'security') return renderSecurity();
    if (activeTab === 'layouts') return renderLayouts();
    if (activeTab === 'backend') return renderBackend();
    if (activeTab === 'database') return renderDatabase();
    if (activeTab === 'structures') return renderStructures();
    return renderReview();
  };

  return (
    <div className="container api-generator-page">
      <div className="card ag-shell">
        <header className="ag-topbar">
          <div className="ag-breadcrumb">
            <Link to="/" className="back-link">Home</Link>
            <span>/</span>
            <strong>API Generator</strong>
          </div>
          <div className="ag-actions">
            <Link to="/api-details" className="ag-tool-button">API Details</Link>
            <button type="button" className="ag-tool-button" onClick={toggleTheme}>{theme === 'light' ? 'Dark' : 'Light'}</button>
          </div>
        </header>

        <section className="ag-hero">
          <div className="ag-hero-copy">
            <div className="ag-eyebrow">Guided API generator · no AI calls</div>
            <h1>Build an API folder in 9 clear steps</h1>
            <p>
              Start with sample JSON, review what the generator detects, adjust only what differs,
              then download a complete Java API folder. Each step explains what to enter and why.
            </p>
            <div className="ag-hero-chips">
              <span>{config.basic.apiName || 'New API'}</span>
              <span>{config.basic.jira}</span>
              <span>{config.basic.httpMethod} {config.basic.endpoint}</span>
              <span>{config.security.algorithm}</span>
            </div>
          </div>
          <div className="ag-phase-card">
            <span>Current step</span>
            <strong>{activeStepIndex + 1} / {TABS.length}</strong>
            <p>{activeStep.label}</p>
            <div className="ag-phase-metrics">
              <div><strong>{fieldCount}</strong><span>Fields</span></div>
              <div><strong>{config.backend.enabled ? 'On' : 'Off'}</strong><span>Backend</span></div>
            </div>
            <div className="ag-phase-path">{folderPath}/</div>
          </div>
        </section>

        <nav className="ag-stepper" aria-label="API generator steps">
          {TABS.map((tab, index) => (
            <button
              type="button"
              key={tab.id}
              className={`${activeTab === tab.id ? 'active' : ''} ${index < activeStepIndex ? 'complete' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <span className="ag-step-number">{index < activeStepIndex ? '✓' : index + 1}</span>
              <span className="ag-step-copy"><strong>{tab.label}</strong><small>Step {index + 1}</small></span>
            </button>
          ))}
        </nav>

        <section className="ag-step-intro" key={activeStep.id}>
          <div className="ag-step-intro-main">
            <span>Step {activeStepIndex + 1} of {TABS.length}</span>
            <h2>{activeStep.title}</h2>
            <p>{activeStep.summary}</p>
          </div>
          <aside className="ag-step-help">
            <strong>What you need</strong>
            <ul>{activeStep.needs.map((item) => <li key={item}>{item}</li>)}</ul>
            <p>{activeStep.tip}</p>
          </aside>
        </section>

        <section className="ag-tab-content">{renderTab()}</section>

        <div className="ag-step-nav">
          <button type="button" className="ag-tool-button" disabled={!previousStep} onClick={() => previousStep && setActiveTab(previousStep.id)}>← Back</button>
          <span>Progress saves automatically in this browser.</span>
          {nextStep ? (
            <button type="button" className="ag-primary-button" onClick={() => setActiveTab(nextStep.id)}>Next: {nextStep.label} →</button>
          ) : (
            <span className="ag-status-pill ready">Final step</span>
          )}
        </div>

        <footer className="ag-footer">
          <span>Generated files are deterministic and open for developer review; shared utilities are never copied.</span>
          <span>Canonical standard: docs/api-generator/api-standard.json</span>
        </footer>
      </div>
    </div>
  );
}
