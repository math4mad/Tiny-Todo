/**
 * Stage 6 — the starter link catalog.
 *
 * Laid down once per library (`linksSeededAt`), then owned by the user: edit,
 * add, delete, rename the categories. Kept in code instead of a JSON fixture so
 * the seed ships with the app and never needs a fetch.
 */
import { createId, type Id } from '@/shared/types'

export interface SeedCategory {
  /** stable seed handle, resolved to a real id when seeding */
  key: string
  title: string
  color: string
}

export interface SeedLink {
  categoryKey: string
  title: string
  url: string
  notes?: string
}

export const SEED_CATEGORIES: SeedCategory[] = [
  { key: 'ts-js', title: 'TS/JS', color: '#3178c6' },
  { key: 'react', title: 'React', color: '#0a84ff' },
  { key: 'prompt', title: 'Prompt Engineering', color: '#bf5af2' },
  { key: 'agent', title: 'Agent', color: '#ff9f0a' },
  { key: 'llm', title: 'LLM', color: '#30d158' },
]

export const SEED_LINKS: SeedLink[] = [
  // TS/JS
  { categoryKey: 'ts-js', title: 'TypeScript Handbook', url: 'https://www.typescriptlang.org/docs/handbook/intro.html' },
  { categoryKey: 'ts-js', title: 'TypeScript Playground', url: 'https://www.typescriptlang.org/play' },
  { categoryKey: 'ts-js', title: 'MDN Web Docs', url: 'https://developer.mozilla.org/zh-CN/docs/Web' },
  { categoryKey: 'ts-js', title: 'TC39 proposals', url: 'https://github.com/tc39/proposals' },
  { categoryKey: 'ts-js', title: 'Node.js API', url: 'https://nodejs.org/docs/latest/api/' },
  { categoryKey: 'ts-js', title: 'TinyJS docs', url: 'https://tinyjs.app/docs', notes: 'the desktop shell this app runs on' },

  // React
  { categoryKey: 'react', title: 'React 学习', url: 'https://zh-hans.react.dev/learn' },
  { categoryKey: 'react', title: 'React API reference', url: 'https://react.dev/reference/react' },
  { categoryKey: 'react', title: 'Redux Toolkit', url: 'https://redux-toolkit.js.org/introduction/getting-started' },
  { categoryKey: 'react', title: 'TanStack Query', url: 'https://tanstack.com/query/latest/docs/framework/react/overview' },
  { categoryKey: 'react', title: 'Tailwind CSS', url: 'https://tailwindcss.com/docs' },
  { categoryKey: 'react', title: 'shadcn/ui', url: 'https://ui.shadcn.com/docs/components' },
  { categoryKey: 'react', title: 'Motion', url: 'https://motion.dev/docs' },

  // Prompt Engineering
  { categoryKey: 'prompt', title: 'Anthropic — prompt engineering', url: 'https://docs.claude.com/en/docs/build-with-claude/prompt-engineering/overview' },
  { categoryKey: 'prompt', title: 'OpenAI — prompt engineering', url: 'https://platform.openai.com/docs/guides/prompt-engineering' },
  { categoryKey: 'prompt', title: 'Gemini — prompting strategies', url: 'https://ai.google.dev/gemini-api/docs/prompting-strategies' },
  { categoryKey: 'prompt', title: 'Prompt Engineering Guide', url: 'https://www.promptingguide.ai/' },
  { categoryKey: 'prompt', title: 'Learn Prompting', url: 'https://learnprompting.org/docs/introduction' },

  // Agent
  { categoryKey: 'agent', title: 'Model Context Protocol', url: 'https://modelcontextprotocol.io/docs/getting-started/intro' },
  { categoryKey: 'agent', title: 'Claude Agent SDK', url: 'https://docs.claude.com/en/api/agent-sdk/overview' },
  { categoryKey: 'agent', title: 'LangGraph', url: 'https://langchain-ai.github.io/langgraph/' },
  { categoryKey: 'agent', title: 'OpenAI Agents SDK', url: 'https://openai.github.io/openai-agents-python/' },
  { categoryKey: 'agent', title: 'AutoGen', url: 'https://microsoft.github.io/autogen/' },
  { categoryKey: 'agent', title: 'Vercel AI SDK', url: 'https://sdk.vercel.ai/docs' },

  // LLM
  { categoryKey: 'llm', title: 'Anthropic API', url: 'https://docs.claude.com/en/api/overview' },
  { categoryKey: 'llm', title: 'OpenAI API', url: 'https://platform.openai.com/docs/api-reference' },
  { categoryKey: 'llm', title: 'Gemini API', url: 'https://ai.google.dev/gemini-api/docs' },
  { categoryKey: 'llm', title: 'Ollama', url: 'https://ollama.com/', notes: 'local models' },
  { categoryKey: 'llm', title: 'Hugging Face Docs', url: 'https://huggingface.co/docs' },
  { categoryKey: 'llm', title: 'LMArena', url: 'https://lmarena.ai/' },
]

/** Seed ids are derived, so re-seeding the same catalog can never duplicate rows. */
export function seedCategoryId(key: string): Id {
  return `linkcat_${key}`
}

export function seedLinkId(categoryKey: string, index: number): Id {
  return `link_${categoryKey}_${index + 1}`
}

export function newCategoryId(): Id {
  return createId('linkcat')
}
