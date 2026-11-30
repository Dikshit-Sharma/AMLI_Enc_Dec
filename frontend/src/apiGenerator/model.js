export const FIELD_TYPES = [
  'String',
  'Integer',
  'Long',
  'Double',
  'BigDecimal',
  'Boolean',
  'LocalDate',
  'LocalDateTime',
  'Date',
  'Enum',
  'Object',
  'List<String>',
  'List<Integer>',
  'List<Long>',
  'List<Object>',
  'Header',
  'MessageInfo',
  'HttpInfo',
  'Custom',
];

export const COMPLEX_TYPES = new Set(['Object', 'List<Object>']);
export const SHARED_BEAN_TYPES = new Set(['Header', 'MessageInfo', 'HttpInfo']);
export const REQUEST_HEADER_MODES = ['http-appid', 'body-header'];
export const CIPHER_CONTENT_OPTIONS = ['payload-only', 'payload-and-header', 'payload-and-msg-info', 'payload-header-and-msg-info', 'full-envelope'];
export const ENVELOPE_SOURCE_KINDS = ['', 'header', 'msgInfo', 'cipher', 'decrypted'];

export const STRUCTURE_SECTIONS = [
  { key: 'apiRequestEncryptedEnvelope', label: 'Inbound encrypted request envelope', hint: 'Outer JSON received by the controller, including the cipher field.' },
  { key: 'apiRequestEnvelope', label: 'Inbound decrypted request JSON', hint: 'Full plaintext JSON after SOA decryption, including header and payload wherever they appear.' },
  { key: 'apiRequestPayload', label: 'Inbound request business fields', hint: 'Business payload fields used for validation and mapping.' },
  { key: 'backendRequestEncryptedEnvelope', label: 'Backend encrypted request envelope', hint: 'Outer JSON sent to the backend when backend encryption is enabled.' },
  { key: 'backendRequestEnvelope', label: 'Backend decrypted request JSON', hint: 'Full plaintext JSON before optional backend encryption.' },
  { key: 'backendRequestPayload', label: 'Backend request business fields', hint: 'Fields mapped into the backend payload.' },
  { key: 'backendResponseEncryptedEnvelope', label: 'Backend encrypted response envelope', hint: 'Outer JSON received from the backend when backend encryption is enabled.' },
  { key: 'backendResponseEnvelope', label: 'Backend decrypted response JSON', hint: 'Full plaintext JSON after optional backend decryption.' },
  { key: 'backendResponsePayload', label: 'Backend response business fields', hint: 'Fields expected from the backend after optional decryption.' },
  { key: 'apiResponseEnvelope', label: 'Outbound decrypted response JSON', hint: 'Full plaintext JSON before SOA encryption, including header and msgInfo wherever they appear.' },
  { key: 'apiResponsePayload', label: 'Outbound response business fields', hint: 'Business payload fields encrypted into the cipher string.' },
  { key: 'apiResponseEncryptedEnvelope', label: 'Outbound encrypted response envelope', hint: 'Final JSON returned by the controller. Set source kind on each field: header, msgInfo, cipher, or decrypted.' },
  { key: 'backendPlainEnvelope', label: 'Plain backend envelope', hint: 'Used only when backend encryption is disabled.' },
  { key: 'backendResponsePlainEnvelope', label: 'Plain backend response', hint: 'Used only when backend encryption is disabled.' },
];

export function securityForRequestHeaderMode(mode, current = {}) {
  const httpAppId = mode === 'http-appid';
  return {
    ...current,
    requestHeaderMode: mode,
    headerSource: httpAppId ? 'payload-header' : 'request-body',
    headerValidationMode: httpAppId ? 'format-utility' : 'manual',
    headerPath: httpAppId ? String(current.headerPath || '/request/header') : '',
  };
}

