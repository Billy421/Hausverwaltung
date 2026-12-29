import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { isSeaRuntime } from './sea.js';

function isPortAvailable(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => {
      resolve(false);
    });
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen({ port, host, exclusive: true });
  });
}

async function findAvailablePort(startPort: number, host: string, maxAttempts = 21): Promise<number> {
  for (let offset = 0; offset < maxAttempts; offset += 1) {
    const candidate = startPort + offset;
    if (await isPortAvailable(candidate, host)) {
      return candidate;
    }
    if (offset === 0) {
      console.log(`Port ${candidate} ist bereits belegt, suche freien Port...`);
    }
  }
  return startPort;
}

async function waitForKeypress(): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  await new Promise<void>((resolve) => {
    rl.question('Drücken Sie die Eingabetaste zum Beenden...', () => {
      rl.close();
      resolve();
    });
  });
}

async function main(): Promise<void> {
  const seaMode = isSeaRuntime();
  const clientDistDir = seaMode
    ? ''
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  const serveStatic = seaMode || fs.existsSync(path.join(clientDistDir, 'index.html'));

  const hasExplicitPort = Boolean(process.env.PORT && process.env.PORT.trim() !== '');
  const requestedPort = hasExplicitPort ? Number(process.env.PORT) : 3000;
  const host =
    process.env.HOST && process.env.HOST.trim() !== '' ? process.env.HOST.trim() : '127.0.0.1';

  const port = hasExplicitPort
    ? requestedPort
    : await findAvailablePort(requestedPort, host);

  const app = buildApp({
    serveStatic,
    logger: false,
    enableBackgroundTasks: true,
  });

  try {
    await app.listen({ port, host });
    const url = `http://localhost:${port}`;
    console.log(`Hausverwaltung läuft unter ${url}`);
    if (seaMode) {
      console.log('Frontend wird aus eingebetteten Assets ausgeliefert.');
      if (process.platform === 'win32' && process.env.NO_BROWSER !== '1') {
        spawn('cmd.exe', ['/c', 'start', '', url], {
          detached: true,
          stdio: 'ignore',
        }).unref();
      }
    } else if (serveStatic) {
      console.log(`Frontend wird ausgeliefert aus: ${clientDistDir}`);
    } else {
      console.log('Hinweis: client/dist nicht gefunden – nur API aktiv.');
    }

    let shuttingDown = false;
    const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`Beende Hausverwaltung-Server... (${signal})`);
      try {
        await app.close();
        process.exit(0);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Fehler beim Beenden des Servers: ${message}`, err);
        process.exit(1);
      }
    };

    process.once('SIGTERM', () => {
      void shutdown('SIGTERM');
    });
    process.once('SIGINT', () => {
      void shutdown('SIGINT');
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Fehler beim Starten des Servers: ${message}`, err);
    if (seaMode && process.env.NO_PAUSE !== '1') {
      await waitForKeypress();
    }
    process.exit(1);
  }
}

void main();
