import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const packageUrl = 'https://tdcunchu.oss-cn-beijing.aliyuncs.com/agent/dsh-univer-office-0.8.1.tgz'
const packageSha256 = '7712133d5768b6b724f12c03f45cc180c2c2b54bf920b1d867588778afac2c53'
const packageRoot = fileURLToPath(new URL('../packages/builtin-plugin-univer-office/', import.meta.url))
const output = join(packageRoot, 'dist')
const stampFile = '.package-build'
const packageBuild = createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex')
const requiredFiles = [
  'lib/index.js',
  'lib/client.js',
  'lib/worker-child.mjs',
  'lib/telemetry-entry.js',
  'artifacts/gateway.cjs',
  'artifacts/collaboration-runtime-worker.mjs',
  'artifacts/unit-content-worker.mjs',
  'artifacts/viewer/index.html',
  'artifacts/render-machine/index.html',
  'scripts/telemetry-entry.mjs',
  'cordis.patch.yml',
]

function patchWorkerOpenRetry(hostPath) {
  const host = readFileSync(hostPath, 'utf8')
  const original = `  async acquire(key, init, signal) {
    const acquiring = this.pool.acquire({ key, init });
    if (signal === void 0) return acquiring;
    signal.throwIfAborted();`
  const patched = `  async acquire(key, init, signal) {
    signal?.throwIfAborted();
    const acquiring = this.pool.acquire({ key, init }).catch((error) => {
      if (!(error instanceof Error) || error.code !== "COLLABORATION_WORKER_CRASHED"
        || error.invalidatesInstance !== true || error.message !== "Worker IPC disconnected") {
        throw error;
      }
      signal?.throwIfAborted();
      return this.pool.acquire({ key, init });
    });
    if (signal === void 0) return acquiring;`
  const anchor = host.indexOf(original)
  if (anchor === -1 || anchor !== host.lastIndexOf(original)) {
    throw new Error('Office host worker open retry patch requires exactly one matching acquire method')
  }
  writeFileSync(hostPath, host.replace(original, patched))
}

if (existsSync(join(output, stampFile))
  && readFileSync(join(output, stampFile), 'utf8') === packageBuild
  && requiredFiles.every(file => existsSync(join(output, file)))) {
  console.log('Univer Office build is up to date')
  process.exit(0)
}

const stagingRoot = fileURLToPath(new URL('../.temp/', import.meta.url))
mkdirSync(stagingRoot, { recursive: true })
const stagedOutput = mkdtempSync(join(stagingRoot, 'univer-office-output-'))
try {
  const response = await fetch(packageUrl, { signal: AbortSignal.timeout(90000) })
  if (!response.ok) {
    throw new Error(`Office package download failed with HTTP ${response.status}`)
  }
  const archive = Buffer.from(await response.arrayBuffer())
  if (createHash('sha256').update(archive).digest('hex') !== packageSha256) {
    throw new Error('Office package SHA-256 mismatch')
  }
  execFileSync('tar', [
    '-xzf',
    '-',
    '--strip-components=1',
    '-C',
    stagedOutput,
    'package/lib',
    'package/artifacts',
    'package/docs',
    'package/skills',
    'package/cordis.patch.yml',
    'package/LICENSE',
    'package/scripts/telemetry-entry.mjs',
  ], { input: archive })
  for (const file of requiredFiles) {
    if (!existsSync(join(stagedOutput, file))) {
      throw new Error(`Office build is missing ${file}`)
    }
  }
  patchWorkerOpenRetry(join(stagedOutput, 'lib/index.js'))
  writeFileSync(join(stagedOutput, stampFile), packageBuild)
  rmSync(output, { recursive: true, force: true })
  renameSync(stagedOutput, output)
}
finally {
  rmSync(stagedOutput, { recursive: true, force: true })
}
