#!/usr/bin/env node
/**
 * Reserve this code project's todo project.
 *
 * Reads `tiny-todo.json` from the project root:
 *
 *   { "projectKey": "tiny-todo", "title": "TinyTodo" }
 *
 * and calls the running app's MCP `ensure_project` tool (idempotent, so it is
 * safe to run at project init, in CI, or after a rename). It also prints the
 * canonical `tiny-todo://projects/<key>/tasks` link.
 *
 * Token and port come from the app's tinyjs store, or from
 * TODO_MCP_TOKEN / TODO_MCP_PORT. The app must be running.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const APP_ID = process.env.TODO_APP_ID ?? 'com.todo.desktop'
const storePath =
  process.platform === 'darwin'
    ? join(homedir(), 'Library', 'Application Support', APP_ID, 'store.json')
    : join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), APP_ID, 'store.json')

function readStore() {
  try {
    return JSON.parse(readFileSync(storePath, 'utf8'))
  } catch {
    return {}
  }
}

const store = readStore()
const token = process.env.TODO_MCP_TOKEN ?? store['mcp.token']
const port = Number(process.env.TODO_MCP_PORT ?? store['mcp.port'] ?? 7317)

if (!token) {
  console.error('No MCP token. Start Todo once, or set TODO_MCP_TOKEN.')
  process.exit(1)
}

let config
try {
  config = JSON.parse(readFileSync(new URL('../tiny-todo.json', import.meta.url), 'utf8'))
} catch {
  config = {}
}

const projectKey = process.env.TODO_PROJECT_KEY ?? config.projectKey
if (!projectKey) {
  console.error('No projectKey. Add one to tiny-todo.json or set TODO_PROJECT_KEY.')
  process.exit(1)
}

const url = `http://127.0.0.1:${port}/mcp`
let nextId = 0

async function rpc(method, params) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++nextId, method, params }),
  })
  const payload = await response.json()
  if (payload.error) throw new Error(payload.error.message)
  return payload.result
}

try {
  await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'todo-init', version: '1' },
  })
  const result = await rpc('tools/call', {
    name: 'ensure_project',
    arguments: {
      key: projectKey,
      title: config.title,
      notes: config.notes,
      area: config.area,
      color: config.color,
    },
  })
  const body = JSON.parse(result.content[0].text)
  if (result.isError) throw new Error(body.error ?? 'ensure_project failed')

  const project = body.project
  console.log(
    `${body.created ? 'Created' : 'Linked'} project ${project.key} (${project.id}) — ${project.uri}`,
  )
  console.log(`Open: ${project.uri}`)
} catch (error) {
  console.error(`todo-init failed: ${error.message}`)
  console.error(`Is Todo running with MCP enabled? Expected ${url}`)
  process.exit(1)
}
