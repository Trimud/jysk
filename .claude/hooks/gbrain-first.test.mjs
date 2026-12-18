// node --test .claude/hooks/gbrain-first.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { decide } from './gbrain-first.mjs'

const fresh = () => mkdtempSync(join(tmpdir(), 'gbrain-first-'))

test('denies the first non-gbrain call, allows after a gbrain call', () => {
  const dir = fresh()
  assert.equal(decide({ session_id: 's', tool_name: 'Bash' }, dir, {}), 'deny')
  assert.equal(decide({ session_id: 's', tool_name: 'ToolSearch' }, dir, {}), 'allow')
  assert.equal(decide({ session_id: 's', tool_name: 'mcp__gbrain__search' }, dir, {}), 'allow')
  assert.equal(decide({ session_id: 's', tool_name: 'Bash' }, dir, {}), 'allow')
  assert.equal(decide({ session_id: 'other', tool_name: 'Read' }, dir, {}), 'deny')
})

test('skips subagents and remote sessions', () => {
  const dir = fresh()
  assert.equal(decide({ session_id: 's', tool_name: 'Grep', agent_id: 'a1' }, dir, {}), 'allow')
  assert.equal(decide({ session_id: 's', tool_name: 'Grep' }, dir, { CLAUDE_CODE_REMOTE: 'true' }), 'allow')
})

test('fails open after three denials', () => {
  const dir = fresh()
  for (let i = 0; i < 3; i++) assert.equal(decide({ session_id: 's', tool_name: 'Read' }, dir, {}), 'deny')
  assert.equal(decide({ session_id: 's', tool_name: 'Read' }, dir, {}), 'allow')
})
