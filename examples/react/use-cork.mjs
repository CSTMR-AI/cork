import { useEffect, useState } from 'react'

// One Cork application for each mounted component. Cork cancels by stopping an
// application, so unmounting cancels exactly this component's calls.
// Pass a `start` function that keeps its identity between renders.
export function useCorkApp(start) {
  const [app,setApp] = useState(null)
  useEffect(()=>{
    let mounted = true
    const starting = start()
    starting.then(
      value=>{ if (mounted) setApp(()=>value) },
      error=>console.error('Cork application did not start: '+error.name))
    return ()=>{
      mounted = false
      setApp(null)
      starting.then(value=>value.stop(),()=>{})
    }
  },[start])
  return app
}
