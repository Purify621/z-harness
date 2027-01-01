/**
 * Local desktop launcher for this checkout.
 *
 *   node scripts/zharness-desktop.mjs dev
 *   node scripts/zharness-desktop.mjs pack
 *   node scripts/zharness-desktop.mjs pack --print
 *
 * `dev` runs the existing desktop dev server. `pack` publishes an unsigned
 * Windows installer whose version is `<product>.<YYYYMMDD>.<sequence>`.
 * The product version stays in the manifests. The sequence is the next free
 * index for today's local date, taken from the pack record and from installer
 * filenames already in the desktop output directories. Changing the product
 * version in both the root and `apps/desktop` manifests starts a new prefix;
 * the next pack of that prefix is `<prefix>.<today>.1`. After a finished
 * pack, the script prints that version and the installer SHA-256.
 */

import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createReadStream, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readProductBrand } from '../brand/product.mjs'
import { desktopBuildVersionPrefix, validateDesktopBuildVersion } from '../apps/desktop/scripts/desktop-build-version.mjs'
import { desktopArtifactOutput, desktopTargetBuildPaths } from '../apps/desktop/scripts/desktop-build-paths.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const target = 'win-x64'
const recordPath = join(root, 'apps', 'desktop', '.desktop-build', 'pack-record.json')

/**
 * @param {string} path Manifest path.
 * @returns {string} Declared version.
 */
function readManifestVersion(path) {
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  if (typeof manifest.version !== 'string' || manifest.version === '') {
    throw new Error(`${path} has no version`)
  }
  return manifest.version
}

/**
 * @param {Date} date Local date to format.
 * @returns {string} `YYYYMMDD` in the host time zone.
 */
