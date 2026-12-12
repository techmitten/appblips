import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'

function App() {
  const [n, setN] = useState(0)
  return (
    <main style={{ fontFamily: 'system-ui', textAlign: 'center', padding: 40 }}>
      <h1>Counter</h1>
      <button onClick={() => setN(n + 1)} style={{ fontSize: 24, padding: '12px 24px' }}>Tapped {n} times</button>
    </main>
  )
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