export function envelopeForRequestHeaderMode(mode, current = {}) {
  const httpAppId = mode === 'http-appid';
  return {
    ...current,
    apiRequestDecryptedPayloadPath: httpAppId
      ? String(current.apiRequestDecryptedPayloadPath || '/request/payload')
      : '',
    apiRequestDecryptedHeaderPath: httpAppId
      ? String(current.apiRequestDecryptedHeaderPath || '/request/payload/header')
      : String(current.apiRequestDecryptedHeaderPath || '/request/header'),
  };
}

export function cipherLayoutForContent(content, rootName = '') {
  const normalized = CIPHER_CONTENT_OPTIONS.includes(content) ? content : 'payload-only';
  const root = String(rootName || '').replace(/^\/+|\/+$/g, '');
  const prefix = normalized === 'full-envelope' && root ? `/${root}` : '';
  const withHeader = normalized === 'payload-and-header' || normalized === 'payload-header-and-msg-info' || normalized === 'full-envelope';
  const withMsgInfo = normalized === 'payload-and-msg-info' || normalized === 'payload-header-and-msg-info' || normalized === 'full-envelope';
  return {
    content: normalized,
    payloadPath: normalized === 'payload-only' ? '' : `${prefix}/payload`,
    headerPath: withHeader ? `${prefix}/header` : '',
    msgInfoPath: withMsgInfo ? `${prefix}/msgInfo` : '',
    headerInCipher: withHeader,
    msgInfoInCipher: withMsgInfo,
    headerOutsideCipher: false,
    msgInfoOutsideCipher: false,
  };
}

export function mergeCipherLayout(current = {}, content, rootName = '') {
  return { ...current, ...cipherLayoutForContent(content, rootName) };
}

export function cipherForRequestHeaderMode(mode, current = {}) {
  const httpAppId = mode === 'http-appid';
  return {
    ...mergeCipherLayout(current, httpAppId ? 'payload-and-header' : 'payload-only', 'request'),
    headerInCipher: httpAppId,
    headerOutsideCipher: !httpAppId,
    msgInfoInCipher: false,
    msgInfoOutsideCipher: false,
    encryptedHeaderPath: httpAppId ? '' : String(current.encryptedHeaderPath || '/request/header'),
  };
}

let fieldCounter = 0;

