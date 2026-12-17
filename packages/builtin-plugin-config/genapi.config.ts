import { fileURLToPath } from 'node:url'
import { defineConfig } from '@genapi/core'
import pipeline from '@genapi/pipeline'
import { ofetch } from '@genapi/presets'
import { original } from 'dsh-h3/genapi'
import { ESLint } from 'eslint'

const root = fileURLToPath(new URL('../../', import.meta.url))
const eslint = new ESLint({ cwd: root, fix: true })
const bundledPlugins = ['extension', 'archive', 'model', 'ui', 'notification']
const retainedPlugins = ['skill-hub', 'scheduler', 'rightclick', 'experimental', 'worktree']

function pluginApis(dir: string) {
  return {
    input: `${root}packages/${dir}/src/host/server/index.ts`,
    output: {
      main: `${root}packages/${dir}/src/client/apis/index.ts`,
      type: `${root}packages/${dir}/src/client/apis/index.type.ts`,
    },
  }
}

export default defineConfig({
  preset: pipeline((options) => {
    const config = ofetch.ts.config(options)
    const fetchOptions = config.graphs.scopes.main.imports.find(item => item.names?.includes('FetchOptions'))!
    fetchOptions.value = options.meta!.import!.http!
    fetchOptions.type = true
    return config
  }, original, ofetch.ts.parser, ofetch.ts.compiler, ofetch.ts.generate, async (config) => {
    for (const output of config.outputs) {
      const [result] = await eslint.lintText(output.code ?? '', { filePath: output.path })
      if (result.errorCount)
        throw new Error(JSON.stringify(result.messages))
      output.code = result.output ?? output.code
    }
    await ofetch.ts.dest(config)
  }),
  meta: { import: { http: 'dsh-tauri/client' } },
  transform: { operation: name => name.replace(/ApiTauri(?:Extension|Archive|Model|Ui|Notification|SkillHub|Scheduler|Rightclick|Experimental|Worktree|Bridge)/, '') },
  patch: { operations: { post: 'postWorktree', delete: 'deleteWorktree' } },
  servers: [
    ...bundledPlugins.map(plugin => pluginApis(`builtin-plugin-${plugin}`)),
    ...retainedPlugins.map(plugin => pluginApis(`dsh-tauri-${plugin}`)),
  ],
})
