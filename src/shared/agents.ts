/**
 * Starter agent configuration (Stage 10), migrated from Agent-Academy.
 *
 * Only the configuration half of that project lands here: providers, models,
 * agent profiles and the global MCP servers. The BrainStorm meeting room stays
 * where it is for now.
 *
 * Money is part of the model: `billing: 'free'` may run any task type, a paid
 * model may only plan / decide / review (see `isTaskAllowedForBilling`). The
 * defaults below are deliberately free-first — the paid ones are there to be
 * added by hand, not silently billed.
 */
import type { AgentModel, AgentProvider, McpServer } from './types'

const STAMP = '2026-01-01T00:00:00.000Z'

/** Plain counter: reading the array being initialised would hit a TDZ. */
let nextOrder = 0

function provider(
  id: string,
  name: string,
  baseURL: string,
  apiKeyEnv: string,
  apiKeyRequired = true,
): AgentProvider {
  return {
    id,
    name,
    kind: 'openai-compatible',
    baseURL,
    apiKeyEnv,
    apiKeyRequired,
    builtin: true,
    order: nextOrder++,
    createdAt: STAMP,
    updatedAt: STAMP,
    deletedAt: null,
  }
}

/** Defaults requested in Stage10: DeepSeek, ant-ling, OpenRouter, OpenCode (＋local Ollama). */
export const DEFAULT_PROVIDERS: AgentProvider[] = [
  provider('deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', 'DEEPSEEK_API_KEY'),
  provider('antling', 'Ant Ling', 'https://api.ant-ling.com/v1', 'ANTLING_API_KEY'),
  provider('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'OPENROUTER_API_KEY'),
  // The name as it appears in the project's .env today; lookup also tolerates
  // case / punctuation drift, so OPENCODE_API_KEY works if you rename it.
  provider('opencode', 'OpenCode', 'https://opencode.ai/inference/openai/v1', 'OPENCODER_API_kEY'),
  provider('ollama', 'Ollama (local)', 'http://localhost:11434/v1', 'OLLAMA_API_KEY', false),
]

function model(
  providerId: string,
  providerModelId: string,
  label: string,
  billing: 'free' | 'paid',
  contextWindow?: number,
): AgentModel {
  return {
    id: `${providerId}/${providerModelId}`,
    providerId,
    providerModelId,
    label,
    billing,
    ...(contextWindow ? { contextWindow } : {}),
    enabled: true,
    builtin: true,
    order: nextOrder++,
    createdAt: STAMP,
    updatedAt: STAMP,
    deletedAt: null,
  }
}

/** Free models first — they are what a fresh install can actually run. */
export const DEFAULT_MODELS: AgentModel[] = [
  // DeepSeek is a paid API (cheap); the label is honest, the policy decides.
  model('deepseek', 'deepseek-chat', 'DeepSeek Chat', 'paid', 128_000),
  model('deepseek', 'deepseek-reasoner', 'DeepSeek Reasoner', 'paid', 128_000),
  model('ollama', 'qwen2.5-coder:7b', 'Qwen2.5 Coder 7B (local)', 'free', 32_000),
  model('ollama', 'llama3.2:3b', 'Llama 3.2 3B (local)', 'free', 128_000),
  model('openrouter', 'baidu/ernie-5.5-flash-preview:free', 'ERNIE 5.5 Flash', 'free', 128_000),
  model('openrouter', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'Nemotron 3 Ultra 550B', 'free'),
  model('openrouter', 'google/gemma-4-31b-it:free', 'Gemma 4 31B', 'free', 128_000),
  model('openrouter', 'anthropic/claude-sonnet-4.5', 'Claude Sonnet 4.5', 'paid', 200_000),
  model('opencode', 'deepseek-v4.1-flash-free', 'DeepSeek V4.1 Flash', 'free', 128_000),
  model('opencode', 'grok-code-fast-1', 'Grok Code Fast', 'free', 256_000),
  model('antling', 'ant-ling-large', 'Ant Ling Large', 'paid', 128_000),
]

/** The app's own MCP server is configured by the backend; it is only listed here. */
export const DEFAULT_MCP_SERVERS: McpServer[] = [
  {
    id: 'todo',
    name: 'Todo',
    transport: 'http',
    endpoint: 'http://127.0.0.1:7317/mcp',
    args: [],
    tokenEnv: 'TODO_MCP_TOKEN',
    builtin: true,
    enabled: true,
    order: 0,
    createdAt: STAMP,
    updatedAt: STAMP,
    deletedAt: null,
  },
]
