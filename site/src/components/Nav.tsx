import { useState } from 'react'
import { Menu, X } from 'lucide-react'
import { GithubIcon } from './GithubIcon'

const REPO_URL = 'https://github.com/math4mad/Tiny-Todo'

interface NavLink {
  label: string
  href: string
  /** 同页/站内页面与当前页一致时高亮 */
  page?: 'home' | 'tutorial'
}

const LINKS: NavLink[] = [
  { label: '工作流', href: './workflow.html' },
  { label: '功能', href: './index.html#features' },
  { label: '界面', href: './index.html#showcase' },
  { label: '快速开始', href: './index.html#quickstart' },
  { label: '使用教程', href: './tutorial.html', page: 'tutorial' },
  { label: 'API 文档', href: './api/index.html' },
]

/** 全站共用的顶部导航：sticky 玻璃拟态 + 移动端折叠菜单。 */
export function Nav({ active }: { active: 'home' | 'tutorial' }) {
  const [open, setOpen] = useState(false)

  const linkClass = (link: NavLink) => {
    const isActive = link.page === active
    return [
      'rounded-lg px-3 py-1.5 text-[13px] transition-colors',
      isActive
        ? 'bg-white/10 text-white'
        : 'text-white/60 hover:bg-white/5 hover:text-white',
    ].join(' ')
  }

  return (
    <header className="sticky top-0 z-50 border-b border-white/5 bg-[#05070d]/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <a href="./index.html" className="flex items-center gap-2.5" aria-label="Tiny-Todo 主页">
          <img src="./favicon.svg" alt="" className="size-7 rounded-lg" />
          <span className="text-[15px] font-semibold tracking-tight text-white">Tiny-Todo</span>
        </a>

        <nav className="hidden items-center gap-0.5 md:flex" aria-label="主导航">
          {LINKS.map((link) => (
            <a key={link.label} href={link.href} className={linkClass(link)}>
              {link.label}
            </a>
          ))}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="ml-1 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] text-white/60 transition-colors hover:bg-white/5 hover:text-white"
          >
            <GithubIcon className="size-3.5" />
            GitHub
          </a>
        </nav>

        <div className="flex items-center gap-2 md:hidden">
          <a
            href="./api/index.html"
            className="rounded-lg px-2.5 py-1.5 text-[12.5px] text-white/65 transition-colors hover:text-white"
          >
            API 文档
          </a>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-label={open ? '收起菜单' : '展开菜单'}
            className="flex size-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/75"
          >
            {open ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>
      </div>

      {open ? (
        <nav
          className="border-t border-white/5 bg-[#05070d]/95 px-5 py-3 md:hidden"
          aria-label="移动端导航"
        >
          <div className="flex flex-col gap-1">
            {LINKS.map((link) => (
              <a
                key={link.label}
                href={link.href}
                onClick={() => setOpen(false)}
                className={linkClass(link)}
              >
                {link.label}
              </a>
            ))}
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              onClick={() => setOpen(false)}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] text-white/60 hover:text-white"
            >
              <GithubIcon className="size-3.5" />
              GitHub
            </a>
          </div>
        </nav>
      ) : null}
    </header>
  )
}
