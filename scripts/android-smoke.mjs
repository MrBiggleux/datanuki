/**
 * Essai de l'application sur un émulateur ou une tablette Android (`npm run android:essai`, job
 * `android` de la CI) : APK de débogage, page pilotée par le protocole de débogage de la WebView.
 *
 *   node scripts/android-smoke.mjs <apk> [--garder]
 *
 * Désinstalle d'abord l'application : jamais sur une tablette qui sert.
 *
 * Vérifie ce qu'aucun test ne voit sur un ordinateur : l'application démarre, SQLite et DuckDB
 * répondent, un mot de passe du Keystore survit à l'arrêt de l'application (un faux serveur PostgreSQL
 * le reçoit), les marges du système arrivent à la page, le geste retour ferme la fenêtre du dessus
 * puis laisse l'application en vie. Aucune donnée réelle : tout est inventé ici.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const APP = 'io.github.mrbiggleux.datanuki';
const PORT = 9333;
const PASSWORD = `mdp ${randomBytes(6).toString('hex')} éà"'`;

const [apk] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const keep = process.argv.includes('--garder');
if (!apk) throw new Error('usage : node scripts/android-smoke.mjs <apk>');

const adb = (...args) =>
  execFileSync('adb', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quiet = (...args) => {
  try {
    return adb(...args);
  } catch {
    return '';
  }
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Attend une valeur « vraie » ; lent sur un émulateur sans accélération (`ESSAI_LENTEUR`). */
async function until(what, read, seconds = 60) {
  const end = Date.now() + seconds * 1000 * Number(process.env.ESSAI_LENTEUR ?? 1);
  let last;
  while (Date.now() < end) {
    try {
      const value = await read();
      if (value) return value;
    } catch (e) {
      last = e;
    }
    await sleep(500);
  }
  throw new Error(`${what} : rien après l'attente${last ? ` (${last.message})` : ''}`);
}

function check(ok, what) {
  if (!ok) throw new Error(`échec : ${what}`);
  console.log(`✓ ${what}`);
}

/** Page de l'application, par le protocole de débogage de sa WebView. */
async function attach() {
  const pid = await until('processus', () => quiet('shell', 'pidof', APP));
  const page = await until('page', async () => {
    adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
    const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    return pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
  });
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = () => fail(new Error('débogage de la page refusé'));
  });
  let next = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    // Événement sans demande, ou réponse inconnue : ignoré.
    const settle = waiting.get(id);
    if (typeof settle !== 'function') return;
    waiting.delete(id);
    settle(error ? { exceptionDetails: { text: error.message } } : result);
  };
  /** Exécute une fonction dans la page et rend son résultat. */
  const run = async (fn, ...args) => {
    const id = ++next;
    const answer = new Promise((done) => waiting.set(id, done));
    const expression = `(${fn})(...${JSON.stringify(args)})`;
    const params = { expression, awaitPromise: true, returnByValue: true };
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params }));
    const { result, exceptionDetails } = await answer;
    if (exceptionDetails)
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  /** Commande du moteur ; une erreur codée devient `{ code, detail }`. */
  const invoke = (command, args) =>
    run(
      (c, a) => window.__TAURI_INTERNALS__.invoke(c, a).catch((e) => ({ error: e })),
      command,
      args,
    );
  await until('interface', () => run(() => document.querySelector('.home') !== null));
  return { pid, run, invoke, close: () => socket.close() };
}

/** Écran de l'appareil, enregistré si un dossier est demandé (`ESSAI_CAPTURES`) ; jamais bloquant. */
async function capture(name) {
  const folder = process.env.ESSAI_CAPTURES;
  if (!folder) return;
  // Le temps que la fenêtre soit dessinée, animation comprise.
  await sleep(1500);
  try {
    mkdirSync(folder, { recursive: true });
    const png = execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 });
    writeFileSync(join(folder, `${name}.png`), png);
  } catch (e) {
    console.warn(`capture ${name} : ${e.message}`);
  }
}

