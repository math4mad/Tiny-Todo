import { Nav } from '../components/Nav'
import { Footer } from '../components/Footer'
import { Hero } from './Hero'
import { Workflow } from './Workflow'
import { Features } from './Features'
import { Showcase } from './Showcase'
import { QuickStart } from './QuickStart'
import { Resources } from './Resources'

/** 项目主页：落地页各区块按叙事顺序组合。 */
export function Landing() {
  return (
    <div className="min-h-screen overflow-x-hidden">
      <Nav active="home" />
      <main>
        <Hero />
        <Workflow />
        <Features />
        <Showcase />
        <QuickStart />
        <Resources />
      </main>
      <Footer />
    </div>
  )
}
