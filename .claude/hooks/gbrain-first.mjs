#!/usr/bin/env node
// PreToolUse gate: the main thread's first tool call in a session is denied until a
// gbrain tool (search/recall/context_pack/...) has run. AGENTS.md "Project Memory (gbrain)" as a hard rule.
// ponytail: fails open after MAX_DENIALS so an unreachable gbrain can't wedge a session.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const MAX_DENIALS = 3
// Tools needed to reach gbrain or to talk to the user; never gated.
const EXEMPT = new Set(['ToolSearch', 'AskUserQuestion', 'Skill', 'TodoWrite'])

export const REASON =
  'gbrain first (AGENTS.md, Project Memory). Before any other tool: load mcp__gbrain__search and mcp__gbrain__recall ' +
  'via ToolSearch, search the brain for this task area (gotchas, past corrections, conventions; ' +
  'try a second phrasing if thin), then retry. Put what you find in every subagent brief.'

/** @returns {'allow' | 'deny'} */
export function decide({ session_id, tool_name, agent_id }, dir, env = process.env) {
  if (!session_id || agent_id || env.CLAUDE_CODE_REMOTE === 'true' || EXEMPT.has(tool_name)) return 'allow'
  mkdirSync(dir, { recursive: true })
  const done = join(dir, `${session_id}.done`)
  const tries = join(dir, `${session_id}.denials`)
  if (tool_name?.startsWith('mcp__gbrain__') || existsSync(done)) {
    writeFileSync(done, '')
    return 'allow'
  }
  const denials = existsSync(tries) ? Number(readFileSync(tries, 'utf8')) || 0 : 0
  if (denials >= MAX_DENIALS) {
    writeFileSync(done, '')
    return 'allow'
  }
  writeFileSync(tries, String(denials + 1))
  return 'deny'
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'))
    if (decide(input, join(tmpdir(), 'claude-gbrain-first')) === 'deny') {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: REASON,
          },
        })
      )
    }
  } catch {
    // Fail open: a broken gate must never block work.
  }
}
