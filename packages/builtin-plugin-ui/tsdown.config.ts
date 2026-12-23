import { defineDshConfig } from '../builtin-plugin-config/src/index.ts'

export default defineDshConfig({
  client: {
    dts: true,
    loader: { '.png': 'dataurl', '.svg': 'dataurl' },
  },
})
