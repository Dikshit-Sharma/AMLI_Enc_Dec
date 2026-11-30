import { cipherLayoutForContent, countFields, isComplexType, toClassName, toFolderName, toPackagePath, toPascalCase } from './model.js';

function stringValue(value) {
  return JSON.stringify(String(value ?? ''));
}

function normalizeSimple(value) {
  return String(value || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

function safeName(value) {
  const name = String(value || 'field').replace(/[^a-zA-Z0-9_$]/g, '_');
  return /^[0-9]/.test(name) ? `field${name}` : name;
}

function javaType(field) {
  if (field.javaType === 'Custom') return String(field.customType || 'Object');
  if (field.javaType === 'Enum') return 'String';
  return String(field.javaType || 'String');
}

function sharedBeanAlias(type, config) {
  if (['Header', 'MessageInfo', 'HttpInfo'].includes(type)) return type;
  const common = config.basic.commonPackage || config.basic.basePackage;
  const aliases = {
    [`${common}.beans.Header`]: 'Header',
    [`${common}.beans.MessageInfo`]: 'MessageInfo',
    [`${common}.beans.HttpInfo`]: 'HttpInfo',
  };
  return aliases[type] || '';
}

function displayType(field, config) {
  const type = javaType(field);
  return sharedBeanAlias(type, config) || type;
}

function needsJsonProperty(field, config) {
  return safeName(field.name) !== String(field.name) && !displayType(field, config).match(/^(Header|MessageInfo|HttpInfo)$/);
}

function nestedTypeName(field) {
  return `${toPascalCase(field.name)}Data`;
}

function dtoFieldType(field, config) {
  const type = javaType(field);
  if (type === 'Object') return nestedTypeName(field);
  if (type === 'List<Object>') return `List<${nestedTypeName(field)}>`;
  return displayType(field, config);
}

function importsForFields(fields, imports, config) {
  fields.forEach((field) => {
    const type = javaType(field);
    const alias = sharedBeanAlias(type, config);
    if (alias) imports.add(`${config.basic.commonPackage || config.basic.basePackage}.beans.${alias}`);
    if (type.includes('List<')) imports.add('java.util.List');
    if (type.includes('BigDecimal')) imports.add('java.math.BigDecimal');
    if (type.includes('LocalDate')) imports.add('java.time.LocalDate');
    if (type.includes('LocalDateTime')) imports.add('java.time.LocalDateTime');
    if (type.includes('Date') && !type.includes('LocalDate')) imports.add('java.util.Date');
    if (field.children?.length) importsForFields(field.children, imports, config);
  });
}

function emitNestedClasses(fields, indent, imports, config) {
  const pad = ' '.repeat(indent);
  const blocks = [];
  fields.forEach((field) => {
    if (!isComplexType(field.javaType)) return;
    const className = nestedTypeName(field);
    const lines = [];
    lines.push(`${pad}@Data`);
    lines.push(`${pad}@NoArgsConstructor`);
    lines.push(`${pad}@AllArgsConstructor`);
    lines.push(`${pad}public static class ${className} implements Serializable {`);
    lines.push(`${pad}    private static final long serialVersionUID = 1L;`);
    field.children.forEach((child) => {
      const childType = dtoFieldType(child, config);
      const rawChildType = javaType(child);
      const childName = safeName(child.name);
      const childAlias = sharedBeanAlias(rawChildType, config);
      if (childAlias) imports.add(`${config.basic.commonPackage || config.basic.basePackage}.beans.${childAlias}`);
      if (childType.includes('BigDecimal')) imports.add('java.math.BigDecimal');
      if (childType.includes('LocalDate')) imports.add('java.time.LocalDate');
      if (childType.includes('LocalDateTime')) imports.add('java.time.LocalDateTime');
      if (childType.includes('Date') && !childType.includes('LocalDate')) imports.add('java.util.Date');
      if (childType.includes('List<')) imports.add('java.util.List');
      const required = child.mandatory ? ', requiredMode = Schema.RequiredMode.REQUIRED' : '';
      lines.push(`${pad}    @Schema(description = ${stringValue(child.description || child.name)}, example = ${stringValue(child.example || '')}${required})`);
      if (needsJsonProperty(child, config)) lines.push(`${pad}    @JsonProperty(${stringValue(child.name)})`);
      lines.push(`${pad}    private ${childType} ${childName};`);
    });
    const childBlocks = emitNestedClasses(field.children, indent + 4, imports, config);
    if (childBlocks) lines.push(childBlocks);
    lines.push(`${pad}}`);
    blocks.push(lines.join('\n'));
  });
  return blocks.join('\n\n');
}

function dtoFile(config, className, packageName, fields, description) {
  const imports = new Set(['java.io.Serializable', 'com.fasterxml.jackson.annotation.JsonProperty', 'io.swagger.v3.oas.annotations.media.Schema', 'lombok.AllArgsConstructor', 'lombok.Data', 'lombok.NoArgsConstructor']);
  importsForFields(fields, imports, config);
  const lines = [
    `package ${packageName};`,
    '',
    ...Array.from(imports).sort().map((item) => `import ${item};`),
    '',
    `@Data`,
    `@NoArgsConstructor`,
    `@AllArgsConstructor`,
    `@Schema(name = ${stringValue(className)}, description = ${stringValue(description)})`,
    `public class ${className} implements Serializable {`,
    '    private static final long serialVersionUID = 1L;',
  ];
  fields.forEach((field) => {
    const type = dtoFieldType(field, config);
    const name = safeName(field.name);
    const required = field.mandatory ? ', requiredMode = Schema.RequiredMode.REQUIRED' : '';
    lines.push(`    @Schema(description = ${stringValue(field.description || field.name)}, example = ${stringValue(field.example || '')}${required})`);
    if (needsJsonProperty(field, config)) lines.push(`    @JsonProperty(${stringValue(field.name)})`);
    lines.push(`    private ${type} ${name};`);
  });
  const nested = emitNestedClasses(fields, 4, imports, config);
  if (nested) lines.push('', nested);
  lines.push('}');
  return lines.join('\n');
}

function envelopeFields(config, kind) {
  const env = config.envelopes;
  const requestPlainHeader = ['request-body', 'both'].includes(config.security.headerSource);
  const requestPayloadFields = requestPlainHeader
    ? (config.structures.apiRequestPayload || []).filter((field) => field.javaType !== 'Header')
    : config.structures.apiRequestPayload || [];
  const responsePayloadFields = config.structures.apiResponsePayload || [];
  const headerField = (name) => ({ name, javaType: 'Header', mandatory: true, description: 'SOA header' });
  const msgInfoField = (name) => ({ name, javaType: 'MessageInfo', mandatory: true, description: 'Outcome' });
  if (kind === 'requestEnc') {
    return [{
      name: env.apiRequestRoot,
      javaType: 'Object',
      mandatory: true,
      description: 'Encrypted request envelope',
      children: [
        ...(requestPlainHeader ? [headerField(env.apiRequestHeader)] : []),
        { name: env.apiRequestPayload, javaType: 'String', mandatory: true, description: 'AES-GCM ciphertext' },
      ],
    }];
  }
  if (kind === 'requestDec') {
    return [{
      name: env.apiRequestRoot,
      javaType: 'Object',
      mandatory: true,
      description: 'Decrypted request envelope',
      children: [
        headerField(env.apiRequestHeader),
        { name: env.apiRequestPayload, javaType: 'Object', mandatory: true, description: 'Decrypted request payload', children: requestPayloadFields },
      ],
    }];
  }
  const responseHeaderFields = [headerField(env.apiResponseHeader)];
  const responseMsgFields = [msgInfoField(env.apiResponseMsgInfo)];
  if (kind === 'responseEnc') {
    return [{
      name: env.apiResponseRoot,
      javaType: 'Object',
      mandatory: true,
      description: 'Encrypted response envelope',
      children: [
        ...responseHeaderFields,
        ...responseMsgFields,
        { name: env.apiResponsePayload, javaType: 'String', mandatory: true, description: 'AES-GCM ciphertext or empty string' },
      ],
    }];
  }
  return [{
    name: env.apiResponseRoot,
    javaType: 'Object',
    mandatory: true,
    description: 'Decrypted response envelope',
    children: [
      ...responseHeaderFields,
      ...responseMsgFields,
      { name: env.apiResponsePayload, javaType: 'Object', description: 'Decrypted response payload', children: responsePayloadFields },
    ],
  }];
}

function backendEnvelopeFields(config) {
  const env = config.envelopes;
  return [{
    name: env.backendRequestRoot,
    javaType: 'Object',
    mandatory: true,
    description: 'Encrypted backend request envelope',
    children: [
      {
        name: env.backendRequestHeader,
        javaType: 'Object',
        mandatory: true,
        description: 'Backend header',
        children: [{ name: env.backendRequestCorrelation, javaType: 'String', mandatory: true, description: 'Correlation identifier' }],
      },
      { name: env.backendRequestPayload, javaType: 'String', mandatory: true, description: 'AES-GCM ciphertext' },
    ],
  }];
}

function backendResponseEnvelopeFields(config) {
  const env = config.envelopes;
  return [{
    name: env.backendResponseRoot,
    javaType: 'Object',
    description: 'Encrypted backend response envelope',
    children: [{ name: env.backendResponsePayload, javaType: 'String', description: 'AES-GCM ciphertext' }],
  }];
}

function controllerFile(config, names, commonPackage, rootPackage, packageName) {
  const httpAppId = config.security.requestHeaderMode === 'http-appid';
  const headerParam = httpAppId ? ', @RequestHeader Map<String, String> headers' : '';
  const callParam = httpAppId ? ', headers' : '';
  return [
    `package ${packageName};`,
    '',
    httpAppId ? 'import java.util.Map;' : '',
    'import org.springframework.http.MediaType;',
    'import org.springframework.http.ResponseEntity;',
    'import org.springframework.web.bind.annotation.PostMapping;',
    'import org.springframework.web.bind.annotation.RequestBody;',
    httpAppId ? 'import org.springframework.web.bind.annotation.RequestHeader;' : '',
    'import org.springframework.web.bind.annotation.RestController;',
    `import ${rootPackage}.request.${names.requestEnc};`,
    `import ${rootPackage}.response.${names.responseEnc};`,
    `import ${rootPackage}.service.${names.service};`,
    'import io.swagger.v3.oas.annotations.Operation;',
    'import io.swagger.v3.oas.annotations.responses.ApiResponse;',
    'import io.swagger.v3.oas.annotations.responses.ApiResponses;',
    'import io.swagger.v3.oas.annotations.tags.Tag;',
    '',
    '@RestController',
    `@Tag(name = ${stringValue(config.basic.apiName)}, description = ${stringValue(`${config.basic.jira} ${config.basic.apiName}`)})`,
    `public class ${names.controller} {`,
    '',
    `    private final ${names.service} ${safeName(config.basic.serviceBean)};`,
    '',
    `    public ${names.controller}(${names.service} ${safeName(config.basic.serviceBean)}) {`,
    `        this.${safeName(config.basic.serviceBean)} = ${safeName(config.basic.serviceBean)};`,
    '    }',
    '',
    '    @Operation(summary = "handle", description = ' + stringValue(`${config.basic.jira} | ${config.basic.description}`) + ')',
    '    @ApiResponses({',
    '            @ApiResponse(responseCode = "200", description = "Success or mapped backend failure"),',
    '            @ApiResponse(responseCode = "400", description = "Validation failure"),',
    '            @ApiResponse(responseCode = "500", description = "Internal failure") })',
    `    @PostMapping(value = ${stringValue(config.basic.endpoint)}, produces = MediaType.APPLICATION_JSON_VALUE)`,
    `    public ResponseEntity<${names.responseEnc}> handle(@RequestBody ${names.requestEnc} request${headerParam}) {`,
    `        return ${safeName(config.basic.serviceBean)}.handle(request${callParam});`,
    '    }',
    '}',
  ].join('\n');
}

function serviceInterfaceFile(config, names, rootPackage) {
  const httpAppId = config.security.requestHeaderMode === 'http-appid';
  return [
    `package ${rootPackage}.service;`,
    '',
    httpAppId ? 'import java.util.Map;' : '',
    'import org.springframework.http.ResponseEntity;',
    `import ${rootPackage}.request.${names.requestEnc};`,
    `import ${rootPackage}.response.${names.responseEnc};`,
    '',
    `public interface ${names.service} {`,
    '',
    `    ResponseEntity<${names.responseEnc}> handle(${names.requestEnc} request${httpAppId ? ', Map<String, String> headers' : ''});`,
    '}',
  ].join('\n');
}

function typeCheck(javaType) {
  if (javaType === 'Integer' || javaType === 'Long') return '%NODE%.isIntegralNumber()';
  if (javaType === 'Double' || javaType === 'BigDecimal') return '%NODE%.isNumber()';
  if (javaType === 'Boolean') return '%NODE%.isBoolean()';
  if (javaType === 'Object' || javaType === 'List<Object>' || javaType === 'Custom') return '%NODE%.isObject()';
  if (javaType.startsWith('List<')) return '%NODE%.isArray()';
  return '%NODE%.isTextual()';
}

function emitValidation(fields, path, indent) {
  const counter = { value: 1 };
  return fields.map((field) => emitValidationField(field, path, indent, counter)).join('\n');
}

function emitValidationField(field, path, indent, counter) {
  const pad = ' '.repeat(indent);
  const variable = `node${counter.value++}`;
  const fieldPath = `${path}/${field.name.replace(/~/g, '~0').replace(/\//g, '~1')}`;
  const javaType = field.javaType === 'Custom' ? field.customType : field.javaType;
  const check = typeCheck(javaType).replaceAll('%NODE%', variable);
  const lines = [];
  lines.push(`${pad}JsonNode ${variable} = payload.at(${stringValue(fieldPath)});`);
  if (field.mandatory) {
    lines.push(`${pad}if (${variable}.isMissingNode() || ${variable}.isNull()) return failure(Constants.MSG600, Constants.MSG600DESC);`);
    lines.push(`${pad}if (!${check}) return failure(Constants.MSG600, Constants.MSG600DESC);`);
    if (javaType === 'String' || javaType === 'Enum' || javaType.includes('Date')) {
      lines.push(`${pad}if (StringUtils.isBlank(${variable}.asText())) return failure(Constants.MSG600, Constants.MSG600DESC);`);
    }
    emitValidationRules(lines, field, variable, pad);
  } else {
    lines.push(`${pad}if (!${variable}.isMissingNode() && !${variable}.isNull()) {`);
    lines.push(`${pad}    if (!${check}) return failure(Constants.MSG600, Constants.MSG600DESC);`);
    if (javaType === 'String' || javaType === 'Enum' || javaType.includes('Date')) {
      lines.push(`${pad}    if (StringUtils.isNotBlank(${variable}.asText())) {`);
      emitValidationRules(lines, field, variable, `${pad}        `);
      lines.push(`${pad}    }`);
    } else {
      emitValidationRules(lines, field, variable, `${pad}    `);
    }
    lines.push(`${pad}}`);
  }
  if (field.children?.length) {
    const childPath = field.javaType === 'List<Object>' ? `${fieldPath}/0` : fieldPath;
    field.children.forEach((child) => lines.push(emitValidationField(child, childPath, indent, counter)));
  }
  return lines.join('\n');
}

function emitValidationRules(lines, field, variable, pad) {
  if (field.minLength !== '' && field.minLength !== undefined) {
    lines.push(`${pad}if (${variable}.asText().length() < ${Number(field.minLength)}) return failure(Constants.MSG600, Constants.MSG600DESC);`);
  }
  if (field.maxLength !== '' && field.maxLength !== undefined) {
    lines.push(`${pad}if (${variable}.asText().length() > ${Number(field.maxLength)}) return failure(Constants.MSG600, Constants.MSG600DESC);`);
  }
  if (field.pattern) {
    lines.push(`${pad}if (!Pattern.matches(${stringValue(field.pattern)}, ${variable}.asText())) return failure(Constants.MSG600, Constants.MSG600DESC);`);
  }
  if (field.enumValues) {
    const values = field.enumValues.split(',').map((value) => value.trim()).filter(Boolean);
    lines.push(`${pad}if (!Arrays.asList(${values.map(stringValue).join(', ')}).contains(${variable}.asText())) return failure(Constants.MSG600, Constants.MSG600DESC);`);
  }
  if (field.min !== '' && field.min !== undefined) {
    lines.push(`${pad}if (${variable}.asLong() < ${Number(field.min)}) return failure(Constants.MSG600, Constants.MSG600DESC);`);
  }
  if (field.max !== '' && field.max !== undefined) {
    lines.push(`${pad}if (${variable}.asLong() > ${Number(field.max)}) return failure(Constants.MSG600, Constants.MSG600DESC);`);
  }
}

function sourcePathValue(field) {
  if (field.sourcePath) return field.sourcePath;
  if (isComplexType(field.javaType)) return '';
  return `/${field.name}`;
}

function fieldsAtPath(fields, path) {
  const segments = String(path || '').replace(/^\//, '').split('/').filter(Boolean);
  let current = fields || [];
  segments.forEach((segment) => {
    const name = segment.replace(/~1/g, '/').replace(/~0/g, '~');
    const match = current.find((field) => String(field.name) === name);
    current = match?.children || [];
  });
  return current;
}

function validationFields(config) {
  const fromEnvelope = fieldsAtPath(config.structures.apiRequestEnvelope, config.envelopes.apiRequestDecryptedPayloadPath);
  const fields = fromEnvelope.length ? fromEnvelope : (config.structures.apiRequestPayload || []);
  return fields.filter((field) => !['Header', 'MessageInfo', 'HttpInfo'].includes(field.javaType));
}

function emitMappingField(field, target, source, header, indent, counter) {
  const pad = ' '.repeat(indent);
  const path = sourcePathValue(field);
  const javaType = field.javaType === 'Custom' ? field.customType : field.javaType;
  const index = counter.value++;
  const lines = [];
  if (field.javaType === 'Object') {
    if (!(field.children || []).length && field.sourcePath) {
      lines.push(`${pad}JsonNode source${index} = resolveNode(${source}, ${header}, ${stringValue(path)});`);
      lines.push(`${pad}if (!source${index}.isMissingNode() && !source${index}.isNull()) ${target}.set(${stringValue(field.name)}, source${index}.deepCopy());`);
      return lines.join('\n');
    }
    lines.push(`${pad}JsonNode child${index} = resolveNode(${source}, ${header}, ${stringValue(path)});`);
    lines.push(`${pad}if (!child${index}.isMissingNode() && child${index}.isObject()) {`);
    lines.push(`${pad}    ObjectNode childOut${index} = ${target}.putObject(${stringValue(field.name)});`);
    field.children.forEach((child) => lines.push(emitMappingField(child, `childOut${index}`, `child${index}`, header, indent + 4, counter)));
    lines.push(`${pad}}`);
    return lines.join('\n');
  }
  if (field.javaType === 'List<Object>') {
    lines.push(`${pad}ArrayNode list${index} = ${target}.putArray(${stringValue(field.name)});`);
    lines.push(`${pad}for (JsonNode item${index} : resolveArray(${source}, ${header}, ${stringValue(path)})) {`);
    lines.push(`${pad}    if (item${index}.isObject()) {`);
    lines.push(`${pad}        ObjectNode itemOut${index} = list${index}.addObject();`);
    field.children.forEach((child) => lines.push(emitMappingField(child, `itemOut${index}`, `item${index}`, header, indent + 8, counter)));
    lines.push(`${pad}    }`);
    lines.push(`${pad}}`);
    return lines.join('\n');
  }
  if (field.javaType.startsWith('List<')) {
    lines.push(`${pad}ArrayNode list${index} = ${target}.putArray(${stringValue(field.name)});`);
    lines.push(`${pad}for (JsonNode item${index} : resolveArray(${source}, ${header}, ${stringValue(path)})) {`);
    if (field.javaType === 'List<Integer>' || field.javaType === 'List<Long>') lines.push(`${pad}    list${index}.add(item${index}.asLong());`);
    else if (field.javaType === 'List<String>') lines.push(`${pad}    list${index}.add(item${index}.asText());`);
    else lines.push(`${pad}    list${index}.add(item${index});`);
    lines.push(`${pad}}`);
    return lines.join('\n');
  }
  const defaultValue = field.defaultValue || '';
  const text = `resolveText(${source}, ${header}, ${stringValue(path)}, ${stringValue(defaultValue)})`;
  if (javaType === 'Integer') lines.push(`${pad}${target}.put(${stringValue(field.name)}, parseInteger(${text}));`);
  else if (javaType === 'Long') lines.push(`${pad}${target}.put(${stringValue(field.name)}, parseLong(${text}));`);
  else if (javaType === 'Double') lines.push(`${pad}${target}.put(${stringValue(field.name)}, parseDouble(${text}));`);
  else if (javaType === 'BigDecimal') lines.push(`${pad}${target}.put(${stringValue(field.name)}, parseDecimal(${text}));`);
  else if (javaType === 'Boolean') lines.push(`${pad}${target}.put(${stringValue(field.name)}, parseBoolean(${text}));`);
  else lines.push(`${pad}${target}.put(${stringValue(field.name)}, ${text});`);
  return lines.join('\n');
}

function emitMapping(fields, target, source, header, indent) {
  const counter = { value: 1 };
  return fields.map((field) => emitMappingField(field, target, source, header, indent, counter)).join('\n');
}

function emitMappedFields(mappings, target, source, header, indent) {
  return (mappings || []).filter((mapping) => String(mapping.source || '').trim() && String(mapping.target || '').trim()).map((mapping) => {
    const pad = ' '.repeat(indent);
    const sourceHeader = header || 'null';
    return `${pad}putMappedValue(${target}, ${stringValue(mapping.target)}, resolveNode(${source}, ${sourceHeader}, ${stringValue(mapping.source)}));`;
  }).join('\n');
}

function asBoolean(value) {
  return value === true || value === 'true';
}

function placementFlag(cipher, key, side) {
  if (cipher[key] !== undefined) return asBoolean(cipher[key]);
  if (key === 'headerInCipher' || key === 'msgInfoInCipher') {
    return cipher.content.includes(key === 'headerInCipher' ? 'header' : 'msg-info');
  }
  if (key === 'headerOutsideCipher') return side !== 'apiRequest';
  return side.endsWith('Response');
}

function cipherFor(config, side) {
  const current = config.cipher?.[side] || {};
  const root = side.endsWith('Request') ? 'request' : 'response';
  return { ...cipherLayoutForContent(current.content || 'payload-only', root), ...current };
}

function sourceKindFor(field) {
  if (field.sourceKind) return field.sourceKind;
  const name = normalizeSimple(field.name);
  if (field.javaType === 'Header' || name.includes('header')) return 'header';
  if (field.javaType === 'MessageInfo' || name.includes('msginfo') || name === 'statusinfo') return 'msgInfo';
  if (field.javaType === 'String' && /payload|cipher|encrypt/.test(name)) return 'cipher';
  return 'decrypted';
}

function assemblyEntries(fields, parentPath = '') {
  return (fields || []).flatMap((field) => {
    const path = `${parentPath}/${field.name}`;
    const kind = sourceKindFor(field);
    if (['header', 'msgInfo', 'cipher'].includes(kind) || !(field.children || []).length) {
      return [{ path, kind, sourcePath: field.sourcePath || path }];
    }
    return assemblyEntries(field.children, path);
  });
}

function pathIsWithin(path, root) {
  const normalizedPath = String(path || '');
  const normalizedRoot = String(root || '').replace(/\/$/, '');
  return !!normalizedRoot && (normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}/`));
}

function emitEnvelopeAssembly(fields, target, source, values, indent) {
  let entries = assemblyEntries(fields);
  const headerPath = values.headerPath || '';
  const msgInfoPath = values.msgInfoPath || '';
  if (values.includeHeader === false) entries = entries.filter((entry) => entry.kind !== 'header');
  if (values.includeMsgInfo === false) entries = entries.filter((entry) => entry.kind !== 'msgInfo');
  if (values.includeHeader && values.header) {
    entries = entries.filter((entry) => !(entry.kind === 'header' && pathIsWithin(entry.path, headerPath)));
    if (headerPath) entries.push({ path: headerPath, kind: 'header', sourcePath: headerPath });
  }
  if (values.includeMsgInfo && values.msgInfo) {
    entries = entries.filter((entry) => !(entry.kind === 'msgInfo' && pathIsWithin(entry.path, msgInfoPath)));
    if (msgInfoPath) entries.push({ path: msgInfoPath, kind: 'msgInfo', sourcePath: msgInfoPath });
  }
  return entries.map((entry) => {
    const pad = ' '.repeat(indent);
    if (entry.kind === 'header' && values.header) return `${pad}putMappedValue(${target}, ${stringValue(headerPath || entry.path)}, ${values.header});`;
    if (entry.kind === 'msgInfo' && values.msgInfo) return `${pad}putMappedValue(${target}, ${stringValue(msgInfoPath || entry.path)}, ${values.msgInfo});`;
    if (entry.kind === 'cipher' && values.cipher) return `${pad}putMappedValue(${target}, ${stringValue(values.cipherPath || entry.path)}, objectMapper.getNodeFactory().textNode(${values.cipher}));`;
    return `${pad}putMappedValue(${target}, ${stringValue(entry.path)}, resolveNode(${source}, null, ${stringValue(entry.sourcePath)}));`;
  }).filter(Boolean).join('\n');
}

function emitCipherPlain(cipher, payloadNode, headerExpression, msgInfoExpression, indent, prefix) {
  const pad = ' '.repeat(indent);
  const targetNode = `${prefix}Node`;
  const content = cipher.content || 'payload-only';
  const headerInside = cipher.headerInCipher === undefined ? content.includes('header') : asBoolean(cipher.headerInCipher);
  const msgInfoInside = cipher.msgInfoInCipher === undefined ? content.includes('msg-info') : asBoolean(cipher.msgInfoInCipher);
  const lines = [
    `${pad}ObjectNode ${targetNode} = objectMapper.createObjectNode();`,
  ];
  if (!cipher.payloadPath) {
    lines.push(`${pad}if (${payloadNode} != null && ${payloadNode}.isObject()) ${targetNode}.setAll((ObjectNode) ${payloadNode});`);
    lines.push(`${pad}if (${payloadNode} != null && !${payloadNode}.isObject()) ${targetNode}.put("payload", ${payloadNode}.asText());`);
  } else {
    lines.push(`${pad}putMappedValue(${targetNode}, ${stringValue(cipher.payloadPath)}, ${payloadNode});`);
  }
  if (headerInside && cipher.headerPath && headerExpression) {
    lines.push(`${pad}putMappedValue(${targetNode}, ${stringValue(cipher.headerPath)}, ${headerExpression});`);
  }
  if (msgInfoInside && cipher.msgInfoPath && msgInfoExpression) {
    lines.push(`${pad}putMappedValue(${targetNode}, ${stringValue(cipher.msgInfoPath)}, ${msgInfoExpression});`);
  }
  lines.push(`${pad}String ${prefix}Plain = ${targetNode}.toString();`);
  return lines.join('\n');
}

function serviceImplFile(config, names, commonPackage, rootPackage) {
  const env = config.envelopes;
  const security = config.security;
  const httpAppId = security.requestHeaderMode === 'http-appid';
  const requestCipher = cipherFor(config, 'apiRequest');
  const responseCipher = cipherFor(config, 'apiResponse');
  const backendRequestCipher = cipherFor(config, 'backendRequest');
  const backendResponseCipher = cipherFor(config, 'backendResponse');
  const requestEncryptedCipherPath = requestCipher.encryptedCipherPath || '/request/payload';
  const requestEncryptedHeaderPath = requestCipher.encryptedHeaderPath || '/request/header';
  const apiResponseDecryptedPayloadPath = responseCipher.decryptedPayloadPath || env.apiResponseDecryptedPayloadPath || '';
  const backendRequestEncryptedCipherPath = backendRequestCipher.encryptedCipherPath || '/request/payload';
  const backendResponseEncryptedCipherPath = backendResponseCipher.encryptedCipherPath || env.backendResponseEncryptedPayloadPath || '/response/payload';
  const responseCall = (status, message, plainPayload, responseNode = 'null') => `buildResponse(header, ${status}, ${message}, ${plainPayload}, ${responseNode})`;
  const responseCipherPlain = emitCipherPlain(responseCipher, 'apiPayload', 'headerNode', 'msgInfoNode', 12, 'responseCipher');
  const responseEnvelopeAssembly = emitEnvelopeAssembly(config.structures.apiResponseEncryptedEnvelope, 'encryptedNode', 'responseFields', {
    header: 'headerNode',
    msgInfo: 'msgInfoNode',
    cipher: 'cipherText',
    headerPath: responseCipher.encryptedHeaderPath || '',
    msgInfoPath: responseCipher.encryptedMsgInfoPath || '/response/msgInfo',
    cipherPath: responseCipher.encryptedCipherPath || '/response/payload',
    includeHeader: placementFlag(responseCipher, 'headerOutsideCipher', 'apiResponse'),
    includeMsgInfo: placementFlag(responseCipher, 'msgInfoOutsideCipher', 'apiResponse'),
  }, 8);
  const backendCipherPlain = emitCipherPlain(backendRequestCipher, 'backendPayload', 'backendHeaderNode', 'objectMapper.createObjectNode()', 16, 'backendCipher');
  const backendEnvelopeAssembly = emitEnvelopeAssembly(config.structures.backendRequestEncryptedEnvelope, 'backendEncryptedNode', 'backendDecryptedNode', {
    header: 'backendHeaderNode',
    msgInfo: 'objectMapper.createObjectNode()',
    cipher: 'backendCipherText',
    headerPath: backendRequestCipher.encryptedHeaderPath || '/request/header',
    cipherPath: backendRequestEncryptedCipherPath,
    includeHeader: placementFlag(backendRequestCipher, 'headerOutsideCipher', 'backendRequest'),
    includeMsgInfo: placementFlag(backendRequestCipher, 'msgInfoOutsideCipher', 'backendRequest'),
  }, 16);
  const errorEntries = config.errors.map((item) => `        ERROR_DESCRIPTIONS.put(${Number(item.status)}, ${stringValue(item.description)});`).join('\n');
  const validation = emitValidation(validationFields(config), '', 12);
  const backendMapping = config.mappings?.request?.length
    ? emitMappedFields(config.mappings.request, 'backendDecryptedNode', 'decryptedRoot', 'headerNode', 12)
    : emitMapping(config.structures.backendRequestPayload, 'backendDecryptedNode', 'payloadNode', 'headerNode', 12);
  const responseMapping = config.mappings?.response?.length
    ? emitMappedFields(config.mappings.response, 'apiDecryptedNode', 'backendNode', null, 12)
    : emitMapping(config.structures.apiResponsePayload, 'apiDecryptedNode', 'backendNode', null, 12);
  const dbBlock = asBoolean(config.database.enabled)
    ? [
        '            dao.execute(' + stringValue(config.database.procedure) + ', payloadNode);',
        '            if (dao.lastResult() == null) {',
        `                return ${responseCall('HttpStatus.OK', 'failure(Constants.DATA_NOT_FOUND, Constants.DATA_NOT_FOUND_FROM_BACKEND)', '""')};`,
        '            }',
      ].join('\n')
    : '';
  const headerValidation = httpAppId
    ? [
        '            MessageInfo headerFailure = FormatUtility.headerValidation(',
        '                    StringUtils.split(StringUtils.defaultString(allowedAppIds), \';\'),',
        '                    header.getSoaAppId(), header.getSoaCorrelationId(), appIdFromHttp(headers));',
        '            if (headerFailure != null) {',
        `                return ${responseCall('HttpStatus.BAD_REQUEST', 'headerFailure', '""')};`,
        '            }',
      ].join('\n')
    : [
        '            if (StringUtils.isAnyBlank(header.getSoaCorrelationId(), header.getSoaAppId())) {',
        `                return ${responseCall('HttpStatus.BAD_REQUEST', 'failure(Constants.MSG600, Constants.EMPTYHEADERS)', '""')};`,
        '            }',
        '            boolean appAllowed = Arrays.stream(StringUtils.defaultString(allowedAppIds).split(";"))',
        '                    .map(String::trim).filter(id -> !id.isEmpty())',
        '                    .anyMatch(header.getSoaAppId().trim()::equalsIgnoreCase);',
        '            if (!appAllowed) {',
        `                return ${responseCall('HttpStatus.BAD_REQUEST', `failure(Constants.MSG600, ${stringValue(security.appIdHeaderName + ' not allowed')})`, '""')};`,
        '            }',
      ].join('\n');
  const decryptedPayloadPath = requestCipher.decryptedPayloadPath || (httpAppId ? String(env.apiRequestDecryptedPayloadPath || '/request/payload') : '');
  const decryptedHeaderPath = requestCipher.decryptedHeaderPath || String(security.headerPath || env.apiRequestDecryptedHeaderPath || '/request/header');
  const mdcHeader = [
    '            MDC.put(Constants.SOA_CORRELATION_ID, StringUtils.defaultString(header.getSoaCorrelationId()));',
    '            MDC.put(Constants.SOA_APP_ID, StringUtils.defaultString(header.getSoaAppId()));',
  ];
  const configuredCheck = ['            if (StringUtils.isAnyBlank(apiKey, allowedAppIds)) return serverFailure(header);'];
  const earlyHeaderValidation = httpAppId ? [] : [...mdcHeader, ...configuredCheck, headerValidation];
  const lateHeaderValidation = httpAppId
    ? [
        `            header = headerFromNode(decryptedRoot, ${stringValue(decryptedHeaderPath)});`,
        ...mdcHeader,
        ...configuredCheck,
        headerValidation,
      ]
    : [];

  return [
    `package ${rootPackage}.serviceimpl;`,
    '',
    'import java.io.IOException;',
    'import java.math.BigDecimal;',
    'import java.nio.charset.StandardCharsets;',
    'import java.security.GeneralSecurityException;',
    'import java.time.LocalDate;',
    'import java.time.LocalDateTime;',
    'import java.util.ArrayList;',
    'import java.util.Arrays;',
    'import java.util.Base64;',
    'import java.util.Date;',
    'import java.util.HashMap;',
    'import java.util.List;',
    'import java.util.Map;',
    'import java.util.Objects;',
    'import java.util.regex.Pattern;',
    'import org.apache.commons.lang3.StringUtils;',
    'import org.slf4j.MDC;',
    'import org.springframework.beans.factory.annotation.Autowired;',
    'import org.springframework.beans.factory.annotation.Value;',
    'import org.springframework.http.HttpStatus;',
    'import org.springframework.http.ResponseEntity;',
    'import org.springframework.stereotype.Service;',
    `import ${commonPackage}.beans.Header;`,
    `import ${commonPackage}.beans.HttpInfo;`,
    `import ${commonPackage}.beans.MessageInfo;`,
    `import ${commonPackage}.exception.GenericCustomException;`,
    `import ${commonPackage}.util.Constants;`,
    `import ${commonPackage}.util.EncryptionDecryptionUtil;`,
    httpAppId ? `import ${commonPackage}.util.FormatUtility;` : '',
    `import ${commonPackage}.util.HttpUtils;`,
    `import ${rootPackage}.request.${names.requestEnc};`,
    `import ${rootPackage}.response.${names.responseEnc};`,
    `import ${rootPackage}.service.${names.service};`,
    'import com.fasterxml.jackson.core.JsonProcessingException;',
    'import com.fasterxml.jackson.databind.JsonNode;',
    'import com.fasterxml.jackson.databind.ObjectMapper;',
    'import com.fasterxml.jackson.databind.node.ArrayNode;',
    'import com.fasterxml.jackson.databind.node.ObjectNode;',
    'import lombok.extern.slf4j.Slf4j;',
    '',
    '@Service',
    '@Slf4j',
    `public class ${names.serviceImpl} implements ${names.service} {`,
    '',
    '    private static final Map<Integer, String> ERROR_DESCRIPTIONS = new HashMap<>();',
    '    static {',
    errorEntries,
    '    }',
    '',
    '    private final ObjectMapper objectMapper;',
    asBoolean(config.database.enabled) ? `    private final ${names.dao} dao;` : '',
    `    @Value(${stringValue(security.apiKeyPlaceholder)}) private String apiKey;`,
    asBoolean(config.security.backendEncryption) ? `    @Value(${stringValue(security.backendKeyPlaceholder)}) private String backendKey;` : '',
    `    @Value(${stringValue(security.allowedAppIdsPlaceholder)}) private String allowedAppIds;`,
    asBoolean(config.backend.enabled) ? `    @Value(${stringValue(config.backend.urlPlaceholder)}) private String backendUrl;` : '',
    asBoolean(config.backend.enabled) ? `    @Value(${stringValue(config.backend.apiKeyPlaceholder)}) private String backendApiKey;` : '',
    asBoolean(config.backend.enabled) ? `    @Value(${stringValue(config.backend.timeoutPlaceholder)}) private String backendTimeout;` : '',
    asBoolean(config.database.enabled) ? `    @Value(${stringValue(config.database.datasourcePlaceholder)}) private String datasource;` : '',
    '',
    asBoolean(config.database.enabled)
      ? `    @Autowired public ${names.serviceImpl}(ObjectMapper objectMapper, ${names.dao} dao) {\n        this.objectMapper = objectMapper;\n        this.dao = dao;\n    }`
      : `    public ${names.serviceImpl}(ObjectMapper objectMapper) {\n        this.objectMapper = objectMapper;\n    }`,
    '',
    `    @Override`,
    `    public ResponseEntity<${names.responseEnc}> handle(${names.requestEnc} request${httpAppId ? ', Map<String, String> headers' : ''}) {`,
    '        long startMs = System.currentTimeMillis();',
    '        JsonNode encryptedRequestNode = request == null ? objectMapper.createObjectNode() : objectMapper.valueToTree(request);',
    httpAppId ? '        Header header = new Header();' : `        Header header = headerFromNode(encryptedRequestNode, ${stringValue(requestEncryptedHeaderPath)});`,
    '        MDC.put(Constants.API_NAME, ' + stringValue(toPascalCase(config.basic.apiName)) + ');',
    '        try {',
    ...earlyHeaderValidation,
    `            String encryptedPayload = resolveText(encryptedRequestNode, null, ${stringValue(requestEncryptedCipherPath)}, "");`,
    `            if (StringUtils.isBlank(encryptedPayload)) return ${responseCall('HttpStatus.BAD_REQUEST', 'failure(Constants.MSG600, Constants.MSG600DESC)', '""')};`,
    '            String decryptedJson = decrypt(encryptedPayload, apiKey);',
    `            if (decryptedJson == null) return ${responseCall('HttpStatus.BAD_REQUEST', 'failure(Constants.MSG600, Constants.DECRYPT_MSG)', '""')};`,
    '            JsonNode decryptedRoot = readObject(decryptedJson);',
    `            if (decryptedRoot == null) return ${responseCall('HttpStatus.BAD_REQUEST', 'failure(Constants.MSG600, Constants.MSG600DESC)', '""')};`,
    ...lateHeaderValidation,
    `            JsonNode payloadNode = resolveNode(decryptedRoot, null, ${stringValue(decryptedPayloadPath)});`,
    '            if (payloadNode == null || payloadNode.isMissingNode() || payloadNode.isNull()) payloadNode = decryptedRoot;',
    asBoolean(config.flow.validateFields) ? '            MessageInfo fieldFailure = validatePayload(payloadNode);' : '',
    asBoolean(config.flow.validateFields) ? `            if (fieldFailure != null) return ${responseCall('HttpStatus.BAD_REQUEST', 'fieldFailure', '""')};` : '',
    '            JsonNode headerNode = objectMapper.valueToTree(header);',
    dbBlock,
    asBoolean(config.backend.enabled) ? '            ResponseEntity<' + names.responseEnc + '> backendOutcome = callBackendAndMap(header, decryptedRoot, headerNode);' : '',
    asBoolean(config.backend.enabled) ? '            return backendOutcome;' : `            return ${responseCall('HttpStatus.OK', 'success()', 'payloadNode.toString()')};`,
    '        } catch (RuntimeException e) {',
    '            log.error("Unexpected failure", e);',
    '            return serverFailure(header);',
    '        } finally {',
    '            log.info("END duration: {}ms", System.currentTimeMillis() - startMs);',
    '            MDC.clear();',
    '        }',
    '    }',
    '',
    asBoolean(config.backend.enabled) ? [
      `    private ResponseEntity<${names.responseEnc}> callBackendAndMap(Header header, JsonNode decryptedRoot, JsonNode headerNode) {`,
      '        if (StringUtils.isAnyBlank(backendUrl, backendApiKey, backendTimeout)) return serverFailure(header);',
      '        try {',
      '            String backendBody = buildBackendBody(decryptedRoot, headerNode);',
      '            Map<String, String> requestData = new HashMap<>();',
      `            requestData.put(Constants.CONTENT_TYPE, ${stringValue(config.backend.contentType)});`,
      `            requestData.put(Constants.XAPIKEY, backendApiKey);`,
      '            requestData.put(Constants.SOABACKENDTIMEOUT, backendTimeout);',
      '            requestData.put(Constants.BODY, backendBody);',
      '            HttpInfo info = HttpUtils.makeHttpCall(requestData, backendUrl);',
      '            JsonNode backendNode = buildBackendDecryptedNode(info != null ? info.getResponse() : null);',
      `            if (backendNode == null) return ${responseCall('HttpStatus.INTERNAL_SERVER_ERROR', 'failure(Constants.MSG500, Constants.CUSTOM_ERROR_MESSAGE_BACKEND)', '""')};`,
      '            String failureDescription = ERROR_DESCRIPTIONS.get(info.getCode());',
      '            if (failureDescription != null) {',
      `                JsonNode failurePayload = resolveNode(backendNode, null, ${stringValue(backendResponseCipher.decryptedPayloadPath || env.backendResponseDecryptedPayloadPath || '')});`,
      `                return ${responseCall('HttpStatus.OK', 'failure(String.valueOf(info.getCode()), failureDescription)', 'failurePayload == null ? "" : failurePayload.toString()', 'backendNode')};`,
      '            }',
      '            ObjectNode apiDecryptedNode = objectMapper.createObjectNode();',
      responseMapping,
      `            JsonNode apiPayload = resolveNode(apiDecryptedNode, null, ${stringValue(apiResponseDecryptedPayloadPath)});`,
      '            if (apiPayload == null || apiPayload.isMissingNode() || apiPayload.isNull()) apiPayload = apiDecryptedNode;',
      `            return ${responseCall('HttpStatus.OK', 'success()', 'apiPayload.toString()', 'apiDecryptedNode')};`,
      '        } catch (GenericCustomException | RuntimeException e) {',
      '            log.error("Backend call failed", e);',
      `            return ${responseCall('HttpStatus.INTERNAL_SERVER_ERROR', 'failure(Constants.MSG500, Constants.CUSTOM_ERROR_MESSAGE_BACKEND)', '""')};`,
      '        }',
      '    }',
      '',
      '    private String buildBackendBody(JsonNode decryptedRoot, JsonNode headerNode) {',
      '        ObjectNode backendDecryptedNode = objectMapper.createObjectNode();',
      backendMapping,
      asBoolean(config.security.backendEncryption)
        ? [
            '            try {',
            `                JsonNode backendPayload = resolveNode(backendDecryptedNode, null, ${stringValue(backendRequestCipher.decryptedPayloadPath || env.backendRequestDecryptedPayloadPath || '')});`,
            '                if (backendPayload == null || backendPayload.isMissingNode() || backendPayload.isNull()) backendPayload = backendDecryptedNode;',
            `                JsonNode backendHeaderNode = resolveNode(backendDecryptedNode, null, ${stringValue(backendRequestCipher.decryptedHeaderPath || backendRequestCipher.headerPath || env.backendRequestDecryptedHeaderPath || '/request/header')});`,
            '                if (backendHeaderNode == null || backendHeaderNode.isMissingNode() || backendHeaderNode.isNull()) backendHeaderNode = objectMapper.createObjectNode();',
            backendCipherPlain,
            '                String backendCipherText = encrypt(backendCipherPlain, backendKey);',
            '                ObjectNode backendEncryptedNode = objectMapper.createObjectNode();',
            backendEnvelopeAssembly,
            '                return backendEncryptedNode.toString();',
            '            } catch (GeneralSecurityException e) {',
            '                return null;',
            '            }',
          ].join('\n')
        : '        return backendDecryptedNode.toString();',
      '    }',
      '',
      '    private JsonNode buildBackendDecryptedNode(String body) {',
      '        JsonNode root = readObject(body);',
      '        if (root == null) return null;',
      '        ObjectNode result = objectMapper.createObjectNode();',
      '        if (root.isObject()) result.setAll((ObjectNode) root);',
      asBoolean(config.security.backendEncryption)
        ? [
            `            String cipher = resolveText(root, null, ${stringValue(backendResponseEncryptedCipherPath)}, "");`,
            '            if (StringUtils.isBlank(cipher)) return result;',
            '            String plain = decrypt(cipher, backendKey);',
            '            JsonNode plainNode = readObject(plain);',
            '            if (plainNode == null) return result;',
            `            JsonNode backendPlainPayload = resolveNode(plainNode, null, ${stringValue(backendResponseCipher.payloadPath || '')});`,
            '            if (backendPlainPayload == null || backendPlainPayload.isMissingNode() || backendPlainPayload.isNull()) backendPlainPayload = plainNode;',
            `            putMappedValue(result, ${stringValue(backendResponseCipher.decryptedPayloadPath || env.backendResponseDecryptedPayloadPath || '/payload')}, backendPlainPayload);`,
            ...(backendResponseCipher.headerPath ? [
              `            JsonNode backendPlainHeader = resolveNode(plainNode, null, ${stringValue(backendResponseCipher.headerPath)});`,
              `            putMappedValue(result, ${stringValue(backendResponseCipher.decryptedHeaderPath || env.backendResponseDecryptedHeaderPath || '/header')}, backendPlainHeader);`,
            ] : []),
            ...(backendResponseCipher.msgInfoPath ? [
              `            JsonNode backendPlainMsgInfo = resolveNode(plainNode, null, ${stringValue(backendResponseCipher.msgInfoPath)});`,
              `            putMappedValue(result, ${stringValue(backendResponseCipher.decryptedMsgInfoPath || '/msgInfo')}, backendPlainMsgInfo);`,
            ] : []),
            '            return result;',
          ].join('\n')
        : '        return result;',
      '    }',
    ].join('\n') : '',
    '',
    '    private static void putMappedValue(ObjectNode target, String path, JsonNode value) {',
    '        if (target == null || value == null || value.isMissingNode() || value.isNull() || StringUtils.isBlank(path)) return;',
    '        String[] parts = path.replaceAll("^/", "").split("/");',
    '        ObjectNode current = target;',
    '        for (int i = 0; i < parts.length - 1; i++) {',
    '            String name = parts[i].replace("~1", "/").replace("~0", "~");',
    '            JsonNode child = current.get(name);',
    '            if (child == null || !child.isObject()) child = current.putObject(name);',
    '            current = (ObjectNode) child;',
    '        }',
    '        String leaf = parts[parts.length - 1].replace("~1", "/").replace("~0", "~");',
    '        current.set(leaf, value.deepCopy());',
    '    }',
    '',
    httpAppId
      ? [
          '    private String appIdFromHttp(Map<String, String> headers) {',
          '        if (headers == null) return "";',
          `        String expected = normalizeHeaderKey(${stringValue(normalizeSimple(security.appIdHeaderName))});`,
          '        for (Map.Entry<String, String> entry : headers.entrySet()) {',
          '            if (expected.equals(normalizeHeaderKey(entry.getKey()))) return StringUtils.defaultString(entry.getValue());',
          '        }',
          '        return "";',
          '    }',
          '',
          '    private static String normalizeHeaderKey(String key) {',
          '        return StringUtils.defaultString(key).replaceAll("[^a-zA-Z0-9]", "").toLowerCase();',
          '    }',
        ].join('\n')
      : '',
    '',
    '    private Header headerFromNode(JsonNode envelope, String path) {',
    '        JsonNode node = resolveNode(envelope, null, path);',
    '        Header header = new Header();',
    '        if (node != null && node.isObject()) {',
    '            header.setSoaCorrelationId(firstText(node, "soaCorrelationId", "correlationId"));',
    '            header.setSoaAppId(firstText(node, "soaAppId"));',
    '        }',
    '        return header;',
    '    }',
    '',
    '    private static String firstText(JsonNode node, String... keys) {',
    '        for (String key : keys) {',
    '            JsonNode value = node.path(key);',
    '            if (!value.isMissingNode() && !value.isNull() && StringUtils.isNotBlank(value.asText())) return value.asText();',
    '        }',
    '        return "";',
    '    }',
    '',
    '    private MessageInfo validatePayload(JsonNode payload) {',
    '        if (payload == null || !payload.isObject()) return failure(Constants.MSG600, Constants.MSG600DESC);',
    validation,
    '        return null;',
    '    }',
    '',
    `    private ResponseEntity<${names.responseEnc}> serverFailure(Header header) {`,
    `        return ${responseCall('HttpStatus.INTERNAL_SERVER_ERROR', 'failure(Constants.MSG500, Constants.MSG500DESC)', '""')};`,
    '    }',
    '',
    `    private ResponseEntity<${names.responseEnc}> buildResponse(Header header, HttpStatus status, MessageInfo msgInfo, String plainPayload, JsonNode responseFieldsNode) {`,
    '        HttpStatus outcome = status;',
    '        MessageInfo outcomeInfo = msgInfo;',
    '        String cipherText = "";',
    '        JsonNode responseFields = responseFieldsNode != null && responseFieldsNode.isObject() ? responseFieldsNode : objectMapper.createObjectNode();',
    `        JsonNode apiPayload = resolveNode(responseFields, null, ${stringValue(apiResponseDecryptedPayloadPath)});`,
    '        if (apiPayload == null || apiPayload.isMissingNode() || apiPayload.isNull()) {',
    '            apiPayload = readObject(plainPayload);',
    '            if (apiPayload == null) apiPayload = objectMapper.getNodeFactory().textNode(plainPayload);',
    '        }',
    `        putMappedValue((ObjectNode) responseFields, ${stringValue(apiResponseDecryptedPayloadPath)}, apiPayload);`,
    '        JsonNode headerNode = objectMapper.valueToTree(header);',
    '        JsonNode msgInfoNode = objectMapper.valueToTree(outcomeInfo);',
    '        try {',
    responseCipherPlain,
    '            if (StringUtils.isNotBlank(responseCipherPlain)) cipherText = encrypt(responseCipherPlain, apiKey);',
    '        } catch (GeneralSecurityException e) {',
    '            log.error("Response encryption failed", e);',
    '            outcome = HttpStatus.INTERNAL_SERVER_ERROR;',
    '            outcomeInfo = failure(Constants.MSG500, Constants.ENCRYPT_MSG);',
    '            msgInfoNode = objectMapper.valueToTree(outcomeInfo);',
    '            cipherText = "";',
    '        }',
    '        ObjectNode encryptedNode = objectMapper.createObjectNode();',
    responseEnvelopeAssembly,
    '        try {',
    `            ${names.responseEnc} response = objectMapper.treeToValue(encryptedNode, ${names.responseEnc}.class);`,
    `            return ResponseEntity.status(outcome).body(response);`,
    '        } catch (JsonProcessingException e) {',
    '            log.error("Response mapping failed", e);',
    `            return ResponseEntity.<${names.responseEnc}>status(outcome).body(null);`,
    '        }',
    '    }',
    '',
    '    private static MessageInfo success() {',
    '        return new MessageInfo(Constants.SUCCESS_MSG_CODE, Constants.SUCCESS, Constants.SUCCESS);',
    '    }',
    '',
    '    private static MessageInfo failure(String code, String description) {',
    '        return new MessageInfo(code, Constants.FAILURE, description);',
    '    }',
    '',
    '    private JsonNode resolveNode(JsonNode payload, JsonNode header, String path) {',
    '        if (StringUtils.isBlank(path)) return payload;',
    '        if ("payload".equals(path)) return payload;',
    '        if (path.startsWith("header.")) return header == null ? null : header.path(path.substring(7));',
    '        if (path.startsWith("payload.")) return payload.at("/" + path.substring(8).replace(".", "/"));',
    '        if (path.startsWith("/")) return payload.at(path);',
    '        return payload.at("/" + path.replace(".", "/"));',
    '    }',
    '',
    '    private String resolveText(JsonNode payload, JsonNode header, String path, String defaultValue) {',
    '        JsonNode node = resolveNode(payload, header, path);',
    '        return node == null || node.isMissingNode() || node.isNull() ? defaultValue : node.asText();',
    '    }',
    '',
    '    private ArrayNode resolveArray(JsonNode payload, JsonNode header, String path) {',
    '        JsonNode node = resolveNode(payload, header, path);',
    '        ArrayNode empty = objectMapper.createArrayNode();',
    '        return node != null && node.isArray() ? (ArrayNode) node : empty;',
    '    }',
    '',
    '    private static Integer parseInteger(String value) {',
    '        return StringUtils.isBlank(value) ? null : Integer.valueOf(value);',
    '    }',
    '',
    '    private static Long parseLong(String value) {',
    '        return StringUtils.isBlank(value) ? null : Long.valueOf(value);',
    '    }',
    '',
    '    private static Double parseDouble(String value) {',
    '        return StringUtils.isBlank(value) ? null : Double.valueOf(value);',
    '    }',
    '',
    '    private static BigDecimal parseDecimal(String value) {',
    '        return StringUtils.isBlank(value) ? null : new BigDecimal(value);',
    '    }',
    '',
    '    private static Boolean parseBoolean(String value) {',
    '        return StringUtils.isBlank(value) ? null : Boolean.valueOf(value);',
    '    }',
    '',
    '    private JsonNode readObject(String text) {',
    '        try {',
    '            return StringUtils.isBlank(text) ? null : objectMapper.readTree(text);',
    '        } catch (JsonProcessingException e) {',
    '            return null;',
    '        }',
    '    }',
    '',
    '    private static String encrypt(String plain, String base64Key) throws GeneralSecurityException {',
    '        return EncryptionDecryptionUtil.encrypt(plain, Base64.getDecoder().decode(base64Key));',
    '    }',
    '',
    '    private static String decrypt(String cipher, String base64Key) {',
    '        try {',
    '            return new String(EncryptionDecryptionUtil.decrypt(Base64.getDecoder().decode(cipher), Base64.getDecoder().decode(base64Key)), StandardCharsets.UTF_8);',
    '        } catch (GeneralSecurityException | IllegalArgumentException e) {',
    '            return null;',
    '        }',
    '    }',
    '}',
  ].filter((line) => line !== '').join('\n');
}

function daoFiles(config, names, commonPackage, rootPackage) {
  const interfaceFile = [
    `package ${rootPackage}.dao;`,
    '',
    'import com.fasterxml.jackson.databind.JsonNode;',
    '',
    `public interface ${names.dao} {`,
    '    void execute(String procedure, JsonNode payload);',
    '    JsonNode lastResult();',
    '}',
  ].join('\n');
  const implFile = [
    `package ${rootPackage}.daoimpl;`,
    '',
    'import java.util.HashMap;',
    'import java.util.Map;',
    'import org.springframework.beans.factory.annotation.Value;',
    'import org.springframework.jdbc.core.JdbcTemplate;',
    'import org.springframework.stereotype.Repository;',
    `import ${rootPackage}.dao.${names.dao};`,
    'import com.fasterxml.jackson.databind.JsonNode;',
    '',
    '@Repository',
    `public class ${names.daoImpl} implements ${names.dao} {`,
    '',
    '    private final JdbcTemplate jdbcTemplate;',
    `    @Value(${stringValue(config.database.datasourcePlaceholder)}) private String datasource;`,
    '    private JsonNode lastResult;',
    '',
    `    public ${names.daoImpl}(JdbcTemplate jdbcTemplate) {`,
    '        this.jdbcTemplate = jdbcTemplate;',
    '    }',
    '',
    '    @Override',
    '    public void execute(String procedure, JsonNode payload) {',
    '        Map<String, Object> parameters = new HashMap<>();',
    '        payload.fields().forEachRemaining(entry -> parameters.put(entry.getKey(), entry.getValue().asText()));',
    '        jdbcTemplate.call(connection -> connection.prepareCall(procedure), parameters);',
    '        this.lastResult = payload;',
    '    }',
    '',
    '    @Override',
    '    public JsonNode lastResult() {',
    '        return lastResult;',
    '    }',
    '}',
  ].join('\n');
  return { interfaceFile, implFile };
}

export function generateApiFiles(config) {
  config = {
    ...config,
    structures: {
      ...config.structures,
      apiRequestEncryptedEnvelope: config.structures?.apiRequestEncryptedEnvelope || envelopeFields(config, 'requestEnc'),
      apiRequestEnvelope: config.structures?.apiRequestEnvelope || envelopeFields(config, 'requestDec'),
      apiResponseEncryptedEnvelope: config.structures?.apiResponseEncryptedEnvelope || envelopeFields(config, 'responseEnc'),
      apiResponseEnvelope: config.structures?.apiResponseEnvelope || envelopeFields(config, 'responseDec'),
      backendRequestEncryptedEnvelope: config.structures?.backendRequestEncryptedEnvelope || backendEnvelopeFields(config),
      backendResponseEncryptedEnvelope: config.structures?.backendResponseEncryptedEnvelope || backendResponseEnvelopeFields(config),
    },
  };
  const names = {
    controller: toClassName(config, 'Controller'),
    service: toClassName(config, 'Service'),
    serviceImpl: toClassName(config, 'ServiceImpl'),
    requestEnc: toClassName(config, 'RequestEnc'),
    requestDec: toClassName(config, 'RequestDec'),
    responseEnc: toClassName(config, 'ResponseEnc'),
    responseDec: toClassName(config, 'ResponseDec'),
    backendRequest: toClassName(config, 'BackendRequest'),
    backendRequestEnc: toClassName(config, 'BackendRequestEnc'),
    backendResponse: toClassName(config, 'BackendResponse'),
    backendResponseEnc: toClassName(config, 'BackendResponseEnc'),
    backendRequestPlain: toClassName(config, 'BackendRequestPlain'),
    backendResponsePlain: toClassName(config, 'BackendResponsePlain'),
    dao: toClassName(config, 'Dao'),
    daoImpl: toClassName(config, 'DaoImpl'),
  };
  const commonPackage = config.basic.commonPackage || config.basic.basePackage;
  const rootPackage = `${config.basic.basePackage}.${toFolderName(config.basic.apiFolder || config.basic.apiName)}`;
  const folderRoot = toPackagePath(rootPackage);
  const files = {};
  const put = (path, content, sourceRoot = 'src/main/java') => {
    files[`${sourceRoot}/${folderRoot}/${path}`] = `${content}\n`;
  };

  put(`controller/${names.controller}.java`, controllerFile(config, names, commonPackage, rootPackage, `${rootPackage}.controller`));
  put(`service/${names.service}.java`, serviceInterfaceFile(config, names, rootPackage));
  put(`serviceimpl/${names.serviceImpl}.java`, serviceImplFile(config, names, commonPackage, rootPackage));
  put(`request/${names.requestEnc}.java`, dtoFile(config, names.requestEnc, `${rootPackage}.request`, config.structures.apiRequestEncryptedEnvelope || envelopeFields(config, 'requestEnc'), `${config.basic.jira} encrypted request`));
  put(`request/${names.requestDec}.java`, dtoFile(config, names.requestDec, `${rootPackage}.request`, config.structures.apiRequestEnvelope || envelopeFields(config, 'requestDec'), `${config.basic.jira} decrypted request`));
  put(`response/${names.responseEnc}.java`, dtoFile(config, names.responseEnc, `${rootPackage}.response`, config.structures.apiResponseEncryptedEnvelope || envelopeFields(config, 'responseEnc'), `${config.basic.jira} encrypted response`));
  put(`response/${names.responseDec}.java`, dtoFile(config, names.responseDec, `${rootPackage}.response`, config.structures.apiResponseEnvelope || envelopeFields(config, 'responseDec'), `${config.basic.jira} decrypted response`));

  if (asBoolean(config.backend.enabled)) {
    put(`request/backend/${names.backendRequest}.java`, dtoFile(config, names.backendRequest, `${rootPackage}.request.backend`, config.structures.backendRequestPayload, `${config.basic.jira} backend request payload`));
    put(`response/backend/${names.backendResponse}.java`, dtoFile(config, names.backendResponse, `${rootPackage}.response.backend`, config.structures.backendResponsePayload, `${config.basic.jira} backend response payload`));
    if (asBoolean(config.security.backendEncryption)) {
      put(`request/backend/${names.backendRequestEnc}.java`, dtoFile(config, names.backendRequestEnc, `${rootPackage}.request.backend`, config.structures.backendRequestEncryptedEnvelope || backendEnvelopeFields(config), `${config.basic.jira} encrypted backend request`));
      put(`response/backend/${names.backendResponseEnc}.java`, dtoFile(config, names.backendResponseEnc, `${rootPackage}.response.backend`, config.structures.backendResponseEncryptedEnvelope || backendResponseEnvelopeFields(config), `${config.basic.jira} encrypted backend response`));
    } else {
      put(`request/backend/${names.backendRequestPlain}.java`, dtoFile(config, names.backendRequestPlain, `${rootPackage}.request.backend`, config.structures.backendPlainEnvelope, `${config.basic.jira} plain backend envelope`));
      put(`response/backend/${names.backendResponsePlain}.java`, dtoFile(config, names.backendResponsePlain, `${rootPackage}.response.backend`, config.structures.backendResponsePlainEnvelope, `${config.basic.jira} plain backend response envelope`));
    }
  }

  if (asBoolean(config.database.enabled)) {
    const dao = daoFiles(config, names, commonPackage, rootPackage);
    put(`dao/${names.dao}.java`, dao.interfaceFile);
    put(`daoimpl/${names.daoImpl}.java`, dao.implFile);
  }

  files['config/api-generator-config.json'] = `${JSON.stringify(config, null, 2)}\n`;
  return { files, folderRoot, names, fieldCount: countFields(config.structures.apiRequestPayload) + countFields(config.structures.apiResponsePayload) };
}
