/** Skip workspace tsdown: this package emits `lib/` through its esbuild scripts. */
import type { UserConfig } from 'tsdown'

const SKIP_WORKSPACE_BUILD: UserConfig = { entry: '' }

export default (): UserConfig[] => [SKIP_WORKSPACE_BUILD]
