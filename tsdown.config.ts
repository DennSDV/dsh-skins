import { clientBundle } from './shared/tsdown.client.ts'

export default clientBundle(
  '@linxin666/dsh-client-ui-skin-center',
  ['src/index.ts'],
  {
    lib: {
      external: ['@deepseek-ai/cordis', '@deepseek-ai/dsh-settings', '@deepseek-ai/schemastery'],
    },
    companions: [
      {
        name: '@linxin666/dsh-client-ui-skin-center/css-safety',
        entry: { 'css-safety': 'src/core/css-safety/transform.ts' },
        outDir: 'lib',
        format: ['esm'],
        platform: 'node',
        target: 'es2024',
        fixedExtension: false,
        dts: false,
        clean: false,
        external: ['lightningcss'],
      },
      {
        name: '@linxin666/dsh-client-ui-skin-center/css-safety-worker',
        entry: { 'css-safety-worker': 'src/core/css-safety/worker-entry.ts' },
        outDir: 'lib',
        format: ['esm'],
        platform: 'node',
        target: 'es2024',
        fixedExtension: false,
        dts: false,
        clean: false,
        external: ['lightningcss'],
      },
    ],
  },
)
