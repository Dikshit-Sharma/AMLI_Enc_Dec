import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiDetailsLibrary } from './apiDetailsLibrary';
import { logAnalyticsEvent } from './firebase';
import './ApiDetails.css';

const DIAGRAM_META = {
  architecture: {
    title: 'Request architecture',
    description: 'Gateway authentication, service routing, validation and encrypted backend call.',
  },
  sequence: {
    title: 'Request sequence',
    description: 'Twelve-step flow from POSV to WelNext and back.',
  },
  decision: {
    title: 'Decision flow',
    description: 'Main pipeline with every early-exit failure branch.',
  },
  crypto: {
    title: 'AES-GCM message layout',
    description: 'Decoded Base64 payload: IV, ciphertext and authentication tag.',
  },
  pipeline: {
    title: 'CI/CD pipeline',
    description: 'Git to Jenkins to ECR, then ECS task and service updates.',
  },
  runtime: {
    title: 'Runtime deployment',
    description: 'AWS account layout from POSV through API Gateway to ECS and WelNext.',
  },
};

const anchorFor = (apiId, sectionId) => `${apiId}-${sectionId}`;

function flatten(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(flatten).join(' ');
  if (value && typeof value === 'object') return Object.values(value).map(flatten).join(' ');
  return '';
}

function Highlight({ text, query }) {
  const value = String(text ?? '');
  if (!query) return value;
  const needle = query.toLowerCase();
  const lower = value.toLowerCase();
  const output = [];
  let position = 0;
  let match = lower.indexOf(needle, position);
  while (match !== -1) {
    if (match > position) output.push(value.slice(position, match));
    output.push(<mark className="api-mark" key={`${match}-${output.length}`}>{value.slice(match, match + needle.length)}</mark>);
    position = match + needle.length;
    match = lower.indexOf(needle, position);
  }
  output.push(value.slice(position));
  return output;
}

function InlineText({ value, query }) {
  const text = String(value ?? '');
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <>
      {tokens.map((token, index) => {
        if (token.startsWith('`') && token.endsWith('`')) {
          return <code className="api-inline-code" key={index}><Highlight text={token.slice(1, -1)} query={query} /></code>;
        }
        if (token.startsWith('**') && token.endsWith('**')) {
          return <strong key={index}><Highlight text={token.slice(2, -2)} query={query} /></strong>;
        }
        return <React.Fragment key={index}><Highlight text={token} query={query} /></React.Fragment>;
      })}
    </>
  );
}

function StatusPill({ value }) {
  const code = String(value);
  const tone = code === '200' ? 'success' : code === '400' || code === '600' || code === '401' || code === '404' || code === '409' || code === '429' ? 'warning' : 'danger';
  return <span className={`api-status-pill ${tone}`}>{code}</span>;
}

