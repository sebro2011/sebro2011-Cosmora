/**
 * Which front end the standalone server serves.
 *
 * The old rule guessed "production" from the port:
 *
 *   NODE_ENV === 'production' || npm_lifecycle_event === 'start' ||
 *   (PORT !== undefined && PORT !== '3000')
 *
 * so `PORT=4000 npm run dev` silently served a stale `dist/` build and ignored
 * every source change, with no warning. `npm_lifecycle_event` was just as bad:
 * `npm start` is *also* how the local server is started.
 *
 * The mode is now explicit:
 *
 *   - `NODE_ENV=production` (the platform's own signal) → static build;
 *   - an explicit `--static` argument → static build, for anyone running the
 *     bundled server without NODE_ENV;
 *   - everything else → Vite middleware mode (live source).
 *
 * The port is not consulted. If a dev-mode server finds no `dist/`, that is not
 * a reason to switch: it means source, which is what dev mode is for.
 */

export type ServeMode = 'dev' | 'static';

export interface ServeModeInput {
  /** `process.env.NODE_ENV` */
  nodeEnv?: string;
  /** `process.argv`, for the explicit `--static` flag. */
  argv?: readonly string[];
}

export const STATIC_FLAG = '--static';

export function resolveServeMode(input: ServeModeInput = {}): ServeMode {
  const argv = input.argv ?? [];
  if (argv.includes(STATIC_FLAG)) return 'static';
  return input.nodeEnv === 'production' ? 'static' : 'dev';
}

/**
 * Explains the two edge cases a person actually hits. Returned as text so it can
 * be logged (and asserted) instead of being an invisible decision.
 */
export function describeServeMode(mode: ServeMode, hasBuild: boolean, port?: string): string {
  const portNote = port ? ` on port ${port}` : '';
  if (mode === 'static') {
    return hasBuild
      ? `[Static] Serving the built app from dist/${portNote}. Source changes are NOT live — use \`npm run dev\` for that.`
      : `[Static] No build found in dist/. Run \`npm run build\` first${portNote}.`;
  }
  return hasBuild
    ? `[Dev] Vite middleware mode${portNote}; dist/ is ignored on purpose. Set NODE_ENV=production or pass ${STATIC_FLAG} to serve the build.`
    : `[Dev] Vite middleware mode${portNote}.`;
}