function dateSegment(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${String(date.getFullYear())}${month}${day}`
}

/**
 * @returns {string[]} Versions already reserved by a finished local pack.
 */
function recordedVersions() {
  let text
  try {
    text = readFileSync(recordPath, 'utf8')
  }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return []
    throw error
  }
  const value = JSON.parse(text)
  if (typeof value !== 'object' || value === null || !Array.isArray(value.versions)) {
    throw new Error(`${recordPath} must be an object with a versions array`)
  }
  return value.versions.filter(version => typeof version === 'string')
}

/**
 * @param {string} directory Installer directory.
 * @returns {string[]} Versions parsed from zharness and upstream artifact names.
 */
function artifactVersions(directory) {
  let names
  try {
    names = readdirSync(directory)
  }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return []
    throw error
  }
  const pattern = /^(?:zharness|deepseek-harness)-(.+)-(?:win|mac|linux)-(?:x64|arm64)(?:-unsigned|-unnotarized)?\.(?:exe|dmg|zip)$/u
  return names.flatMap(name => {
    const version = pattern.exec(name)?.[1]
    return version === undefined ? [] : [version]
  })
}

/**
 * @param {string} productVersion Manifest version, such as `0.3.0-alpha.1`.
 * @param {readonly string[]} taken Versions already used.
 * @param {string} date Local `YYYYMMDD`.
 * @returns {string} Next build version for that product prefix and date.
 */
export function nextDesktopPackVersion(productVersion, taken, date) {
  const prefix = `${desktopBuildVersionPrefix(productVersion)}${date}.`
  let max = 0
  for (const version of taken) {
    if (!version.startsWith(prefix)) continue
    const index = version.slice(prefix.length)
    if (/^\d+$/u.test(index)) max = Math.max(max, Number(index))
  }
  return validateDesktopBuildVersion(`${prefix}${String(max + 1)}`, productVersion)
}

/**
 * @returns {string} Product version shared by the desktop app and the root manifest.
 */
function productVersion() {
  const desktop = readManifestVersion(join(root, 'apps', 'desktop', 'package.json'))
  const workspace = readManifestVersion(join(root, 'package.json'))
  if (desktop !== workspace) {
    throw new Error(`desktop version ${desktop} does not match root version ${workspace}; change both prefixes together`)
  }
  return desktop
}

/**
 * @returns {string[]} Versions already taken for numbering.
 */
function takenVersions() {
  const paths = desktopTargetBuildPaths(target)
  const unsigned = desktopArtifactOutput(paths, { unsigned: true, skipNotarization: false }).directory
  const signed = desktopArtifactOutput(paths, { unsigned: false, skipNotarization: false }).directory
  return [...recordedVersions(), ...artifactVersions(unsigned), ...artifactVersions(signed)]
}

/**
 * @param {string} version Build version a finished pack published.
 */
/**
 * @param {string} version Build version this pack published.
 * @returns {string} Unsigned Windows installer written for that version.
 */
function installerPath(version) {
  const paths = desktopTargetBuildPaths(target)
  const directory = desktopArtifactOutput(paths, { unsigned: true, skipNotarization: false }).directory
  const packageName = readProductBrand()?.packageName ?? 'zharness'
  return join(directory, `${packageName}-${version}-win-x64-unsigned.exe`)
}

/**
 * @param {string} path File to hash.
 * @returns {Promise<string>} Uppercase SHA-256 hex of the file bytes.
 */
function sha256File(path) {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('error', rejectHash)
    stream.on('data', chunk => { hash.update(chunk) })
    stream.on('end', () => { resolveHash(hash.digest('hex').toUpperCase()) })
  })
}

/**
 * @param {string} version Build version a finished pack published.
 */
function rememberVersion(version) {
  const versions = [...new Set([...recordedVersions(), version])]
  mkdirSync(dirname(recordPath), { recursive: true })
  writeFileSync(recordPath, `${JSON.stringify({ prefix: productVersion(), versions }, null, 2)}\n`)
}

/**
 * @param {string[]} args Arguments after the pnpm executable.
 * @returns {Promise<void>} Resolves when the command exits 0.
 */
function runPnpm(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('pnpm', args, { cwd: root, stdio: 'inherit', shell: true })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`pnpm ${args.join(' ')} exited ${code ?? 'null'}`))
    })
  })
}

async function main() {
  const command = process.argv[2]
  const rest = process.argv.slice(3)
  if (command === 'dev') {
    await runPnpm(['run', 'dev:desktop', ...rest])
    return
  }
  if (command === 'pack') {
    const printOnly = rest.includes('--print')
    const forwarded = rest.filter(arg => arg !== '--print')
    const version = nextDesktopPackVersion(productVersion(), takenVersions(), dateSegment())
    process.stdout.write(`zharness pack: ${version}\n`)
    const { productDistribution } = await import('../packages/client/ui-capabilities/src/distribution.ts')
    const distribution = productDistribution(join(root, 'brand'))
    process.stdout.write('智界业务能力打包清单\n' + distribution.inventory + '\n')
    if (printOnly) {
      process.stdout.write('zharness pack: print only, packaging was not started\n')
      return
    }
    await runPnpm(['run', 'package:desktop:win:x64:unsigned', '--', '--build-version', version, ...forwarded])
    const installer = installerPath(version)
    let sha256
    try {
      sha256 = await sha256File(installer)
    }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        throw new Error(`zharness pack: installer not found: ${installer}`)
      }
      throw error
    }
    distribution.verify(join(dirname(installer), 'win-unpacked', 'resources', 'brand'))
    process.stdout.write('智界业务能力产物校验通过  ' + distribution.summary + '\n')
    rememberVersion(version)
    process.stdout.write(`zharness pack: finished\nversion: ${version}\nsha256:  ${sha256}\nfile:    ${installer}\n`)
    return
  }
  process.stderr.write(`Usage:
  node scripts/zharness-desktop.mjs dev
  node scripts/zharness-desktop.mjs pack
  node scripts/zharness-desktop.mjs pack --print
`)
  process.exitCode = 1
}

const launched = process.argv[1]
if (launched !== undefined && import.meta.url === pathToFileURL(resolve(launched)).href) {
  await main()
}
