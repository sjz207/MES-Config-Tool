/** 文件读写抽象层：离线版用浏览器 API，未来服务器版只换这一层的实现 */

export interface PickedFile {
  name: string
  text: string
}

type FsApi = Window & {
  showOpenFilePicker?: (opts?: unknown) => Promise<FileSystemFileHandle[]>
  showSaveFilePicker?: (opts?: unknown) => Promise<FileSystemFileHandle>
}

const PICKER_TYPES = [{
  description: '配置文件',
  accept: { 'application/json': ['.json', '.mesprofile'] },
}]

/** input 降级：file:// 直接打开 dist/index.html 时也能用 */
function pickWithInput(accept: string): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.display = 'none'
    document.body.appendChild(input)
    input.addEventListener('change', async () => {
      const file = input.files?.[0]
      document.body.removeChild(input)
      if (!file) return resolve(null)
      resolve({ name: file.name, text: await file.text() })
    }, { once: true })
    input.click()
  })
}

export async function pickTextFile(accept = '.json,.mesprofile'): Promise<PickedFile | null> {
  const w = window as FsApi
  if (typeof w.showOpenFilePicker === 'function') {
    try {
      const [handle] = await w.showOpenFilePicker({
        types: PICKER_TYPES, multiple: false,
      })
      const file = await handle.getFile()
      return { name: file.name, text: await file.text() }
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === 'AbortError') return null
      // API 受限（非安全上下文/权限）时落到 input 降级
    }
  }
  return pickWithInput(accept)
}

/** 保存文件；浏览器支持文件句柄时走原生另存，否则走 Blob 下载 */
export async function saveTextFile(name: string, text: string): Promise<void> {
  const w = window as FsApi
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: name, types: PICKER_TYPES,
      })
      const stream = await handle.createWritable()
      await stream.write(text)
      await stream.close()
      return
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      // 落到下载降级
    }
  }
  const url = URL.createObjectURL(new Blob([text], {
    type: 'application/json;charset=utf-8',
  }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
