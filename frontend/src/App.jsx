import { useEffect, useState, useRef } from 'react'
import './App.css'

const SAMPLE_LOGS = {
  highRisk: `2026-03-10 10:00:01 INFO User login\nemail=admin@company.com\npassword=admin123\napi_key=sk-prod-xyz56789\nERROR stack trace: NullPointerException at service.java:45`,
  bruteForce: `2026-03-10 11:00:01 WARN failed login from 192.168.1.9\n2026-03-10 11:00:02 WARN failed login from 192.168.1.9\n2026-03-10 11:00:03 WARN failed login from 192.168.1.9\n2026-03-10 11:00:04 WARN failed login from 192.168.1.9\n2026-03-10 11:00:05 WARN failed login from 192.168.1.9\n2026-03-10 11:00:06 WARN failed login from 192.168.1.9\n2026-03-10 11:00:07 WARN failed login from 192.168.1.9\n2026-03-10 11:00:08 WARN failed login from 192.168.1.9`,
  lowRisk: `2026-03-10 10:00:01 INFO Health check passed\n2026-03-10 10:00:02 INFO User session started\n2026-03-10 10:00:03 INFO Request completed in 120ms`,
}

const DEFAULT_RETRY_SECONDS = 20

async function parseApiError(response, fallbackMessage) {
  const retryAfterHeader = Number.parseInt(response.headers.get('Retry-After') || '', 10)
  const fallbackRetrySeconds = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
    ? retryAfterHeader
    : undefined

  try {
    const payload = await response.json()
    const retryAfterSeconds = Number.isFinite(payload?.retry_after_seconds) && payload.retry_after_seconds > 0
      ? payload.retry_after_seconds
      : fallbackRetrySeconds

    if (retryAfterSeconds && response.status === 503) {
      return `AI service is temporarily busy. Please wait ${retryAfterSeconds}s and retry.`
    }

    return payload?.message || payload?.error || fallbackMessage
  } catch {
    const text = await response.text()
    if (fallbackRetrySeconds && response.status === 503) {
      return `AI service is temporarily busy. Please wait ${fallbackRetrySeconds}s and retry.`
    }

    if (response.status === 503) {
      return `AI service is temporarily busy. Please wait ${DEFAULT_RETRY_SECONDS}s and retry.`
    }

    return text || fallbackMessage
  }
}

