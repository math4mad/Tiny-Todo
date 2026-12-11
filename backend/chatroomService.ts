/**
 * Stage 23/25 — ChatRoom-4-Agent as a local A2A service: probe, launch, tail its
 * log, and the board bridge that only talks to a service that is answering.
 */
import { loadEnv } from './agents'
import {
  chatRoomRepoPath,
  createChatRoomSupervisor,
  parseChatRoomConfig,
  probeChatRoom,
  resolveLaunchTarget,
  type ChatRoomSupervisor,
} from './chatroom'
import type { ChatRoomService } from './chatRoomBridge'
import { CHATROOM_BOARD_RELATIVE_PATH, importRoomBoard } from './roomImport'
import { currentLibrary, mutateLibrary } from './storage'
import { decode, exists } from './fsutil'


let chatRoom: ChatRoomSupervisor | null = null

/** Copy a child's output into the supervisor's bounded log tail. */
function pipeTail(
  stream: { getReader(): ReadableStreamDefaultReader<Uint8Array> } | null,
  sink: (chunk: string) => void,
): void {
  if (!stream) return
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) sink(decoder.decode(value))
      }
    } catch {
      // the child closed its pipe
    }
  })()
}

/**
 * Stage 23 — probe the A2A service and, when it is down, start the ChatRoom app
 * resolved from the library's `chatroom-4-agent` project. The child is killed
 * on quit; a service started by hand is reported as external and left alone.
 */
export async function ensureChatRoom(app: TinyApp): Promise<void> {
  const paths = await app.paths()
  const saved = await app.store.get('chatroom.config')
  const config = parseChatRoomConfig(saved)
  const supervisor = createChatRoomSupervisor({
    config,
    probe: (url) => probeChatRoom(url),
    launch: async () => {
      const env = await loadEnv(paths.data, paths.home).catch(() => ({
        values: {} as Record<string, string>,
        sources: [],
      }))
      const library = await currentLibrary()
      return resolveLaunchTarget({
        command: config.command,
        env: env.values,
        home: paths.home,
        repoPath: chatRoomRepoPath(library),
        exists,
      })
    },
    spawn: (target) => {
      const proc = tjs.spawn(target.argv, {
        cwd: target.cwd,
        env: target.env
          ? { ...(tjs.env as unknown as Record<string, string>), ...target.env }
          : undefined,
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      })
      pipeTail(proc.stdout, (chunk) => supervisor.appendLog(chunk))
      pipeTail(proc.stderr, (chunk) => supervisor.appendLog(chunk))
      return proc
    },
    persist: async (next) => {
      await app.store.set('chatroom.config', next)
    },
  })
  chatRoom = supervisor
  await supervisor.boot()
}

/** The board bridge only talks to a service that is actually answering. */
export function chatRoomService(): ChatRoomService | null {
  const status = chatRoom?.status()
  return status && status.state === 'running' ? { url: status.url } : null
}

/**
 * Stage 20 — 读取本机 ChatRoom-4-Agent 的 board.json 并幂等镜像进库。
 * 只读来源项目；重复导入不会产生重复的 topic/post。
 */
export async function importRoomBoardFromDisk(app: TinyApp) {
  const paths = await app.paths()
  const path = `${paths.home}/${CHATROOM_BOARD_RELATIVE_PATH}`
  if (!(await exists(path))) {
    throw new Error(`未找到 ChatRoom 黑板文件 / ChatRoom board not found: ${path}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(decode(await tjs.readFile(path)))
  } catch (error) {
    throw new Error(
      `无法解析 ChatRoom 黑板文件 / Could not read board.json: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  return importRoomBoard(
    { read: currentLibrary, write: (mutate) => mutateLibrary(app, mutate) },
    raw,
  ).then((result) => ({ ...result, path }))
}


/** Kill the child we started; a service started by hand is left alone. */
export function shutdownChatRoom(): void {
  chatRoom?.shutdownSync()
}

/** The lifecycle the MCP tools and the settings panel drive. */
export function chatroomLifecycle() {
  return {
    status: () => chatRoom?.status() ?? null,
    refresh: async () => chatRoom?.refresh() ?? null,
    start: async () => chatRoom?.start() ?? null,
    stop: async () => chatRoom?.stop() ?? null,
    configure: async (patch: Parameters<NonNullable<ChatRoomSupervisor['configure']>>[0]) =>
      chatRoom?.configure(patch) ?? null,
  }
}
