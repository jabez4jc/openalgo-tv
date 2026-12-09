// Runs in the probe's sandboxed frame: what the chart page could reach of the app around it.
function reach(read) {
  try {
    read()
    return 'reachable'
  } catch {
    return 'blocked'
  }
}

parent.postMessage(
  {
    parent: reach(() => parent.document.title),
    storage: reach(() => localStorage.length),
  },
  '*',
)
