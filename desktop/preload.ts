import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('station', {
  call: (op: string, input?: unknown) =>
    ipcRenderer.invoke('station', op, input).then((x) => {
      if (x.error) throw Error(x.error)
      return x.result
    }),
  listen: (cb: (type: string, data: any) => void) => {
    const fn = (_: unknown, type: string, data: any) => cb(type, data)
    ipcRenderer.on('notify', fn)
    return () => ipcRenderer.removeListener('notify', fn)
  },
})