function TableBlock({ block, query }) {
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState({ index: null, direction: 'asc' });

  const plain = (value) => String(value ?? '').replace(/`/g, '').replace(/\*\*/g, '').toLowerCase();

  const rows = useMemo(() => {
    let list = block.rows.map((cells, index) => ({ cells, index }));
    if (filter.trim()) {
      const needle = filter.trim().toLowerCase();
      list = list.filter((row) => row.cells.some((cell) => plain(cell).includes(needle)));
    }
    if (sort.index !== null) {
      list = [...list].sort((a, b) => {
        const result = plain(a.cells[sort.index]).localeCompare(plain(b.cells[sort.index]));
        return sort.direction === 'asc' ? result : -result;
      });
    }
    return list;
  }, [block.rows, filter, sort]);

  const toggleSort = (index) => {
    setSort((previous) => previous.index === index
      ? { index, direction: previous.direction === 'asc' ? 'desc' : 'asc' }
      : { index, direction: 'asc' });
  };

  const renderCell = (cell, column) => {
    if ((column === 'HTTP' || column === 'msgCode') && /^\d{3}$/.test(String(cell))) {
      return <StatusPill value={cell} />;
    }
    return <InlineText value={cell} query={query} />;
  };

  return (
    <div className="api-table-block">
      {block.filterable && (
        <div className="api-table-filter-row">
          <input
            type="search"
            className="api-table-filter"
            value={filter}
            placeholder={`Filter ${block.columns[0].toLowerCase()}…`}
            aria-label={`Filter ${block.columns.join(', ')}`}
            onChange={(event) => setFilter(event.target.value)}
          />
          <span>{rows.length} of {block.rows.length} rows</span>
        </div>
      )}
      <div className="api-table-wrap">
        <table className="api-table">
          <thead>
            <tr>
              {block.columns.map((column, index) => (
                <th
                  key={column}
                  aria-sort={sort.index === index ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                >
                  <button type="button" onClick={() => toggleSort(index)}>
                    <span>{column}</span>
                    <span className="api-sort-indicator">{sort.index === index ? (sort.direction === 'asc' ? '↑' : '↓') : '↕'}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.index}>
                {row.cells.map((cell, index) => (
                  <td key={index}>{renderCell(cell, block.columns[index])}</td>
                ))}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={block.columns.length} className="api-table-empty">No matching rows.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CodeBlock({ block }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(block.code);
      setCopied(true);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = block.code;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
      } catch {
        setCopied(false);
      }
      document.body.removeChild(textarea);
    }
    setTimeout(() => setCopied(false), 1800);
    logAnalyticsEvent('api_details_copy_code', { api_id: 'soa-1973-call-event', title: block.title || 'code' });
  };

  return (
    <div className="api-code-block">
      <div className="api-code-head">
        <span>{block.title || 'Example'}</span>
        <div>
          {block.language && <span className="api-code-language">{block.language}</span>}
          <button type="button" className="api-code-copy" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
      </div>
      <pre className="api-code"><code>{block.code}</code></pre>
    </div>
  );
}

function NoteBlock({ block, query }) {
  const paragraphs = Array.isArray(block.text) ? block.text : [block.text];
  return (
    <div className={`api-note ${block.tone || 'info'}`}>
      {block.title && <div className="api-note-title"><InlineText value={block.title} query={query} /></div>}
      {paragraphs.map((paragraph, index) => (
        <p key={index}><InlineText value={paragraph} query={query} /></p>
      ))}
    </div>
  );
}

function ListBlock({ block, query }) {
  const Tag = block.ordered ? 'ol' : 'ul';
  return (
    <div className="api-list-block">
      {block.title && <h3 className="api-block-title"><InlineText value={block.title} query={query} /></h3>}
      <Tag className="api-list">
        {block.items.map((item, index) => (
          <li key={index}><InlineText value={item} query={query} /></li>
        ))}
      </Tag>
    </div>
  );
}

function ArchitectureDiagram() {
  const chain = [
    { title: 'POSV', subtitle: 'consumer', tone: 'blue' },
    { title: 'AWS API Gateway', subtitle: 'x-api-key + Bearer authorizer', tone: 'violet' },
    { title: 'CallEventController', subtitle: 'POST /ume/callevent · routing only', tone: 'green' },
    { title: 'CallEventServiceImpl', subtitle: 'STEP 1 – STEP 5', tone: 'green' },
    { title: 'WelNext', subtitle: 'backend', tone: 'rose' },
  ];
  const support = [
    { title: 'EncryptionDecryptionUtil', subtitle: 'encrypt / decrypt / log masking', tone: 'amber' },
    { title: 'HttpUtils.makeHttpCall', subtitle: 'POST, x-api-key, timeout', tone: 'amber' },
    { title: 'application-uat.properties / SSM', subtitle: 'appids, keys, URL, API key, timeout', tone: 'slate' },
    { title: 'CloudWatch Logs', subtitle: 'START/END, masked payloads, MDC fields', tone: 'slate' },
  ];
  return (
    <div className="api-arch">
      <div className="api-arch-chain">
        {chain.map((node, index) => (
          <React.Fragment key={node.title}>
            <div className={`api-flow-node ${node.tone}`}>
              <strong>{node.title}</strong>
              <span>{node.subtitle}</span>
            </div>
            {index < chain.length - 1 && <span className="api-flow-arrow" aria-hidden="true">→</span>}
          </React.Fragment>
        ))}
      </div>
      <div className="api-arch-support">
        {support.map((node) => (
          <div className={`api-support-node ${node.tone}`} key={node.title}>
            <strong>{node.title}</strong>
            <span>{node.subtitle}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SequenceDiagram() {
  const steps = [
    ['POSV → Controller', 'POST /ume/callevent with SOA-key ciphertext'],
    ['Controller → ServiceImpl', 'handleCallEvent(request)'],
    ['ServiceImpl → self', 'STEP 1: header, appId allow-list, payload, config'],
    ['ServiceImpl → EncryptionUtil', 'decrypt(payload, SOA key)'],
    ['EncryptionUtil → ServiceImpl', 'plaintext call-event JSON'],
    ['ServiceImpl → self', 'STEP 2: four mandatory non-blank string fields'],
    ['ServiceImpl → EncryptionUtil', 'encrypt(four fields, backend key)'],
    ['EncryptionUtil → ServiceImpl', 'backend-key ciphertext'],
    ['ServiceImpl → WelNext', 'makeHttpCall with correlationId, x-api-key and timeout'],
    ['WelNext → ServiceImpl', 'HTTP code plus response payload or plain JSON'],
    ['ServiceImpl → EncryptionUtil', 'decrypt backend key, retain fields, encrypt SOA key'],
    ['ServiceImpl → POSV', 'ResponseEntity with header, msgInfo and encrypted payload'],
  ];
  return (
    <div className="api-sequence">
      {steps.map(([route, text], index) => (
        <div className="api-sequence-row" key={index}>
          <span className="api-sequence-number">{index + 1}</span>
          <span className="api-sequence-route">{route}</span>
          <span className="api-sequence-text">{text}</span>
        </div>
      ))}
      <div className="api-sequence-footnote">Single WelNext call, no retry. MDC is cleared in finally after step 12.</div>
    </div>
  );
}

function DecisionDiagram() {
  const flow = [
    ['Request received', 'MDC set, START logged', '—'],
    ['STEP 1 validateRequest', 'envelope, header, allow-list, payload, config', '400 / 600 or 500 / 500'],
    ['STEP 2a decryptPayload', 'AES decrypt with SOA key', '400 / 600 DECRYPT_MSG'],
    ['STEP 2b validatePayload', 'JSON object with four non-blank strings', '400 / 600 validation'],
    ['STEP 3 buildBackendRequest', 'encrypt four fields with backend key', '500 / 500 ENCRYPT_MSG'],
    ['STEP 4 callBackend', 'makeHttpCall, once', '500 / 500 backend error'],
    ['STEP 5 readBackendResponse', 'decrypt backend payload or use plain JSON', '500 / 500 or mapped WelNext failure'],
    ['buildResponse', 'encrypt with SOA key, log outcome', '500 / 500 ENCRYPT_MSG'],
    ['Return envelope', 'END logged, MDC.clear()', '—'],
  ];
  return (
    <div className="api-decision">
      {flow.map(([step, detail, failure], index) => (
        <div className="api-decision-row" key={step}>
          <div className="api-decision-step">
            <span className="api-decision-index">{index + 1}</span>
            <div>
              <strong>{step}</strong>
              <span>{detail}</span>
            </div>
          </div>
          <div className={`api-decision-failure ${failure === '—' ? 'silent' : ''}`}>
            <span>{failure === '—' ? 'Continue' : 'On failure'}</span>
            <strong>{failure === '—' ? 'next step' : failure}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}

function CryptoDiagram() {
  const segments = [
    { label: 'IV', detail: '12 bytes', tone: 'blue' },
    { label: 'Ciphertext', detail: 'same length as UTF-8 plaintext', tone: 'green' },
    { label: 'GCM tag', detail: '16 bytes · 128 bits', tone: 'rose' },
  ];
  return (
    <div className="api-crypto">
      <div className="api-crypto-label">Decoded Base64 message</div>
      <div className="api-crypto-bytes">
        {segments.map((segment) => (
          <div className={`api-crypto-segment ${segment.tone}`} key={segment.label}>
            <strong>{segment.label}</strong>
            <span>{segment.detail}</span>
          </div>
        ))}
      </div>
      <div className="api-crypto-footer">Base64( IV || ciphertext || tag )</div>
    </div>
  );
}

function PipelineDiagram() {
  const first = [
    ['Git', 'alt_fin_services'],
    ['Jenkins', 'universalPipeline'],
    ['Docker', 'BUILD → TAG'],
    ['ECR', 'soa-uat-alt-fin-repo'],
  ];
  const second = [
    ['updateTaskDefinition', 'new image tag'],
    ['updateService', 'forceNewDeployment=true'],
    ['waitForServiceStable', 'timeout 1200 s'],
  ];
  return (
    <div className="api-pipeline">
      <div className="api-pipeline-row">
        {first.map(([title, subtitle], index) => (
          <React.Fragment key={title}>
            <div className="api-flow-node slate"><strong>{title}</strong><span>{subtitle}</span></div>
            {index < first.length - 1 && <span className="api-flow-arrow" aria-hidden="true">→</span>}
          </React.Fragment>
        ))}
      </div>
      <div className="api-pipeline-row">
        {second.map(([title, subtitle], index) => (
          <React.Fragment key={title}>
            <div className="api-flow-node green"><strong>{title}</strong><span>{subtitle}</span></div>
            {index < second.length - 1 && <span className="api-flow-arrow" aria-hidden="true">→</span>}
          </React.Fragment>
        ))}
      </div>
      <div className="api-pipeline-note">ENVIRONMENT_NAME=uat · VAULT_INJECT=false · NOTIFICATION=false</div>
    </div>
  );
}

function RuntimeDiagram() {
  const chain = [
    ['POSV', 'consumer'],
    ['API Gateway', 'x-api-key + Bearer'],
    ['VPC link / ALB', 'private entry'],
    ['ECS service', 'app.jar · profile uat'],
    ['WelNext', 'backend'],
  ];
  return (
    <div className="api-runtime">
      <div className="api-runtime-boundary">AWS account 568336462943 · ap-south-1 (Mumbai)</div>
      <div className="api-pipeline-row">
        {chain.map(([title, subtitle], index) => (
          <React.Fragment key={title}>
            <div className={`api-flow-node ${title === 'WelNext' ? 'rose' : 'blue'}`}>
              <strong>{title}</strong>
              <span>{subtitle}</span>
            </div>
            {index < chain.length - 1 && <span className="api-flow-arrow" aria-hidden="true">→</span>}
          </React.Fragment>
        ))}
      </div>
      <div className="api-runtime-support">
        <div className="api-support-node slate"><strong>ECR</strong><span>soa-uat-alt-fin-repo</span></div>
        <div className="api-support-node slate"><strong>SSM</strong><span>application-uat.properties</span></div>
        <div className="api-support-node slate"><strong>CloudWatch</strong><span>logs and outcome metrics</span></div>
      </div>
    </div>
  );
}

function DiagramBody({ type }) {
  if (type === 'architecture') return <ArchitectureDiagram />;
  if (type === 'sequence') return <SequenceDiagram />;
  if (type === 'decision') return <DecisionDiagram />;
  if (type === 'crypto') return <CryptoDiagram />;
  if (type === 'pipeline') return <PipelineDiagram />;
  return <RuntimeDiagram />;
}

function DiagramBlock({ type, onOpen }) {
  const meta = DIAGRAM_META[type];
  return (
    <div className="api-diagram">
      <div className="api-diagram-head">
        <div>
          <h3 className="api-block-title">{meta.title}</h3>
          <p>{meta.description}</p>
        </div>
        <button type="button" className="api-ghost-button" onClick={() => onOpen(type)}>Expand</button>
      </div>
      <div className="api-diagram-canvas"><DiagramBody type={type} /></div>
    </div>
  );
}

function ContentBlock({ block, query, onOpenDiagram }) {
  if (block.type === 'table') return <TableBlock block={block} query={query} />;
  if (block.type === 'code') return <CodeBlock block={block} />;
  if (block.type === 'note') return <NoteBlock block={block} query={query} />;
  if (block.type === 'list') return <ListBlock block={block} query={query} />;
  if (block.type === 'paragraph') {
    return <p className="api-paragraph"><InlineText value={block.text} query={query} /></p>;
  }
  return <DiagramBlock type={block.type} onOpen={onOpenDiagram} />;
}

function SectionCard({ api, section, number, collapsed, query, onToggle, onOpenDiagram }) {
  return (
    <article
      id={anchorFor(api.id, section.id)}
      data-api-section={section.id}
      className={`api-section ${collapsed ? 'collapsed' : ''}`}
    >
      <button
        type="button"
        className="api-section-head"
        aria-expanded={!collapsed}
        aria-controls={`${anchorFor(api.id, section.id)}-body`}
        onClick={() => onToggle(section.id)}
      >
        <span className="api-section-number">{String(number).padStart(2, '0')}</span>
        <span className="api-section-heading">
          <span className="api-section-group">{section.group}</span>
          <span className="api-section-title">{section.title}</span>
        </span>
        <span className="api-section-toggle" aria-hidden="true">{collapsed ? '+' : '−'}</span>
      </button>
      {!collapsed && (
        <div id={`${anchorFor(api.id, section.id)}-body`} className="api-section-body">
          {section.blocks.map((block, index) => (
            <ContentBlock key={index} block={block} query={query} onOpenDiagram={onOpenDiagram} />
          ))}
        </div>
      )}
    </article>
  );
}

function ApiDetailsContent({ api, theme, toggleTheme }) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState({});
  const [activeSection, setActiveSection] = useState(null);
  const [lightbox, setLightbox] = useState(null);
  const [progress, setProgress] = useState(0);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const searchRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

  const visibleSections = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return api.sections;
    return api.sections.filter((section) => flatten(section).toLowerCase().includes(needle));
  }, [api, query]);

  const groupedSections = useMemo(() => {
    const groups = {};
    visibleSections.forEach((section) => {
      if (!groups[section.group]) groups[section.group] = [];
      groups[section.group].push(section);
    });
    return groups;
  }, [visibleSections]);

  const activeGroup = api.sections.find((section) => section.id === activeSection)?.group;

  const effectiveCollapsed = useMemo(() => (query.trim() ? {} : collapsed), [query, collapsed]);

  useEffect(() => {
    const hash = location.hash.slice(1);
    if (!hash) return;
    const section = api.sections.find((item) => anchorFor(api.id, item.id) === hash);
    if (!section) return;
    const timer = setTimeout(() => {
      setCollapsed((previous) => ({ ...previous, [section.id]: false }));
      document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => clearTimeout(timer);
  }, [location.hash, api]);

  useEffect(() => {
    const targets = Array.from(document.querySelectorAll('[data-api-section]'));
    if (!targets.length || !('IntersectionObserver' in window)) return undefined;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting);
      if (visible.length) setActiveSection(visible[0].target.dataset.apiSection);
    }, { rootMargin: '-150px 0px -65% 0px' });
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [api.id, visibleSections, effectiveCollapsed]);

  useEffect(() => {
    const onScroll = () => {
      const height = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(height > 0 ? Math.min(100, (window.scrollY / height) * 100) : 0);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('api-lightbox-open', Boolean(lightbox));
    return () => document.body.classList.remove('api-lightbox-open');
  }, [lightbox]);

  useEffect(() => {
    if (!copiedEndpoint) return undefined;
    const timer = setTimeout(() => setCopiedEndpoint(false), 1800);
    return () => clearTimeout(timer);
  }, [copiedEndpoint]);

  useEffect(() => {
    const onKeyDown = (event) => {
      const tag = event.target?.tagName?.toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || event.target?.isContentEditable;
      if (event.key === '/' && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape') {
        if (lightbox) setLightbox(null);
        else if (document.activeElement === searchRef.current) {
          setQuery('');
          searchRef.current.blur();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);

  const handleApiSelect = (id) => {
    navigate(`/api-details/${id}`);
    setCollapsed({});
    setQuery('');
    setActiveSection(null);
    logAnalyticsEvent('api_details_select', { api_id: id });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const copyEndpoint = async () => {
    const endpoint = `${api.method} ${api.path}`;
    try {
      await navigator.clipboard.writeText(endpoint);
      setCopiedEndpoint(true);
      logAnalyticsEvent('api_details_copy_endpoint', { api_id: api.id });
    } catch {
      setCopiedEndpoint(false);
    }
  };

  const jumpToGroup = (group) => {
    const first = groupedSections[group]?.[0];
    if (!first) return;
    setCollapsed((previous) => ({ ...previous, [first.id]: false }));
    document.getElementById(anchorFor(api.id, first.id))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    logAnalyticsEvent('api_details_jump_group', { api_id: api.id, group });
  };

  const toggleSection = (sectionId) => {
    setCollapsed((previous) => ({ ...previous, [sectionId]: !previous[sectionId] }));
  };

  const expandAll = () => {
    setCollapsed({});
    logAnalyticsEvent('api_details_expand_all', { api_id: api.id });
  };

  const collapseAll = () => {
    setCollapsed(Object.fromEntries(api.sections.map((section) => [section.id, true])));
    logAnalyticsEvent('api_details_collapse_all', { api_id: api.id });
  };

  const openDiagram = (type) => {
    setLightbox(type);
    logAnalyticsEvent('api_details_diagram_expand', { api_id: api.id, diagram: type });
  };

  const meta = lightbox ? DIAGRAM_META[lightbox] : null;

  return (
    <div className="container api-details-page">
      <div className="api-progress" style={{ width: `${progress}%` }} aria-hidden="true" />

      <div className="card api-details-shell">
        <div className="api-details-topbar">
          <div className="api-details-breadcrumb">
            <Link to="/" className="back-link">Home</Link>
            <span>/</span>
            <Link to="/api-details" className="api-crumb-link">API Library</Link>
            <span>/</span>
            <strong>{api.name}</strong>
          </div>
          <div className="api-details-actions">
            <button type="button" className="api-tool-button" onClick={toggleTheme}>
              {theme === 'light' ? 'Dark' : 'Light'}
            </button>
            <button type="button" className="api-tool-button" onClick={() => window.print()}>Print</button>
          </div>
        </div>

        <div className="api-context-bar">
          <div className="api-context-main">
            <span className="api-method-badge">{api.method}</span>
            <code className="api-context-endpoint">{api.path}</code>
            <span className="api-context-divider">·</span>
            <span className="api-context-meta">{api.environment}</span>
            <span className="api-context-divider">·</span>
            <span className="api-context-meta">Updated {api.updated}</span>
          </div>
          <div className="api-context-actions">
            <Link to="/api-details" className="api-tool-button">All APIs</Link>
            <button type="button" className="api-tool-button" onClick={copyEndpoint}>
              {copiedEndpoint ? 'Copied' : 'Copy endpoint'}
            </button>
            <label className="api-picker-label" htmlFor="api-details-picker">Switch</label>
            <select
              id="api-details-picker"
              className="api-picker-select"
              value={api.id}
              onChange={(event) => handleApiSelect(event.target.value)}
            >
              {apiDetailsLibrary.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.jira} · {item.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="api-details-layout">
          <aside className="api-details-sidebar">
            <div className="api-sidebar-section">
              <div className="api-sidebar-title">API Library · {apiDetailsLibrary.length}</div>
              <div className="api-library-list">
                {apiDetailsLibrary.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={`api-library-item ${item.id === api.id ? 'active' : ''}`}
                    onClick={() => handleApiSelect(item.id)}
                  >
                    <span className="api-library-jira">{item.jira}</span>
                    <span className="api-library-name">{item.name}</span>
                    <span className="api-library-endpoint">{item.method} {item.path}</span>
                  </button>
                ))}
              </div>
              <div className="api-library-note">Only the published APIs are shown here.</div>
            </div>

            <div className="api-sidebar-section api-toc-section">
              <div className="api-sidebar-title">On this page</div>
              {Object.entries(groupedSections).map(([group, sections]) => (
                <div className="api-toc-group" key={group}>
                  <div className="api-toc-group-title">{group}</div>
                  {sections.map((section) => (
                    <a
                      key={section.id}
                      href={`#${anchorFor(api.id, section.id)}`}
                      className={`api-toc-link ${activeSection === section.id ? 'active' : ''}`}
                      onClick={() => setCollapsed((previous) => ({ ...previous, [section.id]: false }))}
                    >
                      {section.title}
                    </a>
                  ))}
                </div>
              ))}
              {visibleSections.length === 0 && <div className="api-toc-empty">No sections match this search.</div>}
            </div>
          </aside>

          <main className="api-details-main">
            <section className="api-hero">
              <div className="api-hero-copy">
                <div className="api-eyebrow">{api.jira} · Technical documentation</div>
                <h1>{api.name}</h1>
                <p>{api.summary}</p>
                <div className="api-badge-row">
                  {api.badges.map((badge) => (
                    <span className={`api-badge ${badge.tone}`} key={badge.label}>{badge.label}</span>
                  ))}
                  {api.tags.map((tag) => (
                    <span className="api-tag" key={tag}>{tag}</span>
                  ))}
                </div>
              </div>
              <div className="api-highlight-grid">
                {api.highlights.map((highlight) => (
                  <div className="api-highlight" key={highlight.label}>
                    <span>{highlight.label}</span>
                    <strong>{highlight.value}</strong>
                  </div>
                ))}
              </div>
            </section>

            <div className="api-group-nav" aria-label="Jump to section group">
              {Object.entries(groupedSections).map(([group, sections]) => (
                <button
                  type="button"
                  key={group}
                  className={`api-group-chip ${activeGroup === group ? 'active' : ''}`}
                  onClick={() => jumpToGroup(group)}
                >
                  {group}
                  <span>{sections.length}</span>
                </button>
              ))}
            </div>

            <div className="api-content-toolbar">
              <div className="api-search-wrap">
                <span aria-hidden="true">⌕</span>
                <input
                  ref={searchRef}
                  type="search"
                  className="api-search"
                  value={query}
                  placeholder="Search this API…"
                  aria-label="Search API details"
                  onChange={(event) => {
                    setQuery(event.target.value);
                    logAnalyticsEvent('api_details_search', { api_id: api.id, query: event.target.value });
                  }}
                />
                <kbd>/</kbd>
              </div>
              <div className="api-content-actions">
                {query && <span className="api-search-count">{visibleSections.length} of {api.sections.length} sections</span>}
                <button type="button" className="api-tool-button" onClick={expandAll}>Expand all</button>
                <button type="button" className="api-tool-button" onClick={collapseAll}>Collapse all</button>
              </div>
            </div>

            <div className="api-sections">
              {visibleSections.map((section) => (
                <SectionCard
                  key={section.id}
                  api={api}
                  section={section}
                  number={api.sections.indexOf(section) + 1}
                  collapsed={Boolean(effectiveCollapsed[section.id])}
                  query={query.trim().toLowerCase()}
                  onToggle={toggleSection}
                  onOpenDiagram={openDiagram}
                />
              ))}
              {visibleSections.length === 0 && (
                <div className="api-empty-state">
                  <strong>No matching sections</strong>
                  <p>Try a different term such as encryption, msgCode, WelNext or deployment.</p>
                  <button type="button" className="api-tool-button" onClick={() => setQuery('')}>Clear search</button>
                </div>
              )}
            </div>
          </main>
        </div>
      </div>

      {copiedEndpoint && <div className="api-toast" role="status">Endpoint copied</div>}
      {progress > 12 && (
        <button type="button" className="api-to-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          ↑ Top
        </button>
      )}

      {lightbox && (
        <div
          className="api-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={meta.title}
          onClick={(event) => { if (event.target === event.currentTarget) setLightbox(null); }}
        >
          <div className="api-lightbox-inner">
            <div className="api-lightbox-head">
              <div>
                <h2>{meta.title}</h2>
                <p>{meta.description}</p>
              </div>
              <button type="button" className="api-tool-button" onClick={() => setLightbox(null)}>Close</button>
            </div>
            <div className="api-diagram-canvas expanded"><DiagramBody type={lightbox} /></div>
          </div>
        </div>
      )}
    </div>
  );
}

