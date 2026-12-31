/**
 * Build the client bundle to lib/client.js.
 *
 * The bundle is a closure-factory artifact for the dsh web shell:
 * - externals resolve through the injected require (the loader module table:
 *   react, cordis, @deepseek-ai/dsh-client-ui-* — never bundled);
 * - the CJS-style factory wrapper matches what the host's client-modules
 *   loader expects (loader table entries only; no globals).
 */
import { build } from 'esbuild'
import { clientBuildOptions, id } from './client-build-options.mjs'

await build(clientBuildOptions)


console.log(`[ui-capabilities] client bundle written to lib/client.js (${id})`)