/* eslint-disable @typescript-eslint/no-require-imports -- Electron test helper. */
// Generate a playable fixture without relying on a user's media library or ffmpeg.
module.exports = async function createVideoFixture(BrowserWindow, destination) {
  const window = new BrowserWindow({
    show: false,
    webPreferences: { backgroundThrottling: false }
  })
  try {
    await window.loadURL('about:blank')
    const bytes = await window.webContents.executeJavaScript(`(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 32
      const context = canvas.getContext('2d')
      const stream = canvas.captureStream(20)
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
      const chunks = []
      recorder.ondataavailable = event => chunks.push(event.data)
      const stopped = new Promise(resolve => recorder.onstop = resolve)
      recorder.start()
      let frame = 0
      const timer = setInterval(() => {
        context.fillStyle = frame++ % 2 ? 'red' : 'blue'
        context.fillRect(0, 0, 32, 32)
      }, 50)
      await new Promise(resolve => setTimeout(resolve, 3000))
      recorder.stop()
      await stopped
      clearInterval(timer)
      stream.getTracks().forEach(track => track.stop())
      return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
    })()`)
    await require('node:fs/promises').writeFile(destination, Buffer.from(bytes))
  } finally {
    window.destroy()
  }
}