export function uid(prefix = 'f') {
  fieldCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${fieldCounter}`;
}

export function createField(overrides = {}) {
  return {
    id: uid(),
    name: 'newField',
    javaType: 'String',
    mandatory: false,
    description: '',
    example: '',
    minLength: '',
    maxLength: '',
    pattern: '',
    min: '',
    max: '',
    enumValues: '',
    defaultValue: '',
    sourcePath: '',
    sourceKind: '',
    customType: '',
    children: [],
    ...overrides,
  };
}

export function formatLabel(value) {
  return String(value)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function toFolderName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'new-api';
}

export function toPascalCase(value) {
  const words = String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('') || 'NewApi';
}

export function toClassName(config, suffix) {
  return `${toPascalCase(config.basic?.apiName || config.apiName).replace(/Api$/i, '') || 'New'}${suffix}`;
}

export function toPackagePath(value) {
  return String(value || '').trim().split('.').filter(Boolean).join('/');
}

export function isPlaceholder(value) {
  return /^\$\{[^}]+\}$/.test(String(value || '').trim());
}

export function isComplexType(javaType) {
  return COMPLEX_TYPES.has(javaType);
}

export function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

export function updateFieldTree(fields, id, updater) {
  return fields.map((field) => {
    if (field.id === id) return updater(field);
    if (field.children?.length) {
      return { ...field, children: updateFieldTree(field.children, id, updater) };
    }
    return field;
  });
}

export function removeFieldTree(fields, id) {
  return fields
    .filter((field) => field.id !== id)
    .map((field) => (field.children?.length ? { ...field, children: removeFieldTree(field.children, id) } : field));
}

export function countFields(fields) {
  return fields.reduce((total, field) => total + 1 + countFields(field.children || []), 0);
}

export function flattenFieldPaths(fields, prefix = '') {
  return fields.flatMap((field) => {
    const path = `${prefix}/${field.name}`;
    const children = field.children?.length ? flattenFieldPaths(field.children, path) : [];
    return [{ id: uid(), path, name: field.name, javaType: field.javaType }, ...children];
  });
}

export function leafFieldPaths(fields, prefix = '') {
  return fields.flatMap((field) => {
    const path = `${prefix}/${field.name}`;
    if (field.children?.length) return leafFieldPaths(field.children, path);
    return [{ path, name: field.name, javaType: field.javaType }];
  });
}

export function createFieldMappings(sourceFields, targetFields) {
  const aliases = new Map([
    ['soacorrelationid', 'correlationid'],
    ['correlationid', 'soacorrelationid'],
    ['soaappid', 'appid'],
    ['appid', 'soaappid'],
  ]);
  const targets = leafFieldPaths(targetFields);
  const byName = new Map(targets.map((field) => [field.name.toLowerCase(), field.path]));
  return leafFieldPaths(sourceFields).map((field) => {
    const name = field.name.toLowerCase();
    return {
      id: uid(),
      source: field.path,
      target: byName.get(name) || byName.get(aliases.get(name) || '') || '',
    };
  });
}

export function createReferenceConfig() {
  const requestFields = [
    createField({ name: 'event', mandatory: true, maxLength: 100, description: 'Call event type', example: 'CALL_COMPLETED', sourcePath: '/event' }),
    createField({ name: 'participant', mandatory: true, maxLength: 100, description: 'Call participant identifier', example: 'AGENT', sourcePath: '/participant' }),
    createField({ name: 'applicationNumber', mandatory: true, maxLength: 30, pattern: '^[A-Za-z0-9]+$', description: 'Application number', example: 'APP0000000001', sourcePath: '/applicationNumber' }),
    createField({ name: 'occurredAt', mandatory: true, description: 'Event occurrence time forwarded unchanged', example: '2026-01-01T10:00:00Z', sourcePath: '/occurredAt' }),
  ];
  const responseFields = [
    createField({ name: 'status', description: 'Processing status from backend', example: 'SUCCESS', sourcePath: '/status' }),
    createField({ name: 'message', description: 'Message from backend', example: 'Call event recorded', sourcePath: '/message' }),
    createField({ name: 'applicationNumber', description: 'Application number', example: 'APP0000000001', sourcePath: '/applicationNumber' }),
  ];
  const soaHeaderField = (name, children) => createField({ name, javaType: 'Header', mandatory: true, description: 'SOA header', sourcePath: `/${name}`, sourceKind: 'header', children });
  const msgInfoField = (name) => createField({ name, javaType: 'MessageInfo', mandatory: true, description: 'Outcome', sourcePath: `/${name}`, sourceKind: 'msgInfo' });
  const encryptedRoot = (name, children) => createField({ name, javaType: 'Object', sourcePath: `/${name}`, children });
  const cipherField = (name, sourcePath) => createField({ name, javaType: 'String', mandatory: true, description: 'AES-GCM ciphertext', sourcePath, sourceKind: 'cipher' });
  const apiRequestEncryptedEnvelope = [encryptedRoot('request', [
    soaHeaderField('header', []),
    cipherField('payload', '/request/payload'),
  ])];
  const apiResponseEncryptedEnvelope = [encryptedRoot('response', [
    soaHeaderField('header', []),
    msgInfoField('msgInfo'),
    cipherField('payload', '/response/payload'),
  ])];
  const backendRequestEncryptedEnvelope = [encryptedRoot('request', [
    createField({ name: 'header', javaType: 'Object', sourcePath: '/request/header', sourceKind: 'header', children: [{ ...createField({ name: 'correlationId' }) }] }),
    cipherField('payload', '/request/payload'),
  ])];
  const backendResponseEncryptedEnvelope = [encryptedRoot('response', [cipherField('payload', '/response/payload')])];
  const apiRequestEnvelope = [createField({
    name: 'request',
    javaType: 'Object',
    sourcePath: '/request',
    children: [
      soaHeaderField('header', [
        createField({ name: 'soaCorrelationId', sourcePath: '/request/header/soaCorrelationId' }),
        createField({ name: 'soaAppId', sourcePath: '/request/header/soaAppId' }),
      ]),
      createField({ name: 'payload', javaType: 'Object', sourcePath: '/request/payload', children: cloneJson(requestFields) }),
    ],
  })];
  const apiResponseEnvelope = [createField({
    name: 'response',
    javaType: 'Object',
    sourcePath: '/response',
    children: [
      soaHeaderField('header', [
        createField({ name: 'soaCorrelationId', sourcePath: '/response/header/soaCorrelationId' }),
        createField({ name: 'soaAppId', sourcePath: '/response/header/soaAppId' }),
      ]),
      msgInfoField('msgInfo'),
      createField({ name: 'payload', javaType: 'Object', sourcePath: '/response/payload', children: cloneJson(responseFields) }),
    ],
  })];
  const backendRequestEnvelope = [createField({
    name: 'request',
    javaType: 'Object',
    sourcePath: '/request',
    children: [
      createField({
        name: 'header',
        javaType: 'Object',
        sourcePath: '/request/header',
        children: [createField({ name: 'correlationId', sourcePath: '/request/header/correlationId' })],
      }),
      createField({ name: 'payload', javaType: 'Object', sourcePath: '/request/payload', children: cloneJson(requestFields) }),
    ],
  })];
  const backendResponseEnvelope = [createField({
    name: 'response',
    javaType: 'Object',
    sourcePath: '/response',
    children: [createField({ name: 'payload', javaType: 'Object', sourcePath: '/response/payload', children: cloneJson(responseFields) })],
  })];

  return {
    version: 6,
    basic: {
      apiName: 'Call Event API',
      jira: 'SOA-1973',
      description: 'Forwards an encrypted POSV call event to backend',
      endpoint: '/ume/callevent',
      httpMethod: 'POST',
      consumer: 'POSV',
      apiFolder: 'callevent',
      basePackage: 'com.alt.fin.ecs',
      commonPackage: 'com.alt.fin.ecs',
      serviceBean: 'callEventService',
    },
    envelopes: {
      apiRequestRoot: 'request',
      apiRequestHeader: 'header',
      apiRequestPayload: 'payload',
      apiRequestDecryptedPayloadPath: '/request/payload',
      apiRequestDecryptedHeaderPath: '/request/header',
      apiResponseRoot: 'response',
      apiResponseHeader: 'header',
      apiResponseMsgInfo: 'msgInfo',
      apiResponsePayload: 'payload',
      apiResponseDecryptedPayloadPath: '/response/payload',
      apiResponseDecryptedHeaderPath: '/response/header',
      apiResponseDecryptedMsgInfoPath: '/response/msgInfo',
      apiResponseHeaderInPayload: false,
      apiResponseMsgInfoInPayload: false,
      backendRequestRoot: 'request',
      backendRequestHeader: 'header',
      backendRequestCorrelation: 'correlationId',
      backendRequestPayload: 'payload',
      backendResponseRoot: 'response',
      backendResponsePayload: 'payload',
      backendRequestDecryptedPayloadPath: '/request/payload',
      backendRequestDecryptedHeaderPath: '/request/header',
      backendResponseDecryptedPayloadPath: '/response/payload',
      backendResponseDecryptedHeaderPath: '/response/header',
      backendResponseEncryptedPayloadPath: '/response/payload',
    },
    cipher: {
      apiRequest: {
        ...cipherLayoutForContent('payload-only', 'request'),
        encryptedCipherPath: '/request/payload',
        encryptedHeaderPath: '/request/header',
        encryptedMsgInfoPath: '',
        decryptedPayloadPath: '/request/payload',
        decryptedHeaderPath: '/request/header',
        decryptedMsgInfoPath: '',
        headerOutsideCipher: false,
        msgInfoOutsideCipher: false,
      },
      apiResponse: {
        ...cipherLayoutForContent('payload-only', 'response'),
        encryptedCipherPath: '/response/payload',
        encryptedHeaderPath: '/response/header',
        encryptedMsgInfoPath: '/response/msgInfo',
        decryptedPayloadPath: '/response/payload',
        decryptedHeaderPath: '/response/header',
        decryptedMsgInfoPath: '/response/msgInfo',
        headerOutsideCipher: true,
        msgInfoOutsideCipher: true,
      },
      backendRequest: {
        ...cipherLayoutForContent('payload-only', 'request'),
        encryptedCipherPath: '/request/payload',
        encryptedHeaderPath: '/request/header',
        encryptedMsgInfoPath: '',
        decryptedPayloadPath: '/request/payload',
        decryptedHeaderPath: '/request/header',
        decryptedMsgInfoPath: '',
        headerOutsideCipher: true,
        msgInfoOutsideCipher: false,
      },
      backendResponse: {
        ...cipherLayoutForContent('payload-only', 'response'),
        encryptedCipherPath: '/response/payload',
        encryptedHeaderPath: '/response/header',
        encryptedMsgInfoPath: '/response/msgInfo',
        decryptedPayloadPath: '/response/payload',
        decryptedHeaderPath: '/response/header',
        decryptedMsgInfoPath: '/response/msgInfo',
        headerOutsideCipher: true,
        msgInfoOutsideCipher: true,
      },
    },
    security: {
      algorithm: 'AES/GCM/NoPadding',
      apiKeyPlaceholder: '${underwriteme.aeskey}',
      backendKeyPlaceholder: '${underwriteme.backend.aeskey}',
      backendEncryption: true,
      requestHeaderMode: 'body-header',
      headerValidationMode: 'manual',
      headerSource: 'request-body',
      headerPath: '',
      allowedAppIdsPlaceholder: '${underwriteme.appids}',
      appIdHeaderName: 'APPID',
      headerFieldValidation: false,
      requestSizeValidation: false,
      maxRequestSize: '100000',
    },
    backend: {
      enabled: true,
      urlPlaceholder: '${underwritemecallevent.backend.url}',
      apiKeyPlaceholder: '${underwriteme.backend.apikey}',
      timeoutPlaceholder: '${underwriteme.backend.timeout:10000}',
      contentType: 'application/json',
      correlationHeader: 'correlationId',
      successCodes: ['200'],
    },
    database: {
      enabled: false,
      datasourcePlaceholder: '${spring.datasource.url}',
      schema: '',
      procedure: '',
      noRecordCode: '700',
    },
    flow: {
      validateInbound: true,
      decryptInbound: true,
      validateFields: true,
      transformBackendRequest: true,
      callBackend: true,
      mapResponse: true,
      encryptOutbound: true,
      maskLogs: true,
    },
    errors: [
      { status: 400, code: '400', description: 'Backend request invalid' },
      { status: 401, code: '401', description: 'Backend authentication failed' },
      { status: 404, code: '404', description: 'Backend resource not found' },
      { status: 409, code: '409', description: 'Backend conflict' },
      { status: 429, code: '429', description: 'Backend rate limit exceeded' },
      { status: 500, code: '500', description: 'Backend internal error' },
    ],
    sampleJson: {
      encryptedRequest: '{\n  "request": {\n    "header": {\n      "soaCorrelationId": "CORR-123",\n      "soaAppId": "POSV"\n    },\n    "payload": "BASE64_AES_GCM_CIPHERTEXT"\n  }\n}',
      decryptedRequest: '{\n  "request": {\n    "header": {\n      "soaCorrelationId": "CORR-123",\n      "soaAppId": "POSV"\n    },\n    "payload": {\n      "event": "CALL_COMPLETED",\n      "participant": "AGENT",\n      "applicationNumber": "APP0000000001",\n      "occurredAt": "2026-01-01T10:00:00Z"\n    }\n  }\n}',
      encryptedResponse: '{\n  "response": {\n    "header": {\n      "soaCorrelationId": "CORR-123",\n      "soaAppId": "POSV"\n    },\n    "msgInfo": {\n      "msgCode": "200",\n      "msg": "Success",\n      "msgDescription": "Success"\n    },\n    "payload": "BASE64_AES_GCM_CIPHERTEXT"\n  }\n}',
      decryptedResponse: '{\n  "response": {\n    "header": {\n      "soaCorrelationId": "CORR-123",\n      "soaAppId": "POSV"\n    },\n    "msgInfo": {\n      "msgCode": "200",\n      "msg": "Success",\n      "msgDescription": "Success"\n    },\n    "payload": {\n      "status": "SUCCESS",\n      "message": "Call event recorded",\n      "applicationNumber": "APP0000000001"\n    }\n  }\n}',
      backendEncryptedRequest: '{\n  "request": {\n    "header": {\n      "correlationId": "CORR-123"\n    },\n    "payload": "BASE64_BACKEND_CIPHERTEXT"\n  }\n}',
      backendDecryptedRequest: '{\n  "request": {\n    "header": {\n      "correlationId": "CORR-123"\n    },\n    "payload": {\n      "event": "CALL_COMPLETED",\n      "participant": "AGENT",\n      "applicationNumber": "APP0000000001",\n      "occurredAt": "2026-01-01T10:00:00Z"\n    }\n  }\n}',
      backendEncryptedResponse: '{\n  "response": {\n    "payload": "BASE64_BACKEND_CIPHERTEXT"\n  }\n}',
      backendDecryptedResponse: '{\n  "response": {\n    "payload": {\n      "status": "SUCCESS",\n      "message": "Call event recorded",\n      "applicationNumber": "APP0000000001"\n    }\n  }\n}',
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
      apiRequestPayload: requestFields,
      backendRequestPayload: requestFields.map((field) => ({ ...cloneJson(field), id: uid() })),
      backendResponsePayload: responseFields,
      apiResponsePayload: responseFields.map((field) => ({ ...cloneJson(field), id: uid() })),
      backendPlainEnvelope: [
        createField({
          name: 'request',
          javaType: 'Object',
          children: [
            createField({
              name: 'header',
              javaType: 'Object',
              children: [createField({ name: 'correlationId', sourcePath: 'header.soaCorrelationId' })],
            }),
            createField({ name: 'payload', javaType: 'Object', sourcePath: 'payload' }),
          ],
        }),
      ],
      backendResponsePlainEnvelope: [
        createField({
          name: 'response',
          javaType: 'Object',
          children: [createField({ name: 'payload', javaType: 'Object', sourcePath: 'payload' })],
        }),
      ],
    },
    mappings: {
      request: createFieldMappings(apiRequestEnvelope, backendRequestEnvelope),
      response: createFieldMappings(backendResponseEnvelope, apiResponseEnvelope),
    },
  };
}

function validateFields(fields, label, errors, seenNames = new Set()) {
  fields.forEach((field) => {
    const name = String(field.name || '').trim();
    if (!name) errors.push(`${label}: a field name is empty`);
    else if (seenNames.has(name)) errors.push(`${label}: duplicate field name ${name}`);
    else seenNames.add(name);
    if (!field.javaType) errors.push(`${label}: ${name || 'unnamed'} has no type`);
    if (field.sourceKind && !ENVELOPE_SOURCE_KINDS.includes(field.sourceKind)) errors.push(`${label}: ${name} has an invalid source kind`);
    if (field.pattern) {
      try {
        new RegExp(field.pattern);
      } catch {
        errors.push(`${label}: ${name} has an invalid pattern`);
      }
    }
    if ((field.javaType === 'Object' || field.javaType === 'List<Object>') && !(field.children || []).length && !field.sourcePath) {
      errors.push(`${label}: ${name} is complex but has no child fields or source path`);
    }
    if (field.javaType === 'Custom' && !String(field.customType || '').trim()) {
      errors.push(`${label}: ${name} needs a custom Java type`);
    }
    if (field.children?.length) validateFields(field.children, label, errors);
  });
}

function validateMappings(mappings, label, errors) {
  (mappings || []).forEach((mapping) => {
    if (!String(mapping.source || '').trim() && String(mapping.target || '').trim()) {
      errors.push(`${label}: target ${mapping.target} has no source field`);
    }
  });
}

export function validateConfig(config) {
  const errors = [];
  if (!String(config.basic.apiName || '').trim()) errors.push('API name is required');
  if (!String(config.basic.jira || '').trim()) errors.push('Jira number is required');
  if (!String(config.basic.endpoint || '').startsWith('/')) errors.push('Endpoint must start with /');
  if (!String(config.basic.basePackage || '').trim()) errors.push('Base package is required');
  if (!String(config.basic.commonPackage || '').trim()) errors.push('Shared utility package is required');
  if (!isPlaceholder(config.security.apiKeyPlaceholder)) errors.push('API key must be a property placeholder');
  if (config.security.backendEncryption && !isPlaceholder(config.security.backendKeyPlaceholder)) {
    errors.push('Backend key must be a property placeholder when backend encryption is enabled');
  }
  if (!isPlaceholder(config.security.allowedAppIdsPlaceholder)) errors.push('Allowed app IDs must be a property placeholder');
  if (!REQUEST_HEADER_MODES.includes(config.security.requestHeaderMode)) {
    errors.push('Request header mode must be http-appid or body-header');
  }
  ['apiRequest', 'apiResponse', 'backendRequest', 'backendResponse'].forEach((side) => {
    if (!CIPHER_CONTENT_OPTIONS.includes(config.cipher?.[side]?.content)) {
      errors.push(`${side} cipher content is invalid`);
    }
  });
  if (config.security.requestHeaderMode === 'http-appid' && !String(config.security.appIdHeaderName || '').trim()) {
    errors.push('APPID header name is required in http-appid mode');
  }
  if (config.security.requestHeaderMode === 'http-appid' && !String(config.security.headerPath || '').trim()) {
    errors.push('Decrypted header path is required in http-appid mode');
  }
  if (config.backend.enabled && !isPlaceholder(config.backend.urlPlaceholder)) errors.push('Backend URL must be a property placeholder');
  if (config.backend.enabled && !isPlaceholder(config.backend.apiKeyPlaceholder)) errors.push('Backend API key must be a property placeholder');
  if (config.backend.enabled && !isPlaceholder(config.backend.timeoutPlaceholder)) errors.push('Backend timeout must be a property placeholder');
  if (config.backend.enabled) {
    validateMappings(config.mappings?.request, 'Backend request mapping', errors);
    validateMappings(config.mappings?.response, 'Backend response mapping', errors);
  }
  if (config.database.enabled && !isPlaceholder(config.database.datasourcePlaceholder)) errors.push('Datasource must be a property placeholder');
  validateFields(config.structures.apiRequestEncryptedEnvelope || [], 'Inbound encrypted request envelope', errors);
  validateFields(config.structures.apiRequestEnvelope || [], 'Inbound decrypted request envelope', errors);
  validateFields(config.structures.apiResponseEnvelope || [], 'Outbound decrypted response envelope', errors);
  validateFields(config.structures.apiResponseEncryptedEnvelope || [], 'Outbound encrypted response envelope', errors);
  validateFields(config.structures.apiRequestPayload, 'Inbound decrypted request', errors);
  validateFields(config.structures.apiResponsePayload, 'Outbound decrypted response', errors);
  if (config.backend.enabled) {
    validateFields(config.structures.backendRequestEncryptedEnvelope || [], 'Backend encrypted request envelope', errors);
    validateFields(config.structures.backendRequestEnvelope || [], 'Backend request envelope', errors);
    validateFields(config.structures.backendResponseEncryptedEnvelope || [], 'Backend encrypted response envelope', errors);
    validateFields(config.structures.backendResponseEnvelope || [], 'Backend response envelope', errors);
    validateFields(config.structures.backendRequestPayload, 'Backend request', errors);
    validateFields(config.structures.backendResponsePayload, 'Backend response', errors);
    if (!config.security.backendEncryption) {
      validateFields(config.structures.backendPlainEnvelope, 'Plain backend envelope', errors);
      validateFields(config.structures.backendResponsePlainEnvelope, 'Plain backend response', errors);
    }
  }
  return errors;
}
