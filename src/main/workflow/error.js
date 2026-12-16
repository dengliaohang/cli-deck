class WorkflowError extends Error {
  constructor(code, message, options = {}) {
    super(message || code);
    this.name = 'WorkflowError';
    this.code = code || 'INTERNAL';
    if (options.params && typeof options.params === 'object') {
      this.params = options.params;
    }
    if (options.detail !== undefined && options.detail !== null && String(options.detail).trim()) {
      this.detail = String(options.detail).slice(0, 4000);
    }
    if (options.report && typeof options.report === 'object') {
      this.report = options.report;
    }
    if (options.cause) {
      this.cause = options.cause;
    }
  }
}

function workflowError(code, message, params, detail, report) {
  return new WorkflowError(code, message, { params, detail, report });
}

function serializeError(error) {
  if (error instanceof WorkflowError || (error && typeof error.code === 'string' && error.code)) {
    const payload = {
      code: error.code || 'INTERNAL',
      message: error.message || error.code || 'Internal error'
    };
    if (error.params && typeof error.params === 'object') {
      payload.params = error.params;
    }
    if (error.detail) {
      payload.detail = String(error.detail).slice(0, 4000);
    }
    if (error.report && typeof error.report === 'object') {
      try {
        payload.report = JSON.parse(JSON.stringify(error.report));
      } catch {
        // ignore unserializable reports
      }
    }
    return payload;
  }
  const message = error && error.message ? error.message : String(error || 'Internal error');
  return { code: 'INTERNAL', message, detail: message };
}

module.exports = { WorkflowError, workflowError, serializeError };