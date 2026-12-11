import type { AgentModel, AgentProfile, AgentProvider } from '../../src/shared/types'

/** Minimal, valid Agent Academy records for tests. */
const stamp = '2026-01-01T00:00:00.000Z'

export function makeAgentProvider(overrides: Partial<AgentProvider> = {}): AgentProvider {
  return {
    id: 'prov_test',
    name: 'Test provider',
    kind: 'openai',
    baseURL: 'https://api.example.com/v1',
    apiKeyEnv: 'TEST_API_KEY',
    apiKeyRequired: true,
    builtin: false,
    order: 1,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...overrides,
  }
}

export function makeAgentModel(overrides: Partial<AgentModel> = {}): AgentModel {
  return {
    id: 'prov_test/model',
    providerId: 'prov_test',
    providerModelId: 'model',
    label: 'Model',
    billing: 'free',
    enabled: true,
    builtin: false,
    order: 1,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...overrides,
  }
}

export function makeAgentProfile(overrides: Partial<AgentProfile> = {}): AgentProfile {
  return {
    id: 'agent_test',
    name: 'Tester',
    role: 'worker',
    taskType: 'coding',
    modelId: 'prov_test/model',
    systemPrompt: '',
    mcpServerIds: [],
    enabled: true,
    order: 1,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...overrides,
  }
}
