export const apiDetailsLibrary = [
  {
    id: 'soa-1973-call-event',
    jira: 'SOA-1973',
    name: 'Call Event API',
    codeName: 'CallEventAPI',
    environment: 'UAT',
    method: 'POST',
    path: '/ume/callevent',
    consumer: 'POSV',
    backend: 'WelNext',
    service: 'alt_fin_services',
    updated: '2026-11-27',
    tags: ['AES-GCM', 'Spring Boot', 'ECS', 'API Gateway'],
    badges: [
      { label: 'UAT', tone: 'warning' },
      { label: '1625 tests passed', tone: 'success' },
      { label: 'Encryption enabled', tone: 'info' },
    ],
    highlights: [
      { label: 'Endpoint', value: 'POST /ume/callevent' },
      { label: 'Consumer', value: 'POSV' },
      { label: 'Backend', value: 'WelNext' },
      { label: 'Runtime', value: 'Spring Boot · ECS' },
    ],
    summary:
      'POSV sends an encrypted call event to SOA. SOA validates the envelope and calling app ID, decrypts the payload with the SOA key, validates four mandatory fields, re-encrypts them with the WelNext backend key and calls WelNext once. The WelNext result is reduced, re-encrypted and returned in the standard SOA envelope.',
    sections: [
      {
        id: 'summary',
        group: 'Overview',
        title: 'Summary',
        blocks: [
          {
            type: 'table',
            columns: ['Item', 'Value'],
            rows: [
              ['API name', 'Call Event API (`CallEventAPI` in logs / MDC `apiName`)'],
              ['Jira', 'SOA-1973'],
              ['Endpoint', '`POST /ume/callevent`'],
              ['Consumer', 'POSV'],
              ['Backend', 'WelNext (call-event endpoint, single call per request, no retry)'],
              ['Environment', 'UAT only. Required properties exist only in `application-uat.properties`; in other profiles they default to blank and every request returns 500 / msgCode 500.'],
              ['Service', '`alt_fin_services` (Spring Boot, ECS)'],
              ['Payload protection', 'AES via `EncryptionDecryptionUtil`: SOA key between POSV and SOA, separate backend key between SOA and WelNext'],
              ['Tests', 'Executed 2026-11-27: 1625 run, 0 failures, 0 errors, 0 skipped (BUILD SUCCESS, 38.7 s)'],
              ['HTTP statuses returned', '200 success or mapped WelNext failure, 400 validation (msgCode 600), 500 internal/backend failure (msgCode 500)'],
            ],
          },
        ],
      },
      {
        id: 'overview',
        group: 'Overview',
        title: 'Overview & Glossary',
        blocks: [
          {
            type: 'paragraph',
            text: 'POSV sends an encrypted call event (event, participant, application number and time of occurrence) to SOA. SOA validates the envelope and the calling app ID, decrypts the payload with the SOA key, checks that the four mandatory fields are non-blank strings, re-encrypts them with the WelNext backend key and calls WelNext once. The WelNext result is decrypted, reduced to the allowed fields, re-encrypted with the SOA key and returned to POSV in the standard SOA envelope. The service never throws to the caller: every failure is converted into an envelope with a fixed, generic description.',
          },
          {
            type: 'table',
            columns: ['Term', 'Meaning'],
            rows: [
              ['POSV', 'Consumer application that raises call events.'],
              ['SOA', 'This integration layer (`alt_fin_services`).'],
              ['WelNext', 'Downstream system that receives the call event.'],
              ['SOA key', 'AES key shared between POSV and SOA (property `underwriteme.aeskey`). Encrypts the incoming request payload and the outgoing response payload.'],
              ['Backend key', 'AES key shared between SOA and WelNext (property `underwriteme.backend.aeskey`). Encrypts the WelNext request payload and decrypts the WelNext response payload.'],
              ['Envelope', '`{"request":{"header":{...},"payload":"<ciphertext>"}}` inbound, `{"response":{"header","msgInfo","payload"}}` outbound.'],
              ['msgInfo', 'Outcome block: `msgCode`, `msg` (`Success`/`Failure`), `msgDescription`.'],
              ['msgCode 600', 'Validation failure (`Constants.MSG600`), returned with HTTP 400.'],
              ['msgCode 500', 'Internal or backend failure (`Constants.MSG500`), returned with HTTP 500.'],
              ['App ID allow-list', 'Semicolon-separated list in `underwriteme.appids`; `soaAppId` is matched case-insensitively after trimming.'],
              ['MDC', 'SLF4J Mapped Diagnostic Context: `apiName`, `soaCorrelationId`, `soaAppId`; cleared in `finally`.'],
            ],
          },
        ],
      },
      {
        id: 'architecture',
        group: 'Overview',
        title: 'Architecture',
        blocks: [
          { type: 'architecture' },
          {
            type: 'note',
            tone: 'info',
            title: 'Design boundary',
            text: 'Authentication is handled by AWS API Gateway before the request reaches the service. The application only enforces the `soaAppId` allow-list.',
          },
        ],
      },
      {
        id: 'sequence',
        group: 'Overview',
        title: 'Sequence',
        blocks: [{ type: 'sequence' }],
      },
      {
        id: 'decision-flow',
        group: 'Overview',
        title: 'Decision Flow',
        blocks: [
          { type: 'decision' },
          {
            type: 'note',
            tone: 'info',
            title: 'Failure payloads',
            text: 'Failure outcomes go to buildResponse with an empty payload, except mapped WelNext failures, which echo the WelNext payload re-encrypted with the SOA key.',
          },
        ],
      },
      {
        id: 'endpoint',
        group: 'Contract',
        title: 'Endpoint Contract',
        blocks: [
          {
            type: 'table',
            columns: ['Attribute', 'Value'],
            rows: [
              ['Method', '`POST`'],
              ['Path', '`/ume/callevent`'],
              ['Request Content-Type', '`application/json`'],
              ['Response Content-Type', '`application/json` (`produces` on the mapping)'],
              ['Request body', '`CallEventRequestEnc`: `{"request":{"header":{"soaCorrelationId","soaAppId",...},"payload":"<SOA-key ciphertext>"}}`'],
              ['Response body', '`CallEventResponseEnc`: `{"response":{"header":{...echoed},"msgInfo":{"msgCode","msg","msgDescription"},"payload":"<SOA-key ciphertext or empty>"}}`'],
              ['Controller', '`CallEventController.callEvent`, routing only, delegates to `CallEventService.handleCallEvent`'],
              ['Authentication', 'Caller must send `x-api-key` and `Authorization: Bearer <token>`. Both are validated by AWS API Gateway before the request reaches the service; the service does not re-validate them. No `APPID` HTTP header is required.'],
              ['Access control', 'Application-level `soaAppId` allow-list (`underwriteme.appids`) in the request body header'],
              ['HTTP status codes', '200 success (msgCode 200) or mapped WelNext failure; 400 validation or decryption failure (msgCode 600); 500 configuration, encryption, transport, unmapped backend or unexpected failure (msgCode 500)'],
              ['Retry / idempotency', 'WelNext is called once per request; SOA does not retry. Callers decide on retry for WelNext 429/500 outcomes.'],
              ['Swagger', '`@Tag("Call Event API")`, `@Operation("callEvent")`, `@ApiResponses` 200/400/500'],
              ['Exceptions', 'None propagate; the service converts all failures into the envelope so the global error handler never sees them.'],
            ],
          },
        ],
      },
      {
        id: 'request',
        group: 'Contract',
        title: 'Request',
        blocks: [
          {
            type: 'code',
            title: 'Encrypted envelope bound by the controller',
            language: 'json',
            code: `{
  "request": {
    "header": {
      "soaCorrelationId": "<caller-generated correlation id>",
      "soaAppId": "<allow-listed app id>"
    },
    "payload": "<Base64 AES-GCM ciphertext, SOA key>"
  }
}`,
          },
          {
            type: 'table',
            columns: ['Field', 'Type', 'Mandatory', 'Rule'],
            rows: [
              ['`request`', 'object', 'Yes', 'Missing → 600 / generic validation description'],
              ['`request.header`', 'object', 'Yes', 'Missing → 600 / generic validation description'],
              ['`request.header.soaCorrelationId`', 'string', 'Yes', 'Non-blank; echoed in the response header and forwarded to WelNext as `correlationId`'],
              ['`request.header.soaAppId`', 'string', 'Yes', 'Non-blank; must match an entry of `underwriteme.appids` (split on `;`, trimmed, case-insensitive)'],
              ['`request.payload`', 'string', 'Yes', 'Non-blank Base64 ciphertext of the decrypted payload below'],
            ],
          },
          {
            type: 'code',
            title: 'Decrypted payload shape',
            language: 'json',
            code: `{
  "event": "CALL_COMPLETED",
  "participant": "AGENT",
  "applicationNumber": "APP0000000001",
  "occurredAt": "2026-01-01T10:00:00Z"
}`,
          },
          {
            type: 'table',
            columns: ['Field', 'Type', 'Mandatory', 'Rule'],
            rows: [
              ['`event`', 'string', 'Yes', 'JSON string, non-blank'],
              ['`participant`', 'string', 'Yes', 'JSON string, non-blank'],
              ['`applicationNumber`', 'string', 'Yes', 'JSON string, non-blank'],
              ['`occurredAt`', 'string', 'Yes', 'JSON string, non-blank; no date/time format check, forwarded unchanged'],
            ],
          },
          {
            type: 'note',
            tone: 'warning',
            title: 'Payload rules',
            text: 'The decrypted text must be a JSON object. Numbers, booleans, null, arrays or nested objects in any of the four fields fail validation. Only these four fields are forwarded to WelNext; any extra fields are dropped.',
          },
        ],
      },
      {
        id: 'response',
        group: 'Contract',
        title: 'Response',
        blocks: [
          {
            type: 'code',
            title: 'Success envelope',
            language: 'json',
            code: `{
  "response": {
    "header": { "soaCorrelationId": "<echoed>", "soaAppId": "<echoed>" },
    "msgInfo": { "msgCode": "200", "msg": "Success", "msgDescription": "request processed" },
    "payload": "<Base64 AES-GCM ciphertext, SOA key>"
  }
}`,
          },
          {
            type: 'code',
            title: 'Failure envelope example',
            language: 'json',
            code: `{
  "response": {
    "header": { "soaCorrelationId": "<echoed>", "soaAppId": "<echoed>" },
    "msgInfo": {
      "msgCode": "600",
      "msg": "Failure",
      "msgDescription": "Validation check fail! Please verify your request json mandatory fields could not be empty and invalid key!!"
    },
    "payload": ""
  }
}`,
          },
          {
            type: 'table',
            columns: ['Field', 'Type', 'Description'],
            rows: [
              ['`response.header`', 'object', 'Request header echoed as received (fields are null when the request had no header)'],
              ['`response.msgInfo.msgCode`', 'string', '200, 600, 500, or the WelNext status (400, 401, 404, 409, 429, 500)'],
              ['`response.msgInfo.msg`', 'string', 'Success or Failure'],
              ['`response.msgInfo.msgDescription`', 'string', 'Fixed description from `Constants`; never contains exception text'],
              ['`response.payload`', 'string', 'Always present (`@JsonInclude(ALWAYS)`); SOA-key ciphertext or empty string'],
            ],
          },
          {
            type: 'code',
            title: 'Decrypted success payload',
            language: 'json',
            code: `{
  "status": "SUCCESS",
  "message": "Call event recorded",
  "applicationNumber": "APP0000000001"
}`,
          },
          {
            type: 'paragraph',
            text: 'On WelNext HTTP 200 the response object is reduced with `retain("status", "message", "applicationNumber")`. Any other WelNext fields are removed before re-encryption. Fields WelNext did not send are absent.',
          },
          {
            type: 'table',
            columns: ['Outcome', 'payload'],
            rows: [
              ['Success (WelNext 200, usable JSON object)', 'SOA-key ciphertext of the retained fields'],
              ['Mapped WelNext failure with a readable body', 'SOA-key ciphertext of the WelNext payload, passed through unchanged'],
              ['Mapped WelNext failure with an unreadable body', 'Empty string'],
              ['All SOA-side failures', 'Empty string'],
            ],
          },
          {
            type: 'note',
            tone: 'info',
            title: 'Plain-JSON WelNext error pass-through',
            text: 'When the WelNext body has no non-blank `response.payload` but is a JSON object, for example `{"error":"Unauthorized"}`, SOA uses that object as the backend payload. For a mapped failure status it is re-encrypted with the SOA key and returned in `payload`.',
          },
        ],
      },
      {
        id: 'validation',
        group: 'Contract',
        title: 'Validation Rules',
        blocks: [
          {
            type: 'table',
            columns: ['#', 'Rule', 'msgCode', 'msgDescription', 'HTTP'],
            rows: [
              ['1', '`request`, `request.request` or `request.header` is null', '600', 'Validation check fail! Please verify your request json mandatory fields could not be empty and invalid key!!', '400'],
              ['2', '`soaCorrelationId` or `soaAppId` is blank', '600', 'Invalid Request!! The value of soaAppId or soaCorrelationId should not be empty.', '400'],
              ['3', '`soaAppId` not in `underwriteme.appids`', '600', 'Invalid Request : AppId is not allowed access. Please verify your request and try again.', '400'],
              ['4', '`request.payload` is blank', '600', 'Validation check fail! Please verify your request json mandatory fields could not be empty and invalid key!!', '400'],
              ['5', 'Any of SOA key, backend key, WelNext URL, WelNext API key is blank', '500', 'There seems to be something wrong. Please try after sometime.', '500'],
              ['6', 'Payload cannot be Base64-decoded or AES-GCM-decrypted with the SOA key', '600', 'Unable to decrypt the received request', '400'],
              ['7', 'Decrypted text is not a JSON object, or any of the 4 fields is missing, not a JSON string, or blank', '600', 'Validation check fail! Please verify your request json mandatory fields could not be empty and invalid key!!', '400'],
            ],
          },
          {
            type: 'note',
            tone: 'info',
            title: 'First failure wins',
            text: 'Validation failures are logged at WARN with the rule text only; payload contents are never logged in plain text.',
          },
        ],
      },
      {
        id: 'cryptography',
        group: 'Internals',
        title: 'Cryptography',
        blocks: [
          {
            type: 'table',
            columns: ['Property', 'Value'],
            rows: [
              ['Transformation', '`AES/GCM/NoPadding` (`EncryptionDecryptionUtil.encrypt / decrypt`)'],
              ['Key', 'Base64-decoded from configuration; 256-bit AES key'],
              ['IV', '12 random bytes from `SecureRandom`, new per encryption, prepended to the ciphertext'],
              ['Authentication tag', '128 bits (16 bytes), appended by the cipher to the ciphertext'],
              ['Encoding', 'Base64 (standard alphabet) of `IV || ciphertext || tag`'],
              ['Decrypt', 'First 12 bytes read as IV, remainder decrypted and tag-verified; tampering fails with `AEADBadTagException`'],
            ],
          },
          { type: 'crypto' },
          {
            type: 'table',
            columns: ['#', 'Hop', 'Operation', 'Key property'],
            rows: [
              ['1', 'POSV → SOA request `payload`', 'Decrypt', '`underwriteme.aeskey` (SOA key)'],
              ['2', 'SOA → WelNext request `payload`', 'Encrypt', '`underwriteme.backend.aeskey` (backend key)'],
              ['3', 'WelNext → SOA `response.payload`', 'Decrypt', '`underwriteme.backend.aeskey` (backend key)'],
              ['4', 'SOA → POSV response `payload`', 'Encrypt', '`underwriteme.aeskey` (SOA key)'],
            ],
          },
          {
            type: 'paragraph',
            text: 'The incoming envelope, WelNext request, raw WelNext response, plain-JSON WelNext error and outgoing envelope are logged only as `EncryptionDecryptionUtil.getEncryptedText(...)`. That method AES-GCM-encrypts the text with the shared log key and returns an empty string if encryption fails. Outcome lines log only HTTP status, msgCode, durations and exception class names.',
          },
        ],
      },
      {
        id: 'backend',
        group: 'Internals',
        title: 'WelNext Backend Contract',
        blocks: [
          {
            type: 'table',
            columns: ['Item', 'Value'],
            rows: [
              ['Method', '`POST`'],
              ['URL', 'Property `underwritemecallevent.backend.url`'],
              ['Headers', '`Content-Type: application/json`, `x-api-key: <underwriteme.backend.apikey>`. No `Authorization` header is sent.'],
              ['Timeout', '`underwriteme.backend.timeout` (ms), passed as `soaBackendTimeout` and applied by `HttpUtils.makeHttpCall` to both connect and read timeout'],
              ['Retries', 'None. WelNext is called exactly once per request.'],
            ],
          },
          {
            type: 'code',
            title: 'Backend request',
            language: 'json',
            code: `{
  "request": {
    "header": { "correlationId": "<soaCorrelationId>" },
    "payload": "<Base64 AES-GCM ciphertext, backend key>"
  }
}`,
          },
          {
            type: 'paragraph',
            text: 'Decrypted payload: `{"event":"...","participant":"...","applicationNumber":"...","occurredAt":"..."}` — the four validated fields as strings.',
          },
          {
            type: 'code',
            title: 'Backend response',
            language: 'json',
            code: `{
  "response": {
    "payload": "<Base64 AES-GCM ciphertext, backend key>"
  }
}`,
          },
          {
            type: 'paragraph',
            text: 'Decrypted payload on success: `{"status":"...","message":"...","applicationNumber":"..."}`. Error bodies may instead be plain JSON such as `{"error":"Unauthorized"}`.',
          },
          {
            type: 'list',
            title: 'makeHttpCall behaviour',
            items: [
              'Writes the JSON body, then reads `getResponseCode()`.',
              'Status >= 400: the body is read from the error stream; otherwise from the input stream. Status and body are returned in `HttpInfo`.',
              'Any transport exception is rethrown as `GenericCustomException`. The service catches it and any `RuntimeException`, logs the exception class name and returns 500 / msgCode 500 / backend error description.',
            ],
          },
        ],
      },
      {
        id: 'outcome-matrix',
        group: 'Internals',
        title: 'Outcome Matrix',
        blocks: [
          {
            type: 'table',
            filterable: true,
            columns: ['Scenario', 'HTTP', 'msgCode', 'msg', 'msgDescription', 'payload'],
            rows: [
              ['Envelope, request block or header missing', '400', '600', 'Failure', 'Validation check fail! Please verify your request json mandatory fields could not be empty and invalid key!!', 'Empty string'],
              ['Blank `soaCorrelationId` / `soaAppId`', '400', '600', 'Failure', 'Invalid Request!! The value of soaAppId or soaCorrelationId should not be empty.', 'Empty string'],
              ['App ID not allow-listed', '400', '600', 'Failure', 'Invalid Request : AppId is not allowed access. Please verify your request and try again.', 'Empty string'],
              ['Blank `payload`', '400', '600', 'Failure', 'Validation check fail! Please verify your request json mandatory fields could not be empty and invalid key!!', 'Empty string'],
              ['Configuration incomplete (key, URL or API key blank)', '500', '500', 'Failure', 'There seems to be something wrong. Please try after sometime.', 'Empty string'],
              ['Payload not decryptable with SOA key', '400', '600', 'Failure', 'Unable to decrypt the received request', 'Empty string'],
              ['Decrypted payload not an object with 4 non-blank strings', '400', '600', 'Failure', 'Validation check fail! Please verify your request json mandatory fields could not be empty and invalid key!!', 'Empty string'],
              ['Backend request encryption fails (bad backend key)', '500', '500', 'Failure', 'Unable to encrypt the response request', 'Empty string'],
              ['WelNext transport failure / timeout', '500', '500', 'Failure', 'Custom Error Message : Seems to be something went wrong from backend', 'Empty string'],
              ['WelNext 200, usable JSON object (encrypted or plain)', '200', '200', 'Success', 'request processed', 'SOA-key ciphertext of status, message, applicationNumber'],
              ['WelNext 200, payload missing, undecryptable or not an object', '500', '500', 'Failure', 'Custom Error Message : Seems to be something went wrong from backend', 'Empty string'],
              ['WelNext 400', '200', '400', 'Failure', 'request has missing or invalid data', 'WelNext payload re-encrypted, or empty string'],
              ['WelNext 401', '200', '401', 'Failure', 'access key missing or wrong', 'WelNext payload re-encrypted, or empty string'],
              ['WelNext 404', '200', '404', 'Failure', 'record not found, or wrong path', 'WelNext payload re-encrypted, or empty string'],
              ['WelNext 409', '200', '409', 'Failure', 'request conflicts with the current state of the application', 'WelNext payload re-encrypted, or empty string'],
              ['WelNext 429', '200', '429', 'Failure', 'too many requests, retry after the time in the Retry-After header', 'WelNext payload re-encrypted, or empty string'],
              ['WelNext 500', '200', '500', 'Failure', 'error on WelNext\'s side, retry later', 'WelNext payload re-encrypted, or empty string'],
              ['Any other WelNext status (403, 502, 503, 504)', '500', '500', 'Failure', 'Custom Error Message : Seems to be something went wrong from backend', 'Empty string'],
              ['SOA response encryption fails (bad SOA key)', '500', '500', 'Failure', 'Unable to encrypt the response request', 'Empty string'],
              ['Unexpected `RuntimeException` (safety net)', '500', '500', 'Failure', 'There seems to be something wrong. Please try after sometime.', 'Empty string'],
            ],
          },
          {
            type: 'note',
            tone: 'warning',
            title: 'Mapped backend failures',
            text: 'Mapped WelNext failures return HTTP 200 to POSV; the WelNext status is carried in msgCode. The Retry-After header itself is not forwarded.',
          },
        ],
      },
      {
        id: 'configuration',
        group: 'Internals',
        title: 'Configuration',
        blocks: [
          {
            type: 'table',
            columns: ['Property key', 'Shared with SOA-1972?', 'Purpose', '@Value default', 'Secret?'],
            rows: [
              ['`underwriteme.appids`', 'Yes', '`;`-separated allow-list of caller app IDs', 'Empty string', 'No'],
              ['`underwriteme.aeskey`', 'Yes', 'Base64 AES-256 SOA key (POSV hops 1 and 4)', 'Empty string', 'Yes'],
              ['`underwriteme.backend.aeskey`', 'Yes', 'Base64 AES-256 backend key (WelNext hops 2 and 3)', 'Empty string', 'Yes'],
              ['`underwriteme.backend.apikey`', 'Yes', 'Value of the `x-api-key` header sent to WelNext', 'Empty string', 'Yes'],
              ['`underwriteme.backend.timeout`', 'Yes', 'WelNext connect and read timeout in milliseconds', '`10000`', 'No'],
              ['`underwritemecallevent.backend.url`', 'No (SOA-1973 only)', 'WelNext call-event endpoint URL', 'Empty string', 'No'],
            ],
          },
          {
            type: 'note',
            tone: 'warning',
            title: 'Secret handling',
            text: 'Empty defaults keep profiles without these properties bootable. A blank key, URL or API key is rejected per request with 500. Keys marked Secret must be supplied from AWS SSM SecureString or Secrets Manager, not committed in properties files.',
          },
        ],
      },
      {
        id: 'logging',
        group: 'Internals',
        title: 'Logging & MDC',
        blocks: [
          {
            type: 'table',
            columns: ['Key', 'Value', 'Set', 'Cleared'],
            rows: [
              ['`apiName`', '`CallEventAPI`', 'First statement of `handleCallEvent`, before the `try`', '`MDC.clear()` in the outer `finally`, on every exit path'],
              ['`soaCorrelationId`', '`header.soaCorrelationId` (empty string when absent)', 'Start of the `try`', '`MDC.clear()` in the outer `finally`, on every exit path'],
              ['`soaAppId`', '`header.soaAppId` (empty string when absent)', 'Start of the `try`', '`MDC.clear()` in the outer `finally`, on every exit path'],
            ],
          },
          {
            type: 'paragraph',
            text: 'The `logback.xml` pattern prints MDC fields on every line: `... |%X{soaCorrelationId} |%X{soaAppId} |%X{apiName} |%X{StatusCode} |%msg`. `StatusCode` is not set by this API.',
          },
          {
            type: 'table',
            filterable: true,
            columns: ['#', 'Level', 'Message', 'What is logged'],
            rows: [
              ['1', 'INFO', '`START CallEventAPI request: {}`', 'Full incoming envelope, encrypted with `getEncryptedText`'],
              ['2', 'WARN', '`CallEventAPI validation failed: {}`', 'Rule description constant only'],
              ['3', 'WARN', '`CallEventAPI configuration incomplete: key, URL or API key is blank`', 'Fixed text; no property values'],
              ['4', 'ERROR', '`CallEventAPI incoming payload decryption failed`', 'Exception with stack'],
              ['5', 'WARN', '`CallEventAPI decrypted payload is not valid JSON: {}`', 'Exception class name only'],
              ['6', 'WARN', '`CallEventAPI validation failed: decrypted payload is not an object with four non-blank strings`', 'Fixed text'],
              ['7', 'ERROR', '`CallEventAPI backend request encryption failed`', 'Exception with stack'],
              ['8', 'INFO', '`CallEventAPI backend request: {}`', 'WelNext body, encrypted with `getEncryptedText`'],
              ['9', 'INFO', '`CallEventAPI backend status: {}, duration: {}ms, response: {}`', 'WelNext HTTP status, backend duration, encrypted response body'],
              ['10', 'ERROR', '`CallEventAPI backend call failed after {}: {}`', 'Duration and exception class name only'],
              ['11', 'INFO', '`CallEventAPI plain backend response received: {}`', 'Plain-JSON WelNext body, encrypted with `getEncryptedText`'],
              ['12', 'WARN', '`CallEventAPI backend payload unusable: {}`', 'Exception class name only'],
              ['13', 'ERROR', '`CallEventAPI SOA response encryption failed`', 'Exception with stack'],
              ['14', 'INFO', '`CallEventAPI response: {}`', 'Full SOA response envelope, encrypted with `getEncryptedText`'],
              ['15', 'INFO', '`CallEventAPI outcome - httpStatus: {}, msgCode: {}`', 'HTTP status and msgCode'],
              ['16', 'ERROR', '`CallEventAPI unexpected failure`', 'Safety net only: `RuntimeException` with stack'],
              ['17', 'INFO', '`END CallEventAPI - duration: {}ms`', 'Total duration; always logged from `finally`'],
            ],
          },
          {
            type: 'list',
            title: 'Never logged in plain text',
            items: [
              'Decrypted call-event fields (`event`, `participant`, `applicationNumber`, `occurredAt`)',
              'Decrypted WelNext payload',
              'SOA key, backend key, WelNext API key, WelNext URL',
              'Exception messages from Jackson, `makeHttpCall` or transport layers (class name only)',
            ],
          },
          {
            type: 'note',
            tone: 'warning',
            title: 'Accepted logging gap',
            text: '`HttpUtils.makeHttpCall` logs its own `reqData` map, which includes `x-api-key` and the encrypted body, and logs the raw WelNext response. Per the user, `logback.xml` masks `x-api-key` with `MaskingPatternLayout`.',
          },
        ],
      },
      {
        id: 'error-handling',
        group: 'Internals',
        title: 'Error Handling',
        blocks: [
          {
            type: 'list',
            items: [
              '**The service never throws.** Every failure inside `handleCallEvent` becomes a `ResponseEntity<CallEventResponseEnc>` with a fixed, generic `msgDescription` and empty payload.',
              '**Stage-level catches name specific types:** `IllegalArgumentException`, `BufferUnderflowException`, `GeneralSecurityException`, `JsonProcessingException`, and `GenericCustomException | RuntimeException` around `makeHttpCall`.',
              '**Safety net:** one outer `catch (RuntimeException)` returns 500 / msgCode 500 / `MSG500DESC`, so a programming error cannot reach the global `ErrorHandler`.',
              '**Encryption-failure override:** if `buildResponse` cannot encrypt the outgoing payload with the SOA key, the planned status and msgInfo are replaced by 500 / 500 / `ENCRYPT_MSG` with an empty payload.',
            ],
          },
          {
            type: 'note',
            tone: 'danger',
            title: 'Open gap — missing or malformed request body',
            text: 'Spring fails to bind `@RequestBody CallEventRequestEnc` and throws `HttpMessageNotReadableException` before the controller runs. The global `ErrorHandler` returns an `ErrorMessage` with HTTP 200: no SOA envelope, no msgInfo, and the Jackson parser text is leaked to the caller. Proposed fix: add a controller-local `@ExceptionHandler(HttpMessageNotReadableException.class)` in `CallEventController` that returns 400 with an SOA envelope, msgCode 600, `MSG600DESC`, empty header and empty payload.',
          },
        ],
      },
      {
        id: 'code-structure',
        group: 'Internals',
        title: 'Code Structure',
        blocks: [
          {
            type: 'code',
            title: 'New classes in com.alt.fin.ecs.callevent',
            language: 'text',
            code: `callevent
├── controller
│   └── CallEventController.java
├── request
│   ├── CallEventRequestEnc.java
│   └── CallEventRequestDec.java
├── response
│   ├── CallEventResponseEnc.java
│   └── CallEventResponseDec.java
└── service
    ├── CallEventService.java
    └── impl
        └── CallEventServiceImpl.java`,
          },
          {
            type: 'table',
            columns: ['Reused class', 'Use'],
            rows: [
              ['`beans.Header`', 'Request and response header (`soaCorrelationId`, `soaAppId`); created with `new`, never injected'],
              ['`beans.MessageInfo`', '`msgCode`, `msg`, `msgDescription`; a new instance per response'],
              ['`beans.HttpInfo`', 'WelNext status code and body returned by `makeHttpCall`'],
              ['`util.EncryptionDecryptionUtil`', 'AES `encrypt`/`decrypt`, `getEncryptedText` for log lines'],
              ['`util.HttpUtils`', 'Static `makeHttpCall(reqData, url)` for the single WelNext call'],
              ['`util.Constants`', 'msgCodes, descriptions, MDC key names, header and JSON field names'],
            ],
          },
          {
            type: 'table',
            filterable: true,
            columns: ['Method', 'Purpose'],
            rows: [
              ['`handleCallEvent`', 'Entry point: sets MDC, runs steps 1–5 with early returns, safety net, END log and `MDC.clear()`'],
              ['`validateRequest`', 'Envelope, header, allow-list, blank payload and configuration checks; returns the failure msgInfo or null'],
              ['`decryptPayload`', 'Decrypts the incoming payload with the SOA key; null on failure'],
              ['`validatePayload`', 'Accepts a JSON object with four non-blank string fields; null otherwise'],
              ['`buildBackendRequest`', 'Builds the WelNext envelope with the payload encrypted under the backend key'],
              ['`callBackend`', 'One `makeHttpCall` with `x-api-key`, content type and timeout; null on transport failure'],
              ['`readBackendResponse`', 'Decrypts `response.payload`, or passes a plain JSON object through; null if unusable'],
              ['`buildBackendResponse`', 'Maps the WelNext status to msgInfo and HTTP status; keeps only allowed fields on 200'],
              ['`buildResponse`', 'Encrypts the payload with the SOA key, logs the outcome, wraps it in `ResponseEntity`'],
              ['`readObject`', 'Parses text to a JSON object; logs the exception class only'],
              ['`failure`', 'Creates a new failure `MessageInfo`'],
              ['`decrypt`', 'Base64-decodes ciphertext and key, decrypts to UTF-8 text'],
            ],
          },
        ],
      },
      {
        id: 'testing',
        group: 'Quality & Ops',
        title: 'Testing',
        blocks: [
          {
            type: 'paragraph',
            text: 'JUnit 5 + Mockito (`HttpUtils` mocked statically), real `ObjectMapper`. AES keys are generated at runtime and all data is synthetic. No PBT library is in `pom.xml`, so properties are `@ParameterizedTest` sources driven by a fixed-seed `java.util.Random` (100+ cases each).',
          },
          {
            type: 'table',
            columns: ['Test class', 'Covers'],
            rows: [
              ['`callevent/CallEventTestSupport`', 'Shared helpers: runtime key generation, request builders, fixed seed'],
              ['`controller/CallEventControllerTest`', 'Typed binding, routing to the service, response and HTTP status returned unchanged'],
              ['`service/CallEventServiceImplTest`', 'Pipeline examples: success, mapped WelNext statuses, plain-JSON pass-through, config blanks, encryption and transport failures'],
              ['`service/CallEventValidationTest`', 'Mandatory-field validation of the decrypted payload'],
              ['`property/CallEventRequestPropertyTest`', 'Properties 1, 3, 4, 5, 6'],
              ['`property/CallEventRoundTripPropertyTest`', 'Properties 7, 8, 9, 10'],
              ['`property/CallEventOutcomePropertyTest`', 'Properties 11, 12, 13, 14'],
            ],
          },
          {
            type: 'table',
            filterable: true,
            columns: ['#', 'Property'],
            rows: [
              ['1', 'Invalid typed envelope is rejected with 600'],
              ['2', 'Retired — merged into Property 1; number kept so later numbers stay stable'],
              ['3', 'Unauthorised appId is rejected'],
              ['4', 'Allow-list is case-insensitive and respects split, trim and empty-entry rules'],
              ['5', 'Corrupt incoming payload is rejected as a decryption failure'],
              ['6', 'Payload accepted exactly when all four fields are non-blank strings'],
              ['7', 'Backend request payload round-trips under the backend key'],
              ['8', 'HTTP-200 response payload round-trips under the SOA key'],
              ['9', 'Non-200 WelNext payload round-trips unchanged under the SOA key'],
              ['10', 'Unusable backend body yields a failure msgInfo with an empty payload'],
              ['11', 'Any backend call failure maps to 500 / `CUSTOM_ERROR_MESSAGE_BACKEND`'],
              ['12', 'Every outcome returns normally and its HTTP status matches msgInfo'],
              ['13', '`response.payload` is always a JSON string'],
              ['14', 'MDC is cleared on every exit path'],
            ],
          },
          {
            type: 'note',
            tone: 'success',
            title: 'Test result — 2026-11-27',
            text: 'BUILD SUCCESS. Full suite: Tests run 1625, Failures 0, Errors 0, Skipped 0, total time 38.7 s. `CallEventValidationTest`: 33 tests, 0 failures.',
          },
        ],
      },
      {
        id: 'security',
        group: 'Quality & Ops',
        title: 'Security & Compliance',
        blocks: [
          {
            type: 'table',
            filterable: true,
            columns: ['Section', 'Status', 'Detail'],
            rows: [
              ['S1 Architecture', 'Aligned', 'Controller only routes; interface + impl; constructor injection of `ObjectMapper`'],
              ['S2 Security', 'Partial', 'No secrets in code; keys from properties. Trust-all TLS inherited via `makeHttpCall`. UAT properties hold secrets in clear text.'],
              ['S3 Error handling', 'Partial', 'Service never throws, specific catches, generic messages. Open gap: malformed body via global `ErrorHandler`.'],
              ['S4 Resilience', 'Partial', 'Single externalised timeout, one call, no retry, null-checked response. No circuit breaker; one value for connect and read.'],
              ['S7 Logging & MDC', 'Partial', 'MDC set and cleared in `finally`; payloads logged only via `getEncryptedText`. `makeHttpCall` logs `reqData` (masked per user).'],
              ['S9 Memory', 'Aligned', 'Singleton `ObjectMapper`; no per-request heavy objects; no unbounded collections'],
              ['S12 Testing', 'Aligned', 'Unit and property tests executed 2026-11-27: 1625 tests, 0 failures, 0 errors, 0 skipped; coverage not measured.'],
              ['S25 Authorization', 'Partial', 'Authentication at AWS API Gateway; no object-level/role check in service'],
              ['S26 Cryptography', 'Aligned', 'AES-GCM via `EncryptionDecryptionUtil`; separate SOA and backend keys'],
              ['S27 Data privacy', 'Aligned', 'Payload encrypted in transit both ways; no decrypted fields in logs; only three fields returned on success'],
              ['S33 Input validation', 'Partial', 'Header, allow-list and four mandatory string fields validated. No length limits, no format check on `occurredAt`.'],
              ['S36 Thread safety', 'Aligned', 'Only final/config fields on the singleton; request data in local variables; new `MessageInfo`/`Header` per call'],
            ],
          },
          {
            type: 'table',
            filterable: true,
            columns: ['Accepted gap', 'Standard', 'Reason / mitigation'],
            rows: [
              ['Auth delegated to API Gateway; service trusts gateway', 'S25', 'AWS API Gateway validates `x-api-key` and Bearer token; service adds `soaAppId` allow-list only'],
              ['Trust-all TLS via `makeHttpCall`', 'S2', '`HttpUtils` must not change for this JIRA'],
              ['`makeHttpCall` logs `reqData` including `x-api-key`', 'S7', 'Masked by `logback.xml` per the user'],
              ['Unversioned path, SOA envelope instead of standard metadata envelope', 'S14', 'Path and envelope fixed by the consumer contract'],
              ['No input length limits', 'S33', 'User decision'],
              ['No circuit breaker', 'S4', 'Single call, bounded timeout, no retry'],
              ['Single timeout for connect and read', 'S4', 'Existing `underwriteme.backend.timeout` reused'],
            ],
          },
        ],
      },
      {
        id: 'risks',
        group: 'Quality & Ops',
        title: 'Known Risks & Follow-ups',
        blocks: [
          {
            type: 'table',
            filterable: true,
            columns: ['#', 'Risk', 'Impact', 'Action'],
            rows: [
              ['1', 'Keys and the WelNext API key are stored in clear text in `application-uat.properties`', 'Credential exposure through the repository and git history', 'Move to SSM SecureString / Secrets Manager and rotate the exposed values'],
              ['2', 'Hardcoded `LOG_REQ_RES_KEY` in `EncryptionDecryptionUtil`', 'Anyone with the source can decrypt `getEncryptedText` log lines', 'Source the log key from SSM; rotate'],
              ['3', 'Global `ErrorHandler` returns `ex.getMessage()` with HTTP 200', 'Parser text leaked; malformed requests look successful', 'Controller-local handler for this API; separately fix the global handler'],
              ['4', 'Mapped WelNext failures (400/401/404/409/429/500) return HTTP 200', 'Not counted in 5xx/4xx metrics or ALB alarms; backend outages can go unnoticed', 'Add a CloudWatch metric filter on the outcome log line for msgCode != 200'],
              ['5', 'Service trusts AWS API Gateway for auth', 'A caller that reaches the service without passing the gateway skips API key and Bearer checks', 'Ensure the endpoint is not reachable bypassing the gateway (private ALB / security group)'],
              ['6', 'Trust-all TLS in `HandlerUtil`', 'Man-in-the-middle on the WelNext call', 'Fix TLS setup in `HandlerUtil` / `makeHttpCall` for all callers'],
              ['7', 'Docker image built with `mvn -B clean package -DskipTests`', 'Unit tests never run in the Jenkins pipeline; a broken build can reach ECS', 'Run tests in the builder stage or a pipeline test stage before the Docker build'],
              ['8', 'No `-Xms`/`-Xmx` or container memory flags in `CMD java -jar app.jar`', 'JVM heap not aligned with the task memory limit; OOM kills or resize overhead', 'Set `-Xms` = `-Xmx` or `MaxRAMPercentage` matched to task memory minus 256 MB'],
              ['9', 'No Docker `HEALTHCHECK`', 'Container health relies entirely on ECS/ALB health checks', 'Add a Docker `HEALTHCHECK` against the health endpoint'],
              ['10', 'Base images use floating tags (`3.9-eclipse-temurin-21`, `java:21`)', 'Builds are not reproducible; an upstream image change can alter the runtime', 'Pin base images by digest'],
              ['11', 'Unpinned `yum -y update` in the Jenkinsfile runtime stage', 'Each build may install different package versions', 'Rely on the golden image patch level or pin package versions'],
              ['12', '`NOTIFICATION=false` in the Jenkinsfile', 'Pipeline failures are not notified', 'Enable notification'],
            ],
          },
          {
            type: 'paragraph',
            text: 'Suggested JIRAs: move Call Event and UnderwriteMe secrets to SSM and rotate; externalise `LOG_REQ_RES_KEY`; add the Call Event malformed-body handler, then fix the global `ErrorHandler`; add a metric filter and alarm for mapped WelNext failures; confirm `/ume/*` is reachable only through AWS API Gateway; remove trust-all TLS from `HandlerUtil`.',
          },
        ],
      },
      {
        id: 'change-history',
        group: 'Quality & Ops',
        title: 'Change History',
        blocks: [
          {
            type: 'table',
            columns: ['#', 'Change', 'Detail'],
            rows: [
              ['1', 'Initial build', '`POST /ume/callevent`, validation, two-key encryption, WelNext call, status mapping'],
              ['2', 'Rework to four DTOs', 'Enc/Dec classes with nested static classes; `beans.Header`/`MessageInfo` reused; backend envelope built as a Jackson tree'],
              ['3', 'Authorization token removed', 'Outbound call sends `x-api-key` and `Content-Type` only; auth-token property removed'],
              ['4', 'Step record → early returns', '`handleCallEvent` refactored to sequential steps with early returns'],
              ['5', 'HTTP status rule', '400 for msgCode 600; 200 for success and mapped WelNext statuses; 500 for all else'],
              ['6', '`callWelNext` → `makeHttpCall`', 'No change to `HttpUtils`; single timeout; all transport failures map to 500 backend error'],
              ['7', 'Property keys renamed', '`underwriteme.*` and `underwritemecallevent.backend.url`'],
              ['8', 'Plain-JSON pass-through', 'WelNext body without `response.payload` that is a JSON object is passed through and re-encrypted with the SOA key'],
              ['9', 'Auth clarified', 'Caller sends `x-api-key` and Bearer token; validated by API Gateway; service does not re-validate'],
              ['10', 'Deployment section added', 'Jenkins `universalPipeline`, ECR/ECS facts, CI/CD and runtime diagrams, deployment findings'],
              ['11', 'Tests executed: 1625 pass', '2026-11-27 full suite BUILD SUCCESS in 38.7 s; `CallEventValidationTest` 33 tests, 0 failures'],
            ],
          },
        ],
      },
      {
        id: 'deployment',
        group: 'Quality & Ops',
        title: 'Deployment & AWS Infrastructure',
        blocks: [
          {
            type: 'paragraph',
            text: 'Facts below come from the repository `Jenkinsfile` and `Dockerfile`.',
          },
          {
            type: 'table',
            filterable: true,
            columns: ['Item', 'Value'],
            rows: [
              ['Jenkins shared library', '`k8s@Security-Scan-Exception`, entry point `universalPipeline`'],
              ['Pipeline features', '`DOCKER_WORKFLOW=true`, `AWS_WORKFLOW=true`, `NOTIFICATION=false`'],
              ['Environment', '`ENVIRONMENT_NAME=uat`; `VAULT_INJECT=false`'],
              ['AWS account / region', '568336462943 / `ap-south-1` (Mumbai)'],
              ['ECR registry', '`568336462943.dkr.ecr.ap-south-1.amazonaws.com`'],
              ['ECR repository', '`soa-uat-alt-fin-repo` (source and target image name)'],
              ['Image tag', 'Source `<BUILD_NUMBER>`; pushed `1.0.<BUILD_NUMBER>-<yyyyMMddHHmmss>`'],
              ['Docker workflow', 'BUILD → TAG → PUSH; Dockerfile at repo root; context `.`; `NO_CACHE=false`'],
              ['ECS cluster / service', '`mli-uat-soa-cluster` / `soa-uat-alt-fin-service`'],
              ['AWS workflow', '`updateTaskDefinition` → `updateService` (`forceNewDeployment=true`) → `waitForServiceStable` (1200 s)'],
              ['Builder image', '`registry.axismaxlife.com/maven:3.9-eclipse-temurin-21`; `mvn dependency:go-offline`, then `mvn -B clean package -DskipTests`'],
              ['Runtime image', '`registry.axismaxlife.com/axismaxlife/golden-images/java:21`; `yum -y update` plus `unzip`/`procps`'],
              ['Artifact', '`target/Alt-fin-services-*.jar` copied to `/app/app.jar`'],
              ['Process', 'Runs as `appuser`; `CMD java -jar app.jar`'],
              ['Maintainer label', 'portal.support@maxlifeinsurance.com'],
              ['Runtime config', 'Spring profile `uat`: `application-uat.properties` / SSM'],
              ['Logs', 'CloudWatch'],
            ],
          },
          { type: 'pipeline' },
          { type: 'runtime' },
          {
            type: 'table',
            columns: ['#', 'Severity', 'Finding'],
            rows: [
              ['1', 'High', '`mvn -B clean package -DskipTests` in the image build; tests never run in the pipeline'],
              ['2', 'High', 'No JVM `-Xms`/`-Xmx` or container memory flags in `CMD java -jar app.jar`'],
              ['3', 'Medium', 'No Docker `HEALTHCHECK`; relies on ECS/ALB health checks'],
              ['4', 'Medium', 'Base images use floating tags, not pinned digests'],
              ['5', 'Medium', 'Unpinned `yum -y update` in the runtime stage'],
              ['6', 'Low', '`NOTIFICATION=false`; pipeline failures are not notified'],
              ['7', 'Positive', 'Multi-stage build, non-root `appuser`, images from private registry'],
            ],
          },
          {
            type: 'note',
            tone: 'warning',
            title: 'Tracked findings',
            text: 'Findings 1–6 are tracked in Known Risks as risks 7–12.',
          },
        ],
      },
    ],
  },
];

export const getApiById = (id) => apiDetailsLibrary.find((api) => api.id === id) || apiDetailsLibrary[0];
