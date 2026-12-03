# clone a  todo list 


参考 > https://chat.deepseek.com/share/1emyf65vootyebpbhu 的类型和伪代码

##  Instruction 
1. [TinyJS](https://tinyjs.app)  init   will be with  skill
2. typescript+React+Redux+tailwind/shadcn
3. tray menu plus desktop
4. sync with icloud
5. add transition

## Todo link (human ↔ agent)

This project is tracked by the Todo app under a reserved project key.

- Project key: `tiny-todo`
- Board: `tiny-todo://projects/tiny-todo/tasks`
- Config: [`tiny-todo.json`](tiny-todo.json)

Keep the two sides in sync:

```sh
node scripts/todo-init.mjs   # ensure_project: idempotent, safe to re-run
```

Agents read and write tasks through the app's MCP server
(`http://127.0.0.1:7317/mcp`, token in Todo → Settings → MCP). Address the
project by key (`tiny-todo`), by its `tiny-todo://` link, or by title in
`todo` tool calls. When work is planned or finished, add/complete the matching
task in that project instead of keeping a parallel list.
