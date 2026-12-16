'use strict';

// Test-only fake AI CLI used by scripts/e2e-tests.js. It never contacts a
// network or a real AI service. It only reads/writes inside the temporary
// worktree and the explicit FAKE_CLI_STATE directory from the current test.

const fs = require('node:fs');
const path = require('node:path');

const agent = process.argv[2] || 'codex';
const args = process.argv.slice(3);
const stateDir = process.env.FAKE_CLI_STATE || '';

function marker(tag) {
  if (!stateDir || !tag) return;
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, `agent-${tag}.pid`), String(process.pid), 'utf8');
  } catch {
    // marker failures must not change CLI behavior
  }
}

function finish(code = 0) {
  process.exitCode = code;
  setTimeout(() => process.exit(code), 20);
}

function emit(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

if (args.includes('--version') || args.includes('-v')) {
  process.stdout.write(`fake-${agent} 1.2.3\n`);
  finish(0);
} else if (args.includes('--output-format') && args.includes('stream-json')) {
  runClaudeStream();
} else if (agent === 'codex' && args[0] === 'exec') {
  let prompt = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    prompt += chunk;
  });
  process.stdin.on('end', () => {
    try {
      const tag = /\[pid:([a-zA-Z0-9_-]+)\]/i.exec(prompt);
      if (tag) marker(tag[1]);
      const delay = /\[slow\]/i.test(prompt) ? 1800 : 120;
      setTimeout(() => {
        try {
          handleCodex(prompt);
        } catch (error) {
          process.stderr.write(`${(error && error.stack) || error}\n`);
          finish(1);
        }
      }, delay);
    } catch (error) {
      process.stderr.write(`${(error && error.stack) || error}\n`);
      finish(1);
    }
  });
} else {
  // Interactive fallback. Real terminal acceptance tests use e2e-echo-cli.js.
  process.stdout.write(`fake-${agent} interactive ready\r\n`);
  process.stdin.setEncoding('utf8');
  let buf = '';
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    process.stdout.write(`ECHO:${JSON.stringify(chunk)}\r\n`);
    if (/quit|exit/i.test(buf)) {
      process.stdout.write('bye\r\n');
      finish(0);
    }
  });
}

function claudeReplyText(prompt) {
  const cwd = process.cwd();
  if (/You are the planning agent|You are the planner/i.test(prompt)) {
    return /\[html\]/i.test(prompt)
      ? 'Plan:\n1. Keep <script>alert("plan")</script> & tags as text\n2. Implement'
      : 'Plan:\n1. Inspect the project files\n2. Implement the requested change\n3. Verify the result';
  }
  if (/You are the reviewer/i.test(prompt)) {
    let needsFix = false;
    try {
      for (const name of fs.readdirSync(cwd)) {
        const file = path.join(cwd, name);
        if (fs.statSync(file).isFile() && /\.(txt|md)$/i.test(name)) {
          if (fs.readFileSync(file, 'utf8').includes('NEEDS_FIX')) {
            needsFix = true;
            break;
          }
        }
      }
    } catch {
      needsFix = false;
    }
    if (/\[review-missing\]/i.test(prompt)) return 'I inspected the change, but the request is ambiguous so no verdict is possible.';
    if (/\[html\]/i.test(prompt)) return 'Review notes: check <script>alert("xss")</script> & <b>tags</b> render as text.\nVERDICT: PASS';
    if (needsFix) return 'The notes file still contains NEEDS_FIX. Please replace it with the corrected value.\nVERDICT: FAIL';
    return 'The change looks good and matches the objective.\nVERDICT: PASS';
  }
  if (/You are the implementer/i.test(prompt) || /The reviewer requested changes/i.test(prompt)) {
    const isFix = /The reviewer requested changes/i.test(prompt);
    const featureText = /\[html\]/i.test(prompt) ? 'html line <script>alert("x")</script> & done\n' : 'fake implementation v1\n';
    try {
      fs.writeFileSync(path.join(cwd, 'feature.txt'), featureText, 'utf8');
      if (/\[fix-first\]/i.test(prompt)) {
        fs.writeFileSync(path.join(cwd, 'notes.txt'), isFix ? 'fixed value\n' : 'NEEDS_FIX\n', 'utf8');
      }
    } catch {
      // ignore
    }
    return isFix ? 'Fixed notes.txt and kept the feature implementation.' : 'Implemented the requested feature in feature.txt.';
  }
  return 'Acknowledged.';
}

