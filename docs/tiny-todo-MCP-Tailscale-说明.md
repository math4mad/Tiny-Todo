# Tiny-Todo MCP Server 与 Tailscale 映射说明

> 生成时间：2025-12-15（本机 m1pro-32-512）

## 1. 结论

- Tiny-Todo 的 MCP server **本身已开启**（`mcp.enabled = true`、`running = true`），无需手动启动。
- 实际监听端口是 **60060**（不是默认的 7317）：应用 Store 中保存了 `mcp.port = 60060`，推测是某次启动时 7317 被占用后自动换端口并写回。
- **7317 端口当前没有服务监听**。如确需固定 7317，需将 `mcp.port` 改回 7317 并重启 Tiny-Todo。
- Tailscale 已配置为 **tailnet-only（仅本账户设备可访问）**，未开启 Funnel 公网暴露。

## 2. 服务信息

| 项目 | 值 |
|---|---|
| MCP 服务地址（本机） | `http://127.0.0.1:60060/mcp` |
| SSE 地址 | `http://127.0.0.1:60060/sse` |
| 健康检查 | `http://127.0.0.1:60060/health` |
| 描述文件 | `~/Library/Application Support/com.todo.desktop/mcp.json` |
| 数据目录 | `~/Library/Application Support/com.todo.desktop/` |
| 数据库 | `~/Library/Application Support/com.todo.desktop/todo.db` |
| 认证 | Bearer token：保存在 `mcp.json` 的 `authorization` / `token` 字段 |
| 相关配置 | `store.json` 中 `mcp.enabled` / `mcp.port` / `mcp.token` |

### 查看 MCP 状态

```bash
curl -s http://127.0.0.1:60060/health | python3 -m json.tool
cat "$HOME/Library/Application Support/com.todo.desktop/mcp.json"
```

## 3. Tailscale 映射（当前生效配置）

全部为 **tailnet only**（只有登录同一 Tailscale 账户、在该 tailnet 内的设备能访问）：

| Tailnet 地址 | 代理到本机 |
|---|---|
| `https://m1pro-32-512.tailb66df7.ts.net:10000/` | `http://127.0.0.1:60060`（Tiny-Todo MCP） |
| `https://m1pro-32-512.tailb66df7.ts.net` | `http://127.0.0.1:8787`（local-mcp，原有配置） |
| `https://m1pro-32-512.tailb66df7.ts.net:8443` | `http://127.0.0.1:5173`（Vite 开发服务，原有配置） |

验证：

```bash
curl -s https://m1pro-32-512.tailb66df7.ts.net:10000/health
```

### 查看 / 修改映射

```bash
# 查看 serve / funnel 状态
tailscale serve status
tailscale funnel status

# 关闭 :10000 的映射
tailscale serve --https=10000 off

# 重新开启（tailnet-only）
tailscale serve --bg --https=10000 http://127.0.0.1:60060

# 如需临时公网暴露（Funnel，注意风险）
tailscale funnel --bg --https=10000 http://127.0.0.1:60060

# 关闭 Funnel，回到 tailnet-only
tailscale funnel --https=10000 off
tailscale serve --bg --https=10000 http://127.0.0.1:60060
```

## 4. 安全说明

- 当前 `tailscale serve` 是 **tailnet 私有**，只有你账户下的设备能访问，不会暴露到公网。
- **`tailscale funnel` 是公网暴露**：任何拿到 URL 的人都能从互联网访问。之前一次尝试曾短暂开启 Funnel（映射 7317，无服务），现已关闭并改回 tailnet-only。
- MCP 接口有 Bearer token 保护，但 token 属于敏感凭证，不要外传；如需轮换：Tiny-Todo 设置 → MCP（或应用内"轮换 token"功能）。
- 不要将 `mcp.json` 内容（含 token）提交到代码仓库或发到公开渠道。
- 修改端口为 7317（可选）：在 `store.json` 将 `mcp.port` 改为 `7317` 后重启 Tiny-Todo，再执行：
  ```bash
  tailscale serve --bg --https=10000 http://127.0.0.1:7317
  ```
