import React from 'react';
import { ENVELOPE_SOURCE_KINDS, FIELD_TYPES, createField, isComplexType, removeFieldTree, updateFieldTree } from './model';

function moveField(fields, id, direction) {
  const index = fields.findIndex((field) => field.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= fields.length) return fields;
  const next = [...fields];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function TextField({ label, value, onChange, placeholder = '' }) {
  return (
    <label className="se-input">
      <span>{label}</span>
      <input type="text" value={value || ''} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export default function StructureEditor({ title, hint, fields, onChange, showSourcePath = true, showSourceKind = false }) {
  const patchField = (id, patch) => onChange((current) => updateFieldTree(current, id, (field) => ({ ...field, ...patch })));

  const addChild = (id) => onChange((current) => updateFieldTree(current, id, (field) => ({
    ...field,
    children: [...(field.children || []), createField({ name: 'childField' })],
  })));

  const remove = (id) => onChange((current) => removeFieldTree(current, id));

  const shift = (id, direction) => onChange((current) => moveField(current, id, direction));

  return (
    <div className="se-block">
      <div className="se-head">
        <div>
          <h3>{title}</h3>
          {hint && <p>{hint}</p>}
        </div>
        <button type="button" className="ag-tool-button" onClick={() => onChange((current) => [...current, createField()])}>
          Add field
        </button>
      </div>
      {!fields.length && <div className="se-empty">No fields configured yet. Press Add field to create one.</div>}
      <div className="se-fields">
        {fields.map((field, index) => (
          <div className="se-field" key={field.id}>
            <div className="se-field-bar">
              <strong>{field.name || 'unnamed'}</strong>
              <div className="se-field-actions">
                <button type="button" onClick={() => shift(field.id, -1)} disabled={index === 0}>Up</button>
                <button type="button" onClick={() => shift(field.id, 1)} disabled={index === fields.length - 1}>Down</button>
                {isComplexType(field.javaType) && (
                  <button type="button" onClick={() => addChild(field.id)}>Add child</button>
                )}
                <button type="button" className="se-danger" onClick={() => remove(field.id)}>Remove</button>
              </div>
            </div>
            <div className="se-field-section">
              <span className="se-section-label">Field basics</span>
              <div className="se-grid">
                <TextField label="Name" value={field.name} onChange={(name) => patchField(field.id, { name })} placeholder="fieldName" />
                <label className="se-input">
                  <span>Java type</span>
                  <select
                    value={field.javaType}
                    onChange={(event) => {
                      const javaType = event.target.value;
                      const children = isComplexType(javaType) && !(field.children || []).length
                        ? [createField({ name: 'childField' })]
                        : field.children;
                      patchField(field.id, { javaType, children });
                    }}
                  >
                    {FIELD_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                </label>
                {showSourceKind && (
                  <label className="se-input">
                    <span>Source kind</span>
                    <select value={field.sourceKind || ''} onChange={(event) => patchField(field.id, { sourceKind: event.target.value })}>
                      {ENVELOPE_SOURCE_KINDS.map((kind) => <option key={kind || 'default'} value={kind}>{kind || 'Default'}</option>)}
                    </select>
                  </label>
                )}
                <label className="se-check">
                  <input type="checkbox" checked={!!field.mandatory} onChange={(event) => patchField(field.id, { mandatory: event.target.checked })} />
                  <span>Mandatory</span>
                </label>
                {showSourcePath && (
                  <TextField
                    label="Source path"
                    value={field.sourcePath}
                    onChange={(sourcePath) => patchField(field.id, { sourcePath })}
                    placeholder="/status or header.soaCorrelationId"
                  />
                )}
                {field.javaType === 'Custom' && (
                  <TextField label="Custom Java type" value={field.customType} onChange={(customType) => patchField(field.id, { customType })} placeholder="com.company.Type" />
                )}
                {field.javaType === 'Enum' && (
                  <TextField label="Allowed values" value={field.enumValues} onChange={(enumValues) => patchField(field.id, { enumValues })} placeholder="A,B,C" />
                )}
              </div>
            </div>
            <details className="se-more">
              <summary>Validation and examples (optional)</summary>
              <div className="se-grid">
                <TextField label="Description" value={field.description} onChange={(description) => patchField(field.id, { description })} placeholder="Swagger description" />
                <TextField label="Example" value={field.example} onChange={(example) => patchField(field.id, { example })} placeholder="Example value" />
                <TextField label="Default" value={field.defaultValue} onChange={(defaultValue) => patchField(field.id, { defaultValue })} placeholder="Default value" />
                <TextField label="Min length" value={field.minLength} onChange={(minLength) => patchField(field.id, { minLength })} placeholder="0" />
                <TextField label="Max length" value={field.maxLength} onChange={(maxLength) => patchField(field.id, { maxLength })} placeholder="100" />
                <TextField label="Pattern" value={field.pattern} onChange={(pattern) => patchField(field.id, { pattern })} placeholder="^[A-Z]+$" />
                <TextField label="Min value" value={field.min} onChange={(min) => patchField(field.id, { min })} placeholder="1" />
                <TextField label="Max value" value={field.max} onChange={(max) => patchField(field.id, { max })} placeholder="999" />
              </div>
            </details>
            {isComplexType(field.javaType) && (
              <div className="se-children">
                <StructureEditor
                  title="Child fields"
                  hint={field.javaType === 'List<Object>' ? 'Each array item uses these fields.' : ''}
                  fields={field.children || []}
                  onChange={(updater) => patchField(field.id, { children: typeof updater === 'function' ? updater(field.children || []) : updater })}
                  showSourcePath={showSourcePath}
                  showSourceKind={showSourceKind}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