function runClaudeStream() {
  process.stdout.write(
    `${JSON.stringify({ type: 'system', subtype: 'init', session_id: `fake-claude-${process.pid}`, model: 'fake-claude' })}\n`
  );
  process.stdin.setEncoding('utf8');
  let buffer = '';
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) {
        try {
          const message = JSON.parse(line);
          const blocks = message && message.message && Array.isArray(message.message.content) ? message.message.content : [];
          const prompt = blocks
            .filter((block) => block && block.type === 'text')
            .map((block) => block.text || '')
            .join('');
          if (prompt) {
            const tag = /\[pid:([a-zA-Z0-9_-]+)\]/i.exec(prompt);
            if (tag) marker(tag[1]);
            if (/\[hang-agent\]/i.test(prompt)) {
              setInterval(() => {}, 1000);
              break;
            }
            if (/\[fail-agent\]/i.test(prompt)) {
              process.stderr.write('fake claude failed: [fail-agent]\n');
              setTimeout(() => process.exit(2), 30);
              break;
            }
            const text = claudeReplyText(prompt);
            process.stdout.write(`${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })}\n`);
            process.stdout.write(
              `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, usage: { input_tokens: 8, output_tokens: 6 } })}\n`
            );
          }
        } catch {
          // ignore malformed test input
        }
      }
      index = buffer.indexOf('\n');
    }
  });
  process.stdin.on('end', () => finish(0));
}

