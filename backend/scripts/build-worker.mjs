import { build } from 'esbuild';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, '..');

const bareBuiltins = new Set(builtinModules.filter((m) => !m.startsWith('node:')));

const nodeBuiltinNamespacePlugin = {
  name: 'node-builtin-namespace',
  setup(buildApi) {
    buildApi.onResolve({ filter: /.*/ }, (args) => {
      if (args.path.startsWith('cloudflare:') || args.path.startsWith('node:')) {
        return { path: args.path, external: true };
      }
      const rootMod = args.path.split('/')[0];
      if (bareBuiltins.has(args.path) || bareBuiltins.has(rootMod)) {
        return { path: `node:${args.path}`, external: true };
      }
      if (args.path === 'pg-native') {
        return { path: args.path, external: true };
      }
      return undefined;
    });
  },
};

await build({
  entryPoints: [path.join(backendDir, 'src/worker.ts')],
  outfile: path.join(backendDir, 'dist/worker.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'es2022',
  conditions: ['workerd', 'worker'],
  mainFields: ['module', 'main'],
  sourcemap: true,
  banner: {
    js: "import { createRequire as __cfCreateRequire } from 'node:module'; const require = __cfCreateRequire(import.meta.url);",
  },
  plugins: [nodeBuiltinNamespacePlugin],
  logLevel: 'info',
});
