import { settleGraph } from './graphEngine'
import type { WebData } from './sampleData'

// An external module worker keeps ngraph's generated physics code off the UI thread
// and preserves the application's strict document Content Security Policy.
self.onmessage = (event: MessageEvent<WebData>): void => {
  try {
    self.postMessage({ web: settleGraph(event.data) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
