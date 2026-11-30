import { cipherLayoutForContent, createField, createFieldMappings } from './model.js';

const HEADER_KEYS = ['header', 'soaheader', 'requestheader', 'soaheaders'];
const PAYLOAD_KEYS = ['payload', 'body', 'data', 'requestbody', 'responsebody'];
const MSG_KEYS = ['msginfo', 'messageinfo', 'statusinfo'];
const SHARED_BEAN_TYPES = new Set(['Header', 'MessageInfo', 'HttpInfo']);

function normalizeKey(value) {
  return String(value || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

function escapePointerSegment(value) {
  return String(value).replace(/~/g, '~0').replace(/\//g, '~1');
}

function atPath(value, path) {
  if (!path) return value;
  if (!path.startsWith('/')) return atPath(value, `/${path}`);
  let current = value;
  const segments = path.slice(1).split('/');
  for (const segment of segments) {
    const key = segment.replace(/~1/g, '/').replace(/~0/g, '~');
    if (current === null || typeof current !== 'object' || !(key in current)) return undefined;
    current = current[key];
  }
  return current;
}

function lastSegment(path) {
  const cleaned = String(path || '').replace(/^\//, '');
  if (!cleaned) return '';
  return cleaned.split('/').pop().replace(/~1/g, '/').replace(/~0/g, '~');
}

function findKeyPath(value, keys, maxDepth = 5) {
  const wanted = new Set(keys.map(normalizeKey));
  const walk = (node, path, depth) => {
    if (!node || typeof node !== 'object' || Array.isArray(node) || depth > maxDepth) return '';
    for (const [key, child] of Object.entries(node)) {
      const candidate = `${path}/${escapePointerSegment(key)}`;
      if (wanted.has(normalizeKey(key))) return candidate;
      const nested = walk(child, candidate, depth + 1);
      if (nested) return nested;
    }
    return '';
  };
  return walk(value, '', 0);
}

function inferType(value, key) {
  const normalized = normalizeKey(key);
  if (HEADER_KEYS.includes(normalized)) return 'Header';
  if (MSG_KEYS.includes(normalized)) return 'MessageInfo';
  if (value === null || value === undefined) return 'String';
  if (Array.isArray(value)) {
    if (!value.length) return 'List<String>';
    const first = value.find((item) => item !== null && item !== undefined) || value[0];
    if (first && typeof first === 'object' && !Array.isArray(first)) return 'List<Object>';
    if (typeof first === 'number') return Number.isInteger(first) ? 'List<Long>' : 'List<String>';
    return 'List<String>';
  }
  if (typeof value === 'object') return 'Object';
  if (typeof value === 'boolean') return 'Boolean';
  if (typeof value === 'number') return Number.isInteger(value) ? 'Integer' : 'BigDecimal';
  return 'String';
}

function exampleValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function inferFields(value, prefix = '', markSources = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value).map(([key, child]) => {
    const path = `${prefix}/${escapePointerSegment(key)}`;
    const javaType = inferType(child, key);
    const children = javaType === 'Object' || SHARED_BEAN_TYPES.has(javaType) ? inferFields(child, path, markSources)
      : javaType === 'List<Object>' ? inferFields(child[0] || {}, `${path}/0`, markSources) : [];
    const sourceKind = !markSources ? ''
      : javaType === 'Header' ? 'header'
        : javaType === 'MessageInfo' ? 'msgInfo'
          : javaType === 'String' && /payload|cipher|encrypt/.test(normalizeKey(key)) ? 'cipher' : '';
    return createField({
      name: key,
      javaType,
      mandatory: true,
      description: `${key} detected from sample JSON`,
      example: exampleValue(child),
      sourcePath: path,
      sourceKind,
      children,
    });
  });
}

function cipherSuggestion(decryptedEnvelope, encryptedEnvelope, role) {
  const headerInside = !!decryptedEnvelope.headerInPayload;
  const msgInside = !!decryptedEnvelope.msgInfoInPayload;
  const content = headerInside && msgInside ? 'payload-header-and-msg-info'
    : headerInside ? 'payload-and-header'
      : msgInside ? 'payload-and-msg-info' : 'payload-only';
  const root = decryptedEnvelope.root || encryptedEnvelope.root || role;
  const layout = cipherLayoutForContent(content, root);
  const headerOutside = role === 'response'
    ? !!(encryptedEnvelope.headerPath || encryptedEnvelope.plainHeaderPath || decryptedEnvelope.plainHeaderPath)
    : !!(encryptedEnvelope.headerPath || encryptedEnvelope.plainHeaderPath || decryptedEnvelope.headerSource === 'request-body' || decryptedEnvelope.headerSource === 'both');
  const msgInfoOutside = !!(encryptedEnvelope.msgInfoPath || (!decryptedEnvelope.msgInfoInPayload && decryptedEnvelope.msgInfoPath));
  return {
    ...layout,
    headerInCipher: headerInside,
    msgInfoInCipher: msgInside,
    headerOutsideCipher: headerOutside,
    msgInfoOutsideCipher: msgInfoOutside,
    encryptedCipherPath: encryptedEnvelope.payloadPath || layout.encryptedCipherPath || '',
    encryptedHeaderPath: encryptedEnvelope.plainHeaderPath || encryptedEnvelope.headerPath || '',
    encryptedMsgInfoPath: encryptedEnvelope.msgInfoPath || '',
    decryptedPayloadPath: decryptedEnvelope.bodyPath || layout.decryptedPayloadPath || '',
    decryptedHeaderPath: headerInside
      ? `${decryptedEnvelope.bodyPath}${decryptedEnvelope.headerInPayload}`
      : decryptedEnvelope.plainHeaderPath || decryptedEnvelope.headerPath || '',
    decryptedMsgInfoPath: msgInside
      ? `${decryptedEnvelope.bodyPath}${decryptedEnvelope.msgInfoInPayload}`
      : decryptedEnvelope.msgInfoPath || '',
  };
}

function detectEnvelope(value, role) {
  if (!value || typeof value !== 'object') {
    return {
      available: false,
      role,
      root: '',
      headerPath: '',
      payloadPath: '',
      bodyPath: '',
      msgInfoPath: '',
      headerInPayload: '',
      msgInfoInPayload: '',
      plainHeaderPath: '',
      headerSource: 'http-only',
      payloadType: 'String',
      payloadKeys: [],
    };
  }
  const root = Object.keys(value)[0] || '';
  const headerPath = findKeyPath(value, HEADER_KEYS);
  const payloadPath = findKeyPath(value, PAYLOAD_KEYS);
  const msgInfoPath = findKeyPath(value, MSG_KEYS);
  const payloadValue = atPath(value, payloadPath);
  const payloadIsObject = payloadValue && typeof payloadValue === 'object' && !Array.isArray(payloadValue);
  const body = payloadIsObject ? payloadValue : value;
  const bodyPath = payloadIsObject ? payloadPath : '';
  const headerInPayload = payloadIsObject ? findKeyPath(body, HEADER_KEYS) : headerPath;
  const msgInfoInPayload = payloadIsObject ? findKeyPath(body, MSG_KEYS) : msgInfoPath;
  const plainHeaderPath = payloadIsObject && headerPath && !headerPath.startsWith(`${bodyPath}/`) ? headerPath : '';
  let headerSource = 'http-only';
  if (plainHeaderPath && headerInPayload) headerSource = 'both';
  else if (plainHeaderPath) headerSource = 'request-body';
  else if (headerInPayload) headerSource = 'payload-header';
  return {
    available: true,
    role,
    root,
    headerPath,
    payloadPath,
    bodyPath,
    msgInfoPath,
    headerInPayload,
    msgInfoInPayload,
    plainHeaderPath,
    headerSource,
    payloadType: inferType(payloadValue, 'payload'),
    payloadKeys: body && typeof body === 'object' ? Object.keys(body) : [],
  };
}

export function parseSample(text) {
  try {
    const value = JSON.parse(text);
    return { value, error: '' };
  } catch (error) {
    return { value: null, error: error.message || 'Invalid JSON' };
  }
}

export function inferFromSamples(samples) {
  const parsed = {
    encryptedRequest: parseSample(samples.encryptedRequest || ''),
    decryptedRequest: parseSample(samples.decryptedRequest || ''),
    encryptedResponse: parseSample(samples.encryptedResponse || ''),
    decryptedResponse: parseSample(samples.decryptedResponse || ''),
    backendEncryptedRequest: parseSample(samples.backendEncryptedRequest || ''),
    backendDecryptedRequest: parseSample(samples.backendDecryptedRequest || ''),
    backendEncryptedResponse: parseSample(samples.backendEncryptedResponse || ''),
    backendDecryptedResponse: parseSample(samples.backendDecryptedResponse || ''),
  };
  const requestEnvelope = detectEnvelope(parsed.encryptedRequest.value, 'request');
  const responseEnvelope = detectEnvelope(parsed.encryptedResponse.value, 'response');
  const decryptedRequestEnvelope = detectEnvelope(parsed.decryptedRequest.value, 'request');
  const decryptedResponseEnvelope = detectEnvelope(parsed.decryptedResponse.value, 'response');
  const backendEncryptedRequestEnvelope = detectEnvelope(parsed.backendEncryptedRequest.value, 'request');
  const backendDecryptedRequestEnvelope = detectEnvelope(parsed.backendDecryptedRequest.value, 'request');
  const backendEncryptedResponseEnvelope = detectEnvelope(parsed.backendEncryptedResponse.value, 'response');
  const backendDecryptedResponseEnvelope = detectEnvelope(parsed.backendDecryptedResponse.value, 'response');
  const requestBody = atPath(parsed.decryptedRequest.value, decryptedRequestEnvelope.bodyPath);
  const responseBody = atPath(parsed.decryptedResponse.value, decryptedResponseEnvelope.bodyPath);
  let requestFields = inferFields(requestBody || parsed.decryptedRequest.value);
  const responseFields = inferFields(responseBody || parsed.decryptedResponse.value);
  const decryptedHeaderInPayloadPath = decryptedRequestEnvelope.headerInPayload
    ? `${decryptedRequestEnvelope.bodyPath}${decryptedRequestEnvelope.headerInPayload}`
    : '';
  const decryptedRequestHeaderPath = decryptedHeaderInPayloadPath || decryptedRequestEnvelope.plainHeaderPath || '';
  const headerSource = requestEnvelope.plainHeaderPath
    ? 'request-body'
    : decryptedRequestHeaderPath ? 'payload-header' : 'http-only';
  const requestHeaderMode = requestEnvelope.plainHeaderPath ? 'body-header' : decryptedRequestHeaderPath ? 'http-appid' : 'body-header';
  if (decryptedHeaderInPayloadPath && !requestFields.some((field) => field.javaType === 'Header')) {
    requestFields = [
      createField({
        name: lastSegment(decryptedRequestEnvelope.headerInPayload),
        javaType: 'Header',
        mandatory: true,
        description: 'SOA header detected in decrypted request payload',
        sourcePath: decryptedRequestEnvelope.headerInPayload,
        children: inferFields(atPath(requestBody, decryptedRequestEnvelope.headerInPayload)),
      }),
      ...requestFields,
    ];
  }
  const headerPath = decryptedRequestHeaderPath || '/header';
  const apiRequestEncryptedEnvelope = inferFields(parsed.encryptedRequest.value, '', true);
  const apiRequestEnvelope = inferFields(parsed.decryptedRequest.value);
  const apiResponseEnvelope = inferFields(parsed.decryptedResponse.value);
  const apiResponseEncryptedEnvelope = inferFields(parsed.encryptedResponse.value, '', true);
  const backendRequestEncryptedEnvelope = inferFields(parsed.backendEncryptedRequest.value, '', true);
  const backendRequestEnvelope = inferFields(parsed.backendDecryptedRequest.value);
  const backendResponseEncryptedEnvelope = inferFields(parsed.backendEncryptedResponse.value, '', true);
  const backendResponseEnvelope = inferFields(parsed.backendDecryptedResponse.value);
  const requestMappings = backendRequestEnvelope.length
    ? createFieldMappings(apiRequestEnvelope, backendRequestEnvelope)
    : createFieldMappings(apiRequestEnvelope, [createField({ name: 'payload', javaType: 'Object', children: requestFields })]);
  const responseMappings = backendResponseEnvelope.length
    ? createFieldMappings(backendResponseEnvelope, apiResponseEnvelope)
    : createFieldMappings([createField({ name: 'payload', javaType: 'Object', children: responseFields })], apiResponseEnvelope);
  const decryptedFullPath = (envelope, path) => {
    if (!path) return '';
    if (envelope.headerInPayload && path === envelope.headerInPayload) return `${envelope.bodyPath}${path}`;
    if (envelope.msgInfoInPayload && path === envelope.msgInfoInPayload) return `${envelope.bodyPath}${path}`;
    return path;
  };

  return {
    errors: Object.fromEntries(Object.entries(parsed).filter(([, item]) => item.error).map(([key, item]) => [key, item.error])),
    parsed,
    requestEnvelope,
    responseEnvelope,
    decryptedRequestEnvelope,
    decryptedResponseEnvelope,
    backendEncryptedRequestEnvelope,
    backendDecryptedRequestEnvelope,
    backendEncryptedResponseEnvelope,
    backendDecryptedResponseEnvelope,
    requestFields,
    responseFields,
    structures: {
      apiRequestEncryptedEnvelope,
      apiRequestEnvelope,
      apiResponseEnvelope,
      apiResponseEncryptedEnvelope,
      backendRequestEncryptedEnvelope,
      backendRequestEnvelope,
      backendResponseEncryptedEnvelope,
      backendResponseEnvelope,
    },
    requestHeaderMode,
    headerSource,
    headerPath,
    mappings: { request: requestMappings, response: responseMappings },
    suggestions: {
      envelopes: {
        apiRequestRoot: requestEnvelope.root || decryptedRequestEnvelope.root,
        apiRequestHeader: lastSegment(requestEnvelope.plainHeaderPath || decryptedRequestEnvelope.plainHeaderPath),
        apiRequestPayload: lastSegment(requestEnvelope.payloadPath || decryptedRequestEnvelope.payloadPath || decryptedRequestEnvelope.bodyPath),
        apiRequestDecryptedPayloadPath: decryptedRequestEnvelope.bodyPath || '',
        apiRequestDecryptedHeaderPath: headerPath,
        apiResponseRoot: responseEnvelope.root || decryptedResponseEnvelope.root,
        apiResponseHeader: lastSegment(responseEnvelope.plainHeaderPath || decryptedResponseEnvelope.plainHeaderPath),
        apiResponseMsgInfo: lastSegment(responseEnvelope.msgInfoPath || decryptedResponseEnvelope.msgInfoPath),
        apiResponsePayload: lastSegment(responseEnvelope.payloadPath || decryptedResponseEnvelope.payloadPath || decryptedResponseEnvelope.bodyPath),
        apiResponseDecryptedPayloadPath: decryptedResponseEnvelope.bodyPath || '',
        apiResponseDecryptedHeaderPath: decryptedFullPath(decryptedResponseEnvelope, decryptedResponseEnvelope.headerInPayload || decryptedResponseEnvelope.plainHeaderPath),
        apiResponseDecryptedMsgInfoPath: decryptedFullPath(decryptedResponseEnvelope, decryptedResponseEnvelope.msgInfoInPayload || decryptedResponseEnvelope.msgInfoPath),
        apiResponseHeaderInPayload: !!decryptedResponseEnvelope.headerInPayload,
        apiResponseMsgInfoInPayload: !!decryptedResponseEnvelope.msgInfoInPayload,
        backendRequestRoot: backendEncryptedRequestEnvelope.root,
        backendRequestHeader: lastSegment(backendEncryptedRequestEnvelope.plainHeaderPath || backendDecryptedRequestEnvelope.headerPath),
        backendRequestCorrelation: 'correlationId',
        backendRequestPayload: lastSegment(backendEncryptedRequestEnvelope.payloadPath || backendDecryptedRequestEnvelope.payloadPath),
        backendRequestDecryptedPayloadPath: backendDecryptedRequestEnvelope.bodyPath || '',
        backendRequestDecryptedHeaderPath: decryptedFullPath(backendDecryptedRequestEnvelope, backendDecryptedRequestEnvelope.headerInPayload || backendDecryptedRequestEnvelope.plainHeaderPath),
        backendResponseRoot: backendEncryptedResponseEnvelope.root,
        backendResponsePayload: lastSegment(backendEncryptedResponseEnvelope.payloadPath || backendDecryptedResponseEnvelope.payloadPath),
        backendResponseDecryptedPayloadPath: backendDecryptedResponseEnvelope.bodyPath || '',
        backendResponseDecryptedHeaderPath: decryptedFullPath(backendDecryptedResponseEnvelope, backendDecryptedResponseEnvelope.headerInPayload || backendDecryptedResponseEnvelope.plainHeaderPath),
        backendResponseEncryptedPayloadPath: backendEncryptedResponseEnvelope.payloadPath || '',
      },
      cipher: {
        apiRequest: cipherSuggestion(decryptedRequestEnvelope, requestEnvelope, 'request'),
        apiResponse: cipherSuggestion(decryptedResponseEnvelope, responseEnvelope, 'response'),
        backendRequest: cipherSuggestion(backendDecryptedRequestEnvelope, backendEncryptedRequestEnvelope, 'request'),
        backendResponse: cipherSuggestion(backendDecryptedResponseEnvelope, backendEncryptedResponseEnvelope, 'response'),
      },
      security: {
        requestHeaderMode,
        headerSource,
        headerPath,
      },
      structures: {
        apiRequestEncryptedEnvelope,
        apiRequestEnvelope,
        apiResponseEnvelope,
        apiResponseEncryptedEnvelope,
        backendRequestEncryptedEnvelope,
        backendRequestEnvelope,
        backendResponseEncryptedEnvelope,
        backendResponseEnvelope,
      },
      mappings: { request: requestMappings, response: responseMappings },
    },
  };
}