function ApiLibraryCard({ api, onSelect }) {
  return (
    <button type="button" className="api-library-card" onClick={() => onSelect(api.id)}>
      <div className="api-library-card-top">
        <div className="api-library-card-ident">
          <span className="api-library-card-code">{api.jira}</span>
          <span className="api-method-badge">{api.method}</span>
        </div>
        <span className={`api-badge ${api.badges[0]?.tone || 'info'}`}>{api.environment}</span>
      </div>
      <h2>{api.name}</h2>
      <p>{api.summary}</p>
      <div className="api-library-card-tags">
        {api.tags.map((tag) => <span className="api-tag" key={tag}>{tag}</span>)}
      </div>
      <div className="api-library-card-meta">
        <div><span>Endpoint</span><strong>{api.method} {api.path}</strong></div>
        <div><span>Consumer</span><strong>{api.consumer}</strong></div>
        <div><span>Backend</span><strong>{api.backend}</strong></div>
        <div><span>Sections</span><strong>{api.sections.length}</strong></div>
      </div>
      <div className="api-library-card-footer">
        <span>Updated {api.updated}</span>
        <span className="api-library-card-open">View details →</span>
      </div>
    </button>
  );
}

function ApiLibraryView({ theme, toggleTheme }) {
  const [search, setSearch] = useState('');
  const [environment, setEnvironment] = useState('All');
  const [sort, setSort] = useState('updated');
  const navigate = useNavigate();
  const searchRef = useRef(null);

  const environments = useMemo(
    () => ['All', ...new Set(apiDetailsLibrary.map((api) => api.environment))],
    [],
  );

  const filteredApis = useMemo(() => {
    const needle = search.trim().toLowerCase();
    let list = apiDetailsLibrary.filter((api) => environment === 'All' || api.environment === environment);
    if (needle) list = list.filter((api) => flatten(api).toLowerCase().includes(needle));
    if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'sections') list = [...list].sort((a, b) => b.sections.length - a.sections.length);
    if (sort === 'updated') list = [...list].sort((a, b) => b.updated.localeCompare(a.updated));
    return list;
  }, [search, environment, sort]);

  useEffect(() => {
    const onKeyDown = (event) => {
      const tag = event.target?.tagName?.toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || event.target?.isContentEditable;
      if (event.key === '/' && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape' && document.activeElement === searchRef.current) {
        setSearch('');
        searchRef.current.blur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openApi = (id) => {
    navigate(`/api-details/${id}`);
    logAnalyticsEvent('api_details_select', { api_id: id, source: 'library_card' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="container api-details-page">
      <div className="card api-library-shell">
        <div className="api-details-topbar">
          <div className="api-details-breadcrumb">
            <Link to="/" className="back-link">Home</Link>
            <span>/</span>
            <strong>API Details Library</strong>
          </div>
          <div className="api-details-actions">
            <button type="button" className="api-tool-button" onClick={toggleTheme}>
              {theme === 'light' ? 'Dark' : 'Light'}
            </button>
          </div>
        </div>

        <section className="api-library-hero">
          <div>
            <div className="api-eyebrow">Published API documentation</div>
            <h1>API Details Library</h1>
            <p>
              Browse APIs with verified technical documentation. Search by API name, Jira ticket,
              endpoint, consumer or backend, then open the API to explore its full contract.
            </p>
          </div>
          <div className="api-library-stats">
            <div className="api-library-stat">
              <strong>{apiDetailsLibrary.length}</strong>
              <span>Published APIs</span>
            </div>
            <div className="api-library-stat">
              <strong>{apiDetailsLibrary.reduce((total, api) => total + api.sections.length, 0)}</strong>
              <span>Documented sections</span>
            </div>
            <div className="api-library-stat">
              <strong>{Math.max(0, environments.length - 1)}</strong>
              <span>Environments</span>
            </div>
          </div>
        </section>

        <div className="api-library-toolbar">
          <div className="api-search-wrap">
            <span aria-hidden="true">⌕</span>
            <input
              ref={searchRef}
              type="search"
              className="api-search"
              value={search}
              placeholder="Search APIs…"
              aria-label="Search published APIs"
              onChange={(event) => setSearch(event.target.value)}
            />
            {search && (
              <button type="button" className="api-search-clear" onClick={() => setSearch('')}>Clear</button>
            )}
            <kbd>/</kbd>
          </div>
          <div className="api-library-filters">
            <div className="api-filter-pills" aria-label="Filter by environment">
              {environments.map((item) => (
                <button
                  type="button"
                  key={item}
                  className={`api-filter-pill ${environment === item ? 'active' : ''}`}
                  onClick={() => setEnvironment(item)}
                >
                  {item}
                </button>
              ))}
            </div>
            <label className="api-sort-label" htmlFor="api-library-sort">Sort</label>
            <select
              id="api-library-sort"
              className="api-sort-select"
              value={sort}
              onChange={(event) => setSort(event.target.value)}
            >
              <option value="updated">Recently updated</option>
              <option value="name">Name</option>
              <option value="sections">Most sections</option>
            </select>
            <span className="api-library-count">
              {filteredApis.length}/{apiDetailsLibrary.length}
            </span>
          </div>
        </div>

        {filteredApis.length > 0 ? (
          <div className="api-library-grid">
            {filteredApis.map((api) => (
              <ApiLibraryCard key={api.id} api={api} onSelect={openApi} />
            ))}
          </div>
        ) : (
          <div className="api-empty-state">
            <strong>No APIs found</strong>
            <p>
              No published API matches {search ? `“${search}”` : 'this filter'}. Try a different search or environment.
            </p>
            <button
              type="button"
              className="api-tool-button"
              onClick={() => { setSearch(''); setEnvironment('All'); }}
            >
              Reset filters
            </button>
          </div>
        )}

        <div className="api-library-footer">Only APIs with added documentation appear in this library.</div>
      </div>
    </div>
  );
}

function ApiDetailsView({ apiId, theme, toggleTheme }) {
  const api = apiDetailsLibrary.find((item) => item.id === apiId);

  if (!api) {
    return (
      <div className="container api-details-page">
        <div className="card api-empty-state">
          <strong>API not found</strong>
          <p>This API is not published in the details library.</p>
          <Link to="/api-details" className="api-tool-button">Back to API library</Link>
        </div>
      </div>
    );
  }

  return <ApiDetailsContent key={api.id} api={api} theme={theme} toggleTheme={toggleTheme} />;
}

export default function ApiDetailsPage({ theme, toggleTheme }) {
  const { apiId } = useParams();
  if (apiId) return <ApiDetailsView apiId={apiId} theme={theme} toggleTheme={toggleTheme} />;
  return <ApiLibraryView theme={theme} toggleTheme={toggleTheme} />;
}
