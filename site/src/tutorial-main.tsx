import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Tutorial } from './tutorial/Tutorial'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Tutorial />
  </StrictMode>,
)
