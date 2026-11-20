/** Identifies this app in GET /api/health, so a second launch can tell its own server from another program. */
export const APP_ID = 'financial-terminal';

export interface LaunchOptions {
  /** Open the browser once the server listens (or when it was already running). */
  readonly openBrowser: boolean;
  /** Wait for Enter before exiting on an error, so a double-clicked window does not vanish unread. */
  readonly pauseOnError: boolean;
}

/** Only the double-clicked single executable behaves like an app; `node src/server/main.ts` stays a plain server. */
export function launchOptions(argv: readonly string[], isExecutable: boolean): LaunchOptions {
  return { openBrowser: isExecutable && !argv.includes('--no-browser'), pauseOnError: isExecutable };
}

/** The command that opens `url` in the default browser. No shell is involved, so the URL is never reinterpreted. */
export function browserCommand(platform: NodeJS.Platform, url: string): [string, string[]] {
  if (platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', url]];
  if (platform === 'darwin') return ['open', [url]];
  return ['xdg-open', [url]];
}

/** True when the server already listening on `port` is Financial Terminal (never two instances on one database). */
export async function isAppRunning(port: number, fetcher: (url: string) => Promise<Response> = fetch): Promise<boolean> {
  try {
    const res = await fetcher(`http://127.0.0.1:${port}/api/health`);
    if (!res.ok) return false;
    const body = (await res.json()) as { app?: unknown };
    return body.app === APP_ID;
  } catch {
    return false;
  }
}
