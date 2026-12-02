import { defineConfig, type Plugin } from 'vite';

/**
 * The production page may only load its own files. This is written into the
 * built index.html as a Content-Security-Policy, so "no third-party requests"
 * is enforced by the browser, not just promised. (Left out in `vite dev`,
 * which needs inline scripts and a websocket for hot reload.)
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const CSP_MARKER = '<!-- content-security-policy -->';

function contentSecurityPolicy(): Plugin {
  let building = false;
  return {
    name: 'daily-sports-picks:csp',
    configResolved(config) {
      building = config.command === 'build';
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (!html.includes(CSP_MARKER)) throw new Error(`index.html is missing the ${CSP_MARKER} marker`);
        const tag = `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`;
        return html.replace(CSP_MARKER, building ? tag : '');
      },
    },
  };
}

export default defineConfig({
  // Relative paths: the output works at a domain root or in any sub-folder.
  base: './',
  plugins: [contentSecurityPolicy()],
  build: {
    outDir: 'dist',
    target: 'es2020',
    // Fonts stay separate files so the policy above never needs data: fonts.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
});