const start = () => adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`);
const stopApp = () => adb('shell', 'am', 'force-stop', APP);

/** Faux serveur PostgreSQL : demande le mot de passe en clair, le note, refuse la connexion. */
function fakePostgres() {
  const received = [];
  const server = createServer((socket) => {
    let started = false;
    socket.on('error', () => undefined);
    socket.on('data', (data) => {
      if (!started) {
        started = true;
        socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 3])); // AuthenticationCleartextPassword
      } else if (data[0] === 0x70) {
        received.push(data.subarray(5, data.length - 1).toString('utf8'));
        const fields = Buffer.from('SFATAL\0C28P01\0Mrefus attendu\0\0');
        const head = Buffer.alloc(5);
        head[0] = 0x45;
        head.writeInt32BE(fields.length + 4, 1);
        socket.end(Buffer.concat([head, fields]));
      }
    });
  });
  return new Promise((done) =>
    server.listen(0, '127.0.0.1', () => done({ server, received, port: server.address().port })),
  );
}

const postgres = await fakePostgres();
try {
  quiet('uninstall', APP);
  adb('install', '-r', apk);
  // Le port de l'ordinateur, vu de l'appareil (émulateur ou tablette branchée).
  adb('reverse', `tcp:${postgres.port}`, `tcp:${postgres.port}`);
  start();
  let app = await attach();
  check(true, 'application démarrée');
  await capture('demarrage');

  const display = await app.invoke('display_info', {});
  check(display.mobile === true, 'moteur en version tablette');
  // Installée par `adb` : hors du Play Store, l'application annonce les nouvelles versions.
  const updates = await app.invoke('update_status', {});
  check(updates.allowed === true, 'mises à jour annoncées hors du Play Store');
  const top = await until('marges du système', () =>
    app.run(() =>
      parseInt(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')),
    ),
  );
  check(top > 0, `barre d'état évitée (${top} px)`);

  for (const provider of ['sqlite', 'duckdb']) {
    const config = { id: '', name: `essai ${provider}`, provider, file: ':memory:' };
    const saved = await app.invoke('save_connection', { config, password: null, sshSecret: null });
    const session = await app.invoke('open_session', { connectionId: saved.id, password: null });
    const outcome = await app.invoke('execute', {
      sessionId: session.sessionId,
      sql: 'select 40 + 2 as reponse',
      maxRows: 10,
    });
    check(JSON.stringify(outcome).includes('42'), `requête ${provider}`);
  }

  // Mot de passe : écrit, application arrêtée pour de bon, relu dans le Keystore.
  const config = {
    id: '',
    name: 'essai mot de passe',
    provider: 'postgres',
    host: '127.0.0.1',
    port: postgres.port,
    database: 'essai',
    username: 'essai',
    ssl: 'disable',
  };
  const saved = await app.invoke('save_connection', {
    config,
    password: PASSWORD,
    sshSecret: null,
  });
  check(saved.hasPassword === true, 'mot de passe enregistré');
  app.close();
  stopApp();
  const stored = quiet('shell', 'run-as', APP, 'cat', 'shared_prefs/secrets.xml');
  check(
    stored.includes(saved.id) && !stored.includes(PASSWORD.slice(4, 16)),
    'chiffré sur l’appareil',
  );
  start();
  app = await attach();
  await app.invoke('open_session', { connectionId: saved.id, password: null });
  check(postgres.received.at(-1) === PASSWORD, 'mot de passe relu après un redémarrage');
  await app.invoke('delete_connection', { id: saved.id });
  check(
    !quiet('shell', 'run-as', APP, 'cat', 'shared_prefs/secrets.xml').includes(saved.id),
    'mot de passe effacé avec la connexion',
  );

  // Geste retour : d'abord la fenêtre du dessus, puis l'arrière-plan, sans fermer l'application.
  const shown = (selector) => app.run((s) => document.querySelector(s) !== null, selector);
  // Un seul appui, puis on attend : un second, trop tôt, quitterait l'accueil.
  if (await shown('.tour-backdrop')) {
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    await until('visite guidée fermée', async () => !(await shown('.tour-backdrop')));
  }
  await capture('accueil');
  await app.run(() =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true })),
  );
  await until('aide ouverte', () => shown('.help-backdrop'));
  await capture('aide');
  const help = await app.run(() => {
    const box = document.querySelector('.help-dialog').getBoundingClientRect();
    const safe = (side) =>
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--safe-${side}`)) ||
      0;
    return {
      top: box.top - safe('top'),
      bottom: innerHeight - safe('bottom') - box.bottom,
    };
  });
  check(help.top >= 0 && help.bottom >= 0, 'fenêtre entre les barres du système');
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await until('aide fermée', async () => !(await shown('.help-backdrop')));
  check(true, 'le geste retour ferme la fenêtre du dessus');
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await until(
    'arrière-plan',
    () =>
      !adb('shell', 'dumpsys', 'activity', 'activities').match(
        new RegExp(`topResumedActivity=.*${APP}`),
      ),
  );
  check(quiet('shell', 'pidof', APP) === app.pid, 'puis laisse l’application en arrière-plan');
  app.close();
} catch (e) {
  await capture('erreur');
  // Journal de l'application seulement : il n'y a ici que des données inventées.
  console.error(quiet('logcat', '-d', '-t', '400', '*:W', 'RustStdoutStderr:V', 'Tauri:V'));
  throw e;
} finally {
  postgres.server.close();
  quiet('forward', '--remove', `tcp:${PORT}`);
  quiet('reverse', '--remove', `tcp:${postgres.port}`);
  if (!keep) quiet('uninstall', APP);
}
console.log('Essai réussi.');
