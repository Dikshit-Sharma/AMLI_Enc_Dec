const TYPE_EXAMPLES = {
  String: 'string',
  Integer: 0,
  Long: 0,
  Double: 0,
  BigDecimal: 0,
  Boolean: true,
  LocalDate: '2026-01-01',
  LocalDateTime: '2026-01-01T10:00:00',
  Date: '2026-01-01T10:00:00Z',
  Enum: 'VALUE',
  Object: {},
  'List<String>': ['string'],
  'List<Integer>': [0],
  'List<Long>': [0],
  'List<Object>': [{}],
  HttpInfo: { code: 0, response: 'string' },
  Custom: 'string',
};

const PREVIEW_SIDES = [
  { key: 'apiRequest', label: 'API request', encryptedKey: 'apiRequestEncryptedEnvelope', decryptedKey: 'apiRequestEnvelope', payloadKey: 'apiRequestPayload' },
  { key: 'apiResponse', label: 'API response', encryptedKey: 'apiResponseEncryptedEnvelope', decryptedKey: 'apiResponseEnvelope', payloadKey: 'apiResponsePayload' },
  { key: 'backendRequest', label: 'Backend request', encryptedKey: 'backendRequestEncryptedEnvelope', decryptedKey: 'backendRequestEnvelope', payloadKey: 'backendRequestPayload' },
  { key: 'backendResponse', label: 'Backend response', encryptedKey: 'backendResponseEncryptedEnvelope', decryptedKey: 'backendResponseEnvelope', payloadKey: 'backendResponsePayload' },
];

function asBoolean(value) {
  return value === true || value === 'true';
}

function isObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function parseExample(field) {
  const raw = String(field?.example ?? field?.defaultValue ?? '').trim();
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function sourceKindFor(field) {
  if (field.sourceKind) return field.sourceKind;
  const name = String(field.name || '').toLowerCase();
  if (field.javaType === 'Header' || name.includes('header')) return 'header';
  if (field.javaType === 'MessageInfo' || name.includes('msginfo') || name === 'statusinfo') return 'msgInfo';
  if (field.javaType === 'String' && /cipher|token|encrypt/.test(name)) return 'cipher';
  return 'decrypted';
}

function headerPlaceholder(field, side) {
  if (field?.children?.length) return shapeFromFields(field.children, side);
  return side.startsWith('backend')
    ? { correlationId: 'string' }
    : { soaCorrelationId: 'string', soaAppId: 'string' };
}

function msgInfoPlaceholder(field) {
  if (field?.children?.length) return shapeFromFields(field.children, 'apiResponse');
  return { msgCode: 'string', status: 'string', msgDescription: 'string' };
}

function fieldPlaceholder(field, side) {
  const kind = sourceKindFor(field);
  if (kind === 'header') return headerPlaceholder(field, side);
  if (kind === 'msgInfo') return msgInfoPlaceholder(field);
  if (kind === 'cipher') return '<ENCRYPTED>';
  const example = parseExample(field);
  if (example !== undefined) return example;
  if (field.children?.length) return shapeFromFields(field.children, side);
  const javaType = field.javaType || 'String';
  if (javaType === 'Header') return headerPlaceholder(field, side);
  if (javaType === 'MessageInfo') return msgInfoPlaceholder(field);
  if (javaType.startsWith('List<')) return [TYPE_EXAMPLES[javaType] || 'string'];
  return TYPE_EXAMPLES[javaType] ?? 'string';
}

function shapeFromFields(fields, side) {
  return (fields || []).reduce((result, field) => {
    if (!field?.name) return result;
    result[field.name] = fieldPlaceholder(field, side);
    return result;
  }, {});
}

function setAtPath(root, path, value) {
  if (!String(path || '').trim()) return isObject(root) && isObject(value) ? { ...root, ...value } : value;
  const parts = String(path).replace(/^\/+/, '').split('/').filter(Boolean);
  if (!parts.length) return isObject(root) && isObject(value) ? { ...root, ...value } : value;
  const result = isObject(root) ? { ...root } : {};
  let cursor = result;
  parts.slice(0, -1).forEach((part) => {
    if (!isObject(cursor[part])) cursor[part] = {};
    cursor = cursor[part];
  });
  cursor[parts[parts.length - 1]] = value;
  return result;
}

function cipherPlainShape(config, side) {
  const cipher = config.cipher?.[side.key] || {};
  const payload = shapeFromFields(config.structures?.[side.payloadKey] || [], side.key);
  const headerInside = cipher.headerInCipher === undefined ? String(cipher.content || '').includes('header') : asBoolean(cipher.headerInCipher);
  const msgInfoInside = cipher.msgInfoInCipher === undefined ? String(cipher.content || '').includes('msg-info') : asBoolean(cipher.msgInfoInCipher);
  let result = cipher.payloadPath ? setAtPath({}, cipher.payloadPath, payload) : payload;
  if (headerInside && cipher.headerPath) result = setAtPath(result, cipher.headerPath, headerPlaceholder(null, side.key));
  if (msgInfoInside && cipher.msgInfoPath) result = setAtPath(result, cipher.msgInfoPath, msgInfoPlaceholder(null));
  return result;
}

export function buildOutputPreview(config) {
  return {
    sides: PREVIEW_SIDES.map((side) => ({
      key: side.key,
      label: side.label,
      visible: shapeFromFields(config.structures?.[side.encryptedKey] || [], side.key),
      decrypted: shapeFromFields(config.structures?.[side.decryptedKey] || [], side.key),
      cipher: cipherPlainShape(config, side),
    })),
  };
}
