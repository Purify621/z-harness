/** Stand-in for the generated Remote when lib/ has not been built.
 * Retain a real namespace descriptor so the Settings shell exercises the CUA UI mount.
 */
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import { z } from 'zod'

export default createTypertRemoteInfo({
  package: '@deepseek-ai/dsh-cua',
  methods: {
    'cuaAccess/applications': {
      service: 'cuaAccess',
      invocation: { kind: 'direct' },
      parameters: [],
      result: {
        mode: 'strict',
        typeSymbol: '@deepseek-ai/dsh-cua/types#CuaApplicationState',
        create: () => {
          const app = z.object({ id: z.string(), name: z.string(), executablePath: z.string().optional(), iconPath: z.string().optional() })
          return z.object({ allowedApps: z.array(app), blockedApps: z.array(app), persistentAvailable: z.boolean() })
        },
        jsonSchema: {},
      },
    },
  },
}, z)
