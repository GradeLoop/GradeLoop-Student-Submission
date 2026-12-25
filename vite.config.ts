import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'child_process';

/**
 * The commit this build is made from, for `services/appVersion.ts` (Phase 1.7).
 * `-dirty` when the working tree has changes, so a build that is not exactly
 * a commit never claims to be one; `unknown` where git cannot be asked.
 */
const appVersion = (): string => {
  try {
    const sha = execSync('git rev-parse --short=7 HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain --untracked-files=no', { encoding: 'utf8' }).trim();
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return 'unknown';
  }
};

/**
 * Writes `version.json` beside `index.html`, holding the same stamp the bundle
 * carries, so an open tab can ask whether it is still the live build
 * (`services/freshness.ts`, Phase 1.10). One stamp, computed once, for both.
 */
const versionFile = (version: string) => ({
  name: 'gradebridge-version-file',
  generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => void }) {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ app_version: version })}\n` });
  },
});

/** Third-party code the main page needs, built into one file of its own. */
const LIBRARY_FILE = 'submission-app-libraries';
const LIBRARIES = /\/node_modules\/(react|react-dom|scheduler|html2canvas|jspdf|fflate|jszip|katex|lucide-react|zxing-wasm)\//;

/** Stops the build if anything but installed packages, and the build tool's own helpers (named with a leading NUL), is in that file. */
const librariesOnly = () => ({
  name: 'gradebridge-libraries-only',
  generateBundle(this: { error: (m: string) => never }, _: unknown, bundle: Record<string, { type: string; name?: string; moduleIds?: string[] }>) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk' || chunk.name !== LIBRARY_FILE) continue;
      const own = (chunk.moduleIds ?? []).filter(id => !id.startsWith('\0') && !id.replace(/\\/g, '/').includes('/node_modules/'));
      if (own.length > 0) this.error(`${LIBRARY_FILE} holds code that is not an installed package: ${own.join(', ')}`);
    }
  },
});

export default defineConfig(({ mode }) => {
    const version = appVersion();
    const env = loadEnv(mode, '.', '');
    return {
      base: '/GradeBridge-Student-Submission/',
      server: {
        port: 3001,
        host: '0.0.0.0',
      },
      plugins: [react(), versionFile(version), librariesOnly()],
      build: {
        rollupOptions: {
          output: {
            manualChunks: (id: string) => (LIBRARIES.test(id.replace(/\\/g, '/')) ? LIBRARY_FILE : undefined),
          },
        },
      },
      define: {
        __APP_VERSION__: JSON.stringify(version),
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
