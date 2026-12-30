import path from 'path';
import { defineConfig } from 'vite';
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

/** KaTeX's letterforms, in the one format every browser of today reads. */
const LETTERFORMS = /\/katex\/dist\/fonts\/[^/]+\.woff2$/;

/**
 * Everything a GradeLoop assignment needs comes with the page, so nothing is
 * asked for afterwards: the styles, with the letterforms in them, are written
 * into `index.html`, and the HEIC reader is fetched while the page loads. The
 * PDF reader is not: it is fetched when a PDF is picked, which a GradeLoop
 * assignment never asks for.
 */
const withThePage = () => ({
  name: 'gradebridge-with-the-page',
  apply: 'build' as const,
  transformIndexHtml: {
    order: 'post' as const,
    handler(html: string, { bundle = {} }: { bundle?: Record<string, { type: string; fileName: string; source?: string | Uint8Array; moduleIds?: string[] }> }) {
      let page = html;
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.css')) continue;
        const link = new RegExp(`<link rel="stylesheet"[^>]*${file.fileName.replace(/[.]/g, '\\.')}"[^>]*>`);
        if (!link.test(page)) throw new Error(`no link to ${file.fileName} in index.html`);
        page = page.replace(link, () => `<style>${String(file.source).replace(/<\/style/gi, '<\\/style')}</style>`);
        delete bundle[file.fileName];
      }
      const heic = Object.values(bundle).find(f => f.type === 'chunk' && f.moduleIds?.some(id => id.replace(/\\/g, '/').includes('/node_modules/heic-to/')));
      if (!heic) throw new Error('the HEIC reader is not a file of its own');
      // Asked for by a script that runs once the app has started, so that the
      // reader does not slow the app down, and before the page's load event.
      // Making the PDF copies the page, and a copied link would fetch its file
      // again: hence `data-html2canvas-ignore`.
      const ask = `<script type="module">const l = document.createElement('link'); l.rel = 'modulepreload'; l.crossOrigin = ''; `
        + `l.setAttribute('data-html2canvas-ignore', ''); l.href = '${BASE}${heic.fileName}'; document.head.append(l);</script>`;
      return page
        .replace(/<link rel="modulepreload"/g, '<link data-html2canvas-ignore rel="modulepreload"')
        .replace('</body>', () => `  ${ask}\n  </body>`);
    },
  },
});

// The site's path. The student site is always this one. A test build for a second address (the
// GBGEN2 phone run, 30 Dec 2026) sets APP_BASE, so every asset, the HEIC decoder's included, is
// found there too; nothing else reads it.
const BASE = process.env.APP_BASE ?? '/GradeBridge-Student-Submission/';

export default defineConfig(() => {
    const version = appVersion();
    return {
      base: BASE,
      server: {
        port: 3001,
        host: '0.0.0.0',
      },
      plugins: [react(), versionFile(version), librariesOnly(), withThePage()],
      build: {
        assetsInlineLimit: (file: string) => (LETTERFORMS.test(file.replace(/\\/g, '/')) ? true : undefined),
        // A file fetched later finds the rest already here; it need not name them again.
        modulePreload: { resolveDependencies: (_: string, deps: string[], { hostType }: { hostType: 'html' | 'js' }) => (hostType === 'html' ? deps : []) },
        rollupOptions: {
          output: {
            manualChunks: (id: string) => (LIBRARIES.test(id.replace(/\\/g, '/')) ? LIBRARY_FILE : undefined),
          },
        },
      },
      define: {
        __APP_VERSION__: JSON.stringify(version),
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