function App() {
  const [inputType, setInputType] = useState('log')
  const [content, setContent] = useState('')
  const [file, setFile] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [history, setHistory] = useState([])
  const [historyPage, setHistoryPage] = useState(1)
  const [historyHasNextPage, setHistoryHasNextPage] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const resultRef = useRef(null)

  const apiBase = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api'

  const fetchHistory = async (page = 1) => {
    try {
      setHistoryLoading(true)
      setHistoryError('')

      const response = await fetch(`${apiBase}/history?page=${page}&limit=8`)
      if (!response.ok) {
        const details = await parseApiError(response, 'Failed to load history')
        throw new Error(details)
      }

      const data = await response.json()
      setHistory(data.data || [])
      setHistoryPage(data.page || 1)
      setHistoryHasNextPage(Boolean(data.has_next_page))

      if (data.message) {
        setHistoryError(data.message)
      }
    } catch (historyFetchError) {
      setHistoryError(historyFetchError.message)
      setHistory([])
    } finally {
      setHistoryLoading(false)
    }
  }

  useEffect(() => {
    fetchHistory(1)
  }, [])

  const setSample = (key) => {
    setFile(null)
    setInputType('log')
    setContent(SAMPLE_LOGS[key])
    setError('')
  }

  const onReset = () => {
    setContent('')
    setFile(null)
    setError('')
    setResult(null)
  }

  const onFileDrop = (event) => {
    event.preventDefault()
    setDragOver(false)
    const dropped = event.dataTransfer.files?.[0]
    if (dropped) {
      setFile(dropped)
      setContent('')
      setError('')
    }
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setResult(null)

    if (!file && !content.trim()) {
      setError('Please upload a file or paste content before running analysis.')
      return
    }

    try {
      setLoading(true)
      const formData = new FormData()
      formData.append('input_type', inputType)
      if (file) formData.append('file', file)
      if (!file) formData.append('content', content)
      formData.append('mask', 'true')
      formData.append('block_high_risk', 'true')
      formData.append('log_analysis', 'true')

      const response = await fetch(`${apiBase}/analyze`, {
        method: 'POST',
        body: formData,
      })

      if (!response.ok) {
        const details = await parseApiError(response, 'Analysis request failed')
        throw new Error(details)
      }

      const data = await response.json()
      setResult(data)
      fetchHistory(1)
      setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 150)
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setLoading(false)
    }
  }

  const riskClass = (level) => `text-risk-${level}`
  const badgeClass = (level) => `bg-risk-${level}`
  const isLlmSource = (source) => String(source || '').startsWith('llm')

  const formatTimestamp = (value) => {
    try {
      return new Date(value).toLocaleString()
    } catch {
      return value
    }
  }

  const onSelectHistoryRecord = (record) => {
    setResult(record)
    setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 100)
  }

  const normalizeRisk = (level) => {
    const value = String(level || 'low').toLowerCase()
    if (['low', 'medium', 'high', 'critical'].includes(value)) {
      return value
    }
    return 'low'
  }

  const metricRisk = normalizeRisk(result?.risk_level)
  const findings = Array.isArray(result?.findings) ? result.findings : []
  const insights = Array.isArray(result?.insights) ? result.insights : []

  return (
    <div className="app-shell">
      <div className="ambient-orb orb-one"></div>
      <div className="ambient-orb orb-two"></div>

      <header className="topbar panel">
        <div className="brand-block">
          <span className="brand-icon"><i className="bi bi-shield-lock-fill"></i></span>
          <div>
            <p className="brand-kicker">Threat Intelligence Console</p>
            <h1>AI Secure Data Intelligence Platform</h1>
          </div>
        </div>
        <div className="topbar-tags">
          <span className="tag-pill"><i className="bi bi-database-check"></i> Multi-Input</span>
          <span className="tag-pill"><i className="bi bi-activity"></i> Risk Scoring</span>
          <span className="tag-pill"><i className="bi bi-stars"></i> AI Insights</span>
        </div>
      </header>

      {error && (
        <div className="error-banner" role="alert">
          <i className="bi bi-exclamation-triangle-fill"></i>
          <span>{error}</span>
          <button type="button" className="close-action" onClick={() => setError('')} aria-label="Dismiss error">
            <i className="bi bi-x-lg"></i>
          </button>
        </div>
      )}

      <main className="workspace-grid">
        <section className="panel input-panel">
          <div className="panel-header">
            <h2><i className="bi bi-sliders2"></i>Input Studio</h2>
            <p>Feed logs, text, SQL, or chat snippets for automated security inspection.</p>
          </div>

          <form className="input-form" onSubmit={onSubmit}>
            <div className="field-block">
              <label htmlFor="input-type">Input type</label>
              <select
                id="input-type"
                className="control"
                value={inputType}
                onChange={(e) => setInputType(e.target.value)}
              >
                <option value="log">Log File</option>
                <option value="text">Plain Text</option>
                <option value="sql">SQL Query</option>
                <option value="chat">Chat Message</option>
                <option value="file">File Upload</option>
              </select>
            </div>

            <div className="field-block">
              <label>Quick load samples</label>
              <div className="chip-row">
                <button type="button" className="chip-btn" onClick={() => setSample('highRisk')}>
                  <i className="bi bi-fire"></i> High-Risk
                </button>
                <button type="button" className="chip-btn" onClick={() => setSample('bruteForce')}>
                  <i className="bi bi-shield-exclamation"></i> Brute-Force
                </button>
                <button type="button" className="chip-btn" onClick={() => setSample('lowRisk')}>
                  <i className="bi bi-shield-check"></i> Low-Risk
                </button>
              </div>
            </div>

            <div
              className={`dropzone ${dragOver ? 'dragover' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onFileDrop}
            >
              <i className="bi bi-cloud-arrow-up-fill"></i>
              <p>Drag and drop .log or .txt file</p>
              <small>or choose a file manually below</small>
            </div>

            {file && (
              <div className="file-pill">
                <div>
                  <strong>{file.name}</strong>
                  <span>{(file.size / 1024).toFixed(1)} KB</span>
                </div>
                <button type="button" className="tiny-ghost" onClick={() => setFile(null)}>
                  Remove
                </button>
              </div>
            )}

            <div className="field-block">
              <label htmlFor="file-upload">Upload file</label>
              <input
                id="file-upload"
                type="file"
                className="control"
                accept=".log,.txt,text/plain"
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null)
                  setError('')
                }}
              />
            </div>

            <div className="field-block">
              <label htmlFor="content-input">Or paste content</label>
              <textarea
                id="content-input"
                className="control control-area"
                rows={8}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Paste logs, SQL, chat transcripts, or raw text..."
              />
            </div>

            <div className="actions-row">
              <button id="analyze-btn" className="primary-btn" disabled={loading} type="submit">
                {loading ? (
                  <>
                    <span className="spinner-custom"></span>
                    Analyzing
                  </>
                ) : (
                  <>
                    <i className="bi bi-radar"></i>
                    Run Analysis
                  </>
                )}
              </button>
              <button type="button" className="ghost-btn" onClick={onReset}>Clear</button>
            </div>
          </form>
        </section>

        <section className="panel result-panel" ref={resultRef}>
          <div className="panel-header">
            <h2><i className="bi bi-graph-up-arrow"></i>Result Deck</h2>
            <p>Live risk scoring, sensitive data findings, and mitigation guidance.</p>
          </div>

          {!result && !loading && (
            <div className="empty-state">
              <i className="bi bi-binoculars-fill"></i>
              <h3>Waiting for data</h3>
              <p>Run an analysis to unlock detection metrics, findings, and AI recommendations.</p>
            </div>
          )}

          {loading && !result && (
            <div className="empty-state">
              <span className="spinner-ring"></span>
              <h3>Scanning content</h3>
              <p>The engine is correlating rules, patterns, and model signals.</p>
            </div>
          )}

          {result && (
            <div className="result-stack">
              <div className="metrics-grid">
                <article className="metric-tile">
                  <span>Risk level</span>
                  <strong className={riskClass(metricRisk)}>{metricRisk.toUpperCase()}</strong>
                </article>
                <article className="metric-tile">
                  <span>Risk score</span>
                  <strong>{result.risk_score}/20</strong>
                </article>
                <article className="metric-tile">
                  <span>Action</span>
                  <strong>{String(result.action || 'allow')}</strong>
                </article>
                <article className="metric-tile">
                  <span>Insight source</span>
                  <strong>{isLlmSource(result.insights_source) ? 'AI Model' : 'Rule Engine'}</strong>
                </article>
              </div>

              <section className="sub-panel">
                <h3><i className="bi bi-journal-text"></i>Executive Summary</h3>
                <p>{result.summary}</p>
              </section>

              <section className="sub-panel">
                <h3><i className="bi bi-shield-fill-exclamation"></i>Findings ({findings.length})</h3>
                {findings.length === 0 ? (
                  <p className="muted-copy">No sensitive findings detected in this run.</p>
                ) : (
                  <div className="finding-list">
                    {findings.map((finding, idx) => {
                      const findingRisk = normalizeRisk(finding.risk)
                      return (
                        <article key={`${finding.type}-${finding.line}-${idx}`} className="finding-item" style={{ animationDelay: `${idx * 0.05}s` }}>
                          <span className="line-chip">L{finding.line}</span>
                          <div>
                            <h4>{String(finding.type || 'unknown').replace(/_/g, ' ')}</h4>
                            {finding.value && <p title={finding.value}>{finding.value}</p>}
                          </div>
                          <span className={`risk-chip ${badgeClass(findingRisk)}`}>{findingRisk}</span>
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>

              <section className="sub-panel">
                <h3><i className="bi bi-lightning-charge-fill"></i>AI Insights</h3>
                {insights.length === 0 ? (
                  <p className="muted-copy">No insights available for this response.</p>
                ) : (
                  <div className="insight-list">
                    {insights.map((line, idx) => (
                      <article key={`insight-${idx}`} className="insight-item" style={{ animationDelay: `${idx * 0.08}s` }}>
                        <i className="bi bi-compass-fill"></i>
                        <span>{line}</span>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </section>
      </main>

      <section className="panel history-panel">
        <div className="history-head">
          <div>
            <h2><i className="bi bi-clock-history"></i>Analysis Timeline</h2>
            <p>Open previous scans to compare risk posture over time.</p>
          </div>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => fetchHistory(historyPage)}
            disabled={historyLoading}
          >
            <i className="bi bi-arrow-repeat"></i>
            Refresh
          </button>
        </div>

        {historyError && (
          <div className="warn-banner" role="alert">
            <i className="bi bi-exclamation-circle-fill"></i>
            <span>{historyError}</span>
          </div>
        )}

        {historyLoading ? (
          <div className="history-empty">Loading history...</div>
        ) : history.length === 0 ? (
          <div className="history-empty">No analysis history found yet.</div>
        ) : (
          <div className="history-grid">
            {history.map((record) => {
              const historyRisk = normalizeRisk(record.risk_level)
              return (
                <button
                  type="button"
                  key={record.id}
                  className="history-card"
                  onClick={() => onSelectHistoryRecord(record)}
                >
                  <div className="history-card-top">
                    <span className={`risk-chip ${badgeClass(historyRisk)}`}>{historyRisk}</span>
                    <span>{formatTimestamp(record.created_at)}</span>
                  </div>
                  <p className="history-summary">{record.summary}</p>
                  <div className="history-meta">
                    <span>Score {record.risk_score}/20</span>
                    <span>Findings {(record.findings || []).length}</span>
                    <span>{record.input_type}</span>
                  </div>
                </button>
              )
            })}
          </div>
        )}

        <div className="history-pagination">
          <button
            type="button"
            className="ghost-btn"
            disabled={historyLoading || historyPage <= 1}
            onClick={() => fetchHistory(historyPage - 1)}
          >
            Previous
          </button>
          <span>Page {historyPage}</span>
          <button
            type="button"
            className="ghost-btn"
            disabled={historyLoading || !historyHasNextPage}
            onClick={() => fetchHistory(historyPage + 1)}
          >
            Next
          </button>
        </div>
      </section>

      <footer className="app-footer">
        <i className="bi bi-shield-lock"></i>
        Enterprise Security Analytics by AI Secure Data Intelligence Platform
      </footer>
    </div>
  )
}

export default App
