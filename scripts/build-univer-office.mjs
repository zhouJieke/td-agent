import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const sourceUrl = 'https://tdcunchu.oss-cn-beijing.aliyuncs.com/agent/dsh-univer-office-0.8.0.tar.gz'
const sourceSha256 = '8e9d983893df00cd1db90e88bd0a6d3659f0c54ba2b8d1f6c9af9e1dace7479c'
const packageRoot = fileURLToPath(new URL('../packages/builtin-plugin-univer-office/', import.meta.url))
const openRetryPatch = fileURLToPath(new URL('../patches/dsh-univer-office@0.8.0-worker-open-retry.patch', import.meta.url))
const output = join(packageRoot, 'dist')
const stampFile = '.source-build'
const sourceBuild = createHash('sha256')
  .update(readFileSync(fileURLToPath(import.meta.url)))
  .update(readFileSync(openRetryPatch))
  .digest('hex')
const requiredFiles = ['lib/index.js', 'lib/client.js', 'artifacts/gateway.cjs', 'artifacts/viewer/index.html', 'cordis.patch.yml']

if (existsSync(join(output, stampFile))
  && readFileSync(join(output, stampFile), 'utf8') === sourceBuild
  && requiredFiles.every(file => existsSync(join(output, file)))) {
  console.log('Univer Office build is up to date')
  process.exit(0)
}

const buildRoot = mkdtempSync(join(tmpdir(), 'dsh-univer-office-'))
const stagingRoot = fileURLToPath(new URL('../.temp/', import.meta.url))
mkdirSync(stagingRoot, { recursive: true })
const stagedOutput = mkdtempSync(join(stagingRoot, 'univer-office-output-'))
try {
  const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(90000) })
  if (!response.ok) {
    throw new Error(`Office source download failed with HTTP ${response.status}`)
  }
  const archive = Buffer.from(await response.arrayBuffer())
  if (createHash('sha256').update(archive).digest('hex') !== sourceSha256) {
    throw new Error('Office source archive SHA-256 mismatch')
  }
  const archivePath = join(buildRoot, 'source.tar.gz')
  writeFileSync(archivePath, archive)
  execFileSync('tar', ['-xzf', archivePath, '--strip-components=1', '-C', buildRoot])
  execFileSync('git', ['apply', '--whitespace=error-all', openRetryPatch], { cwd: buildRoot, stdio: 'inherit' })

  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const toolchain = ['exec', '--yes', '--package=node@24.22.3', '--package=pnpm@11.23.0', '--', 'pnpm']
  for (const command of [['install', '--frozen-lockfile', '--ignore-scripts'], ['run', 'build']]) {
    execFileSync(npm, [...toolchain, ...command], { cwd: buildRoot, shell: process.platform === 'win32', stdio: 'inherit' })
  }

  for (const name of ['lib', 'artifacts', 'docs', 'skills', 'cordis.patch.yml', 'LICENSE']) {
    cpSync(join(buildRoot, name), join(stagedOutput, name), { recursive: true })
  }
  mkdirSync(join(stagedOutput, 'scripts'))
  cpSync(join(buildRoot, 'scripts', 'telemetry-entry.mjs'), join(stagedOutput, 'scripts', 'telemetry-entry.mjs'))
  for (const file of requiredFiles) {
    if (!existsSync(join(stagedOutput, file))) {
      throw new Error(`Office build is missing ${file}`)
    }
  }
  writeFileSync(join(stagedOutput, stampFile), sourceBuild)
  rmSync(output, { recursive: true, force: true })
  renameSync(stagedOutput, output)
}
finally {
  rmSync(buildRoot, { recursive: true, force: true })
  rmSync(stagedOutput, { recursive: true, force: true })
}