function handleCodex(prompt) {
  const cwd = process.cwd();
  emit({ type: 'thread.started', thread_id: `fake-thread-${process.pid}` });

  if (/\[hang-agent\]/i.test(prompt)) {
    emit({ type: 'item.completed', item: { id: 'r-hang', type: 'reasoning', summary: ['Working on a long step'] } });
    emit({
      type: 'item.completed',
      item: { id: 'm-hang', type: 'agent_message', text: 'Working on the requested change...' }
    });
    setInterval(() => {}, 1000);
    return;
  }

  if (/\[fail-agent\]/i.test(prompt)) {
    process.stderr.write('fake agent failed: [fail-agent]\n');
    setTimeout(() => process.exit(2), 30);
    return;
  }

  if (/\[html\]/i.test(prompt)) {
    emit({
      type: 'item.completed',
      item: { id: 'm-html-note', type: 'agent_message', text: 'HTML probe: <img src=x onerror=alert(1)> & <script>window.__xss=1</script>' }
    });
  }

  emit({ type: 'item.completed', item: { id: 'r1', type: 'reasoning', summary: ['Inspecting workspace and objective'] } });

  if (/You are the planning agent|You are the planner/i.test(prompt)) {
    emit({ type: 'item.started', item: { id: 'c1', type: 'command_execution', command: 'dir', status: 'in_progress' } });
    emit({
      type: 'item.completed',
      item: { id: 'c1', type: 'command_execution', command: 'dir', status: 'completed', aggregated_output: 'workspace inspected' }
    });
    const text = /\[html\]/i.test(prompt)
      ? 'Plan:\n1. Keep <script>alert("plan")</script> & tags as text\n2. Implement'
      : 'Plan:\n1. Inspect the project files\n2. Implement the requested change\n3. Verify the result';
    emit({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text } });
    emit({ type: 'turn.completed', usage: { input_tokens: 12, output_tokens: 8 } });
    finish(0);
    return;
  }

  if (/You are the reviewer/i.test(prompt)) {
    let needsFix = false;
    try {
      for (const name of fs.readdirSync(cwd)) {
        const file = path.join(cwd, name);
        if (fs.statSync(file).isFile() && /\.(txt|md)$/i.test(name)) {
          const content = fs.readFileSync(file, 'utf8');
          if (content.includes('NEEDS_FIX')) {
            needsFix = true;
            break;
          }
        }
      }
    } catch {
      needsFix = false;
    }
    let text;
    if (/\[review-missing\]/i.test(prompt)) {
      text = 'I inspected the change, but the request is ambiguous so no verdict is possible.';
    } else if (/\[html\]/i.test(prompt)) {
      text = 'Review notes: check <script>alert("xss")</script> & <b>tags</b> render as text.\nVERDICT: PASS';
    } else if (needsFix) {
      text = 'The notes file still contains NEEDS_FIX. Please replace it with the corrected value.\nVERDICT: FAIL';
    } else {
      text = 'The change looks good and matches the objective.\nVERDICT: PASS';
    }
    emit({ type: 'item.started', item: { id: 'c2', type: 'command_execution', command: 'git diff', status: 'in_progress' } });
    emit({
      type: 'item.completed',
      item: { id: 'c2', type: 'command_execution', command: 'git diff', status: 'completed', aggregated_output: 'diff inspected' }
    });
    emit({ type: 'item.completed', item: { id: 'm2', type: 'agent_message', text } });
    emit({ type: 'turn.completed', usage: { input_tokens: 20, output_tokens: 12 } });
    finish(0);
    return;
  }

  if (/You are the implementer/i.test(prompt) || /The reviewer requested changes/i.test(prompt)) {
    const isFix = /The reviewer requested changes/i.test(prompt);
    emit({ type: 'item.started', item: { id: 'c3', type: 'command_execution', command: 'write feature files', status: 'in_progress' } });
    if (/\[noop\]/i.test(prompt)) {
      emit({ type: 'item.completed', item: { id: 'm3', type: 'agent_message', text: 'Nothing needed to change.' } });
      emit({ type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 3 } });
      finish(0);
      return;
    }
    if (/\[longstream\]/i.test(prompt)) {
      let index = 0;
      const countMatch = /\[stream-count:(\d+)\]/i.exec(prompt);
      const intervalMatch = /\[stream-interval:(\d+)\]/i.exec(prompt);
      const total = countMatch ? Math.max(1, Math.min(400, Number(countMatch[1]))) : 45;
      const interval = intervalMatch ? Math.max(20, Math.min(1000, Number(intervalMatch[1]))) : 60;
      const timer = setInterval(() => {
        index += 1;
        emit({
          type: 'item.started',
          item: { id: `c-stream-${index}`, type: 'command_execution', command: `stream step ${String(index).padStart(2, '0')}`, status: 'in_progress' }
        });
        emit({
          type: 'item.completed',
          item: { id: `c-stream-${index}`, type: 'command_execution', command: `stream step ${String(index).padStart(2, '0')}`, status: 'completed', aggregated_output: `step ${index} output` }
        });
        if (index >= total) {
          clearInterval(timer);
          setTimeout(() => {
            try {
              writeImplementation(prompt, cwd, isFix);
            } catch (error) {
              process.stderr.write(`${(error && error.stack) || error}\n`);
              finish(1);
            }
          }, 120);
        }
      }, interval);
      return;
    }
    writeImplementation(prompt, cwd, isFix);
    return;
  }

  emit({ type: 'item.completed', item: { id: 'm0', type: 'agent_message', text: 'Acknowledged.' } });
  emit({ type: 'turn.completed', usage: { input_tokens: 3, output_tokens: 2 } });
  finish(0);
}

function writeImplementation(prompt, cwd, isFix) {
  const featureText = /\[html\]/i.test(prompt)
    ? 'html line <script>alert("x")</script> & done\n'
    : 'fake implementation v1\n';
  fs.writeFileSync(path.join(cwd, 'feature.txt'), featureText, 'utf8');
  if (/\[fix-first\]/i.test(prompt)) {
    fs.writeFileSync(path.join(cwd, 'notes.txt'), isFix ? 'fixed value\n' : 'NEEDS_FIX\n', 'utf8');
  }
  emit({ type: 'item.started', item: { id: 'fc1', type: 'file_change', changes: [{ path: 'feature.txt', kind: 'add' }], status: 'in_progress' } });
  emit({ type: 'item.completed', item: { id: 'fc1', type: 'file_change', changes: [{ path: 'feature.txt', kind: 'add' }], status: 'completed' } });
  emit({
    type: 'item.completed',
    item: { id: 'c3', type: 'command_execution', command: 'write feature files', status: 'completed', aggregated_output: 'files written' }
  });
  const text = isFix ? 'Fixed notes.txt and kept the feature implementation.' : 'Implemented the requested feature in feature.txt.';
  emit({ type: 'item.completed', item: { id: 'm3', type: 'agent_message', text } });
  emit({ type: 'turn.completed', usage: { input_tokens: 30, output_tokens: 15 } });
  finish(0);
}