/** Sandboxed bridge for the COS login window. */

import { contextBridge, ipcRenderer } from 'electron'
import { COS_LOGIN_IPC, type CosLoginResult } from './cos-login-api.ts'

contextBridge.exposeInMainWorld('cosLogin', {
  submit: (account: string, password: string, remember: boolean): Promise<CosLoginResult> =>
    ipcRenderer.invoke(COS_LOGIN_IPC.submit, account, password, remember) as Promise<CosLoginResult>,
})
