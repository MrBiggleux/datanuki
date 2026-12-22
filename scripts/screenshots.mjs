// Captures de l'interface en mode démonstration (bases sql.js), pour le README et les PR.
// Usage : `npm run dev` dans un autre terminal, puis `npm run screenshots [-- dossier]`.
// Les étapes sont rejouées dans un navigateur Chromium (Playwright).

import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const url = process.env.DATANUKI_URL ?? 'http://localhost:1420';
const out = process.argv[2] ?? 'screenshots';
const theme = process.env.DATANUKI_THEME ?? 'dark';
const language = process.env.DATANUKI_LANG ?? 'fr';
// `DATANUKI_SHOTS=saisons`, `mysql,duckdb`… : seulement ces scènes.
const only = process.env.DATANUKI_SHOTS?.split(',');
// Scènes indépendantes : chacune a sa page (réglages et connexions à elle), l'échec de l'une
// n'empêche pas les autres.
const SCENES = {
  accueil,
  oracle,
  sqlserver,
  postgres,
  fichier,
  mysql,
  duckdb,
  conception,
  diagramme,
  comparaison,
};
mkdirSync(out, { recursive: true });

// CHROMIUM_PATH : navigateur déjà installé (sinon celui de Playwright, `npx playwright install`).
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const failed = [];
const run = async (name, scene) => {
  const started = Date.now();
  try {
    await scene();
    console.log(`${name} : ${((Date.now() - started) / 1000).toFixed(1)} s`);
  } catch (error) {
    failed.push(name);
    console.error(`${name} : ${error.message}`);
  }
};

const scenes = [
  ...Object.entries(SCENES).map(([name, scene]) => [name, () => withPage(name, scene)]),
  ['saisons', seasonShots],
];
const queue = scenes.filter(([name]) => !only || only.includes(name));
// Quatre scènes à la fois au plus : au-delà, les délais d'un petit poste seraient dépassés.
const worker = async () => {
  for (let next = queue.shift(); next; next = queue.shift()) await run(...next);
};
await Promise.all(Array.from({ length: 4 }, worker));
await browser.close();
if (failed.length) {
  console.error(`Scènes en échec : ${failed.join(', ')}`);
  process.exitCode = 1;
}

/** Page neuve pour une scène, avec ses outils ; en cas d'échec, l'état de la page est gardé. */
async function withPage(name, scene) {
  // Un contexte par page : stockage local à part.
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`Erreur de la page (${name}) :`, e.message));
  await page.addInitScript(
    ([theme, language]) => {
      if (localStorage.getItem('datanuki.screens')) return;
      localStorage.clear();
      localStorage.setItem('datanuki.screens', '1');
      localStorage.setItem(
        'datanuki.settings',
        JSON.stringify({ state: { language, theme }, version: 1 }),
      );
      localStorage.setItem(
        'datanuki.connections',
        JSON.stringify({
          state: {
            lastUsed: {
              'demo-sqlserver': Date.now() - 3 * 3600_000,
              'demo-postgres': Date.now() - 26 * 3600_000,
              'demo-oracle': Date.now() - 12 * 60_000,
            },
            opens: { 'demo-sqlserver': 42, 'demo-postgres': 5, 'demo-oracle': 17 },
          },
          version: 1,
        }),
      );
      // Compteurs d'exécution (statistiques de la vue liste de l'accueil).
      localStorage.setItem(
        'datanuki.history',
        JSON.stringify({
          state: {
            byConnection: {},
            stats: {
              'demo-sqlserver': { queries: 1284, errors: 37, totalMs: 1284 * 182 },
              'demo-oracle': { queries: 412, errors: 3, totalMs: 412 * 640 },
              'demo-postgres': { queries: 88, errors: 0, totalMs: 88 * 35 },
            },
          },
          version: 1,
        }),
      );
    },
    [theme, language],
  );

  const shot = async (file) => {
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${out}/${file}.png` });
    console.log(`${out}/${file}.png`);
  };

  /** Ouvre une connexion de l'accueil (mot de passe demandé : n'importe lequel en démo). */
  const open = async (connection) => {
    await page.locator('.connection-card', { hasText: connection }).click();
    const tree = page.locator('.page:not([hidden]) .tree-object').first();
    const password = page.locator('.modal input[type="password"]');
    // Tunnel SSH : empreinte du serveur approuvée à la première connexion.
    const trust = page.locator('.modal').getByRole('button', { name: 'Approuver et se connecter' });
    await tree.or(password).or(trust).first().waitFor();
    if (await trust.count()) await trust.click();
    if (await password.count()) {
      await password.fill('demo');
      await page.keyboard.press('Enter');
    }
    await tree.waitFor();
  };

  /** Choisit une option dans une liste déroulante de l'application (`Select`). */
  const choose = async (list, option) => {
    await list.click();
    await page.getByRole('option', { name: option }).first().click();
  };

  /** Tape une requête dans l'éditeur visible (remplace son contenu). */
  const typeSql = async (sql) => {
    const editor = page.locator('.sheet-editor:not([hidden]) .cm-content');
    await editor.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText(sql);
  };

  try {
    await page.goto(url);
    await page.waitForSelector('.connection-card');
    await scene({ page, shot, typeSql, open, choose });
  } catch (error) {
    await page.screenshot({ path: `${out}/erreur-${name}.png` }).catch(() => undefined);
    throw error;
  } finally {
    await context.close();
  }
}

async function accueil({ page, shot }) {
  await shot('01-accueil');

  // Accueil en liste : statistiques, dossiers, étiquettes, tri.
  await page.locator('.home-toolbar .segmented button').nth(1).click();
  await shot('31-accueil-liste');
  await page.locator('.home-toolbar .segmented button').nth(0).click();
}

async function oracle({ page, shot, typeSql, open }) {
  // Oracle RH : arborescence colorée (packages, procédures, déclencheurs…).
  await open('RH');
  for (const folder of ['Packages', 'Procédures', 'Déclencheurs', 'Séquences']) {
    const row = page.locator('.tree-category', { hasText: folder }).first();
    if (await row.count()) await row.click();
  }
  await page.locator('.tree-object', { hasText: 'EMPLOYEES' }).first().click();
  await page.waitForTimeout(300);
  await page.locator('.tree-subfolder', { hasText: 'Colonnes' }).first().click();
  await typeSql(`-- Masse salariale par service
SELECT d.department_name AS service,
       COUNT(*) AS employes,
       ROUND(AVG(e.salary), 2) AS salaire_moyen,
       MAX(e.hire_date) AS derniere_embauche
FROM employees e
JOIN departments d ON d.department_id = e.department_id
WHERE e.salary > 3000
GROUP BY d.department_name
ORDER BY employes DESC;

SELECT * FROM employees WHERE last_name LIKE 'M%';`);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+Enter');
  await page.locator('.page:not([hidden]) .grid-row').first().waitFor();
  await shot('02-oracle-resultats');
}

async function sqlserver({ page, shot, typeSql, open }) {
  // SQL Server : plan réel avec analyse.
  await open('Ventes — production');
  await typeSql(`SELECT c.city, COUNT(*) AS commandes, SUM(o.total) AS chiffre
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.status <> 'annulée'
GROUP BY c.city
ORDER BY chiffre DESC;`);
  await page.keyboard.press('F6');
  await page.locator('.page:not([hidden]) .plan-row:not(.plan-head)').first().waitFor();
  await shot('03-sqlserver-plan');
  // Même plan en graphe, panneau agrandi, l'opération la plus coûteuse détaillée.
  const panel = await page.locator('.page:not([hidden]) .plan-view').boundingBox();
  await page.mouse.move(700, panel.y - 37);
  await page.mouse.down();
  await page.mouse.move(700, 330, { steps: 6 });
  await page.mouse.up();
  await page.getByRole('tab', { name: 'Graphe' }).click();
  await page.locator('.page:not([hidden]) .plan-node.hot').first().click();
  await shot('35-plan-graphe');
}

async function postgres({ page, shot, typeSql, open }) {
  // PostgreSQL : script, console et auto-complétion.
  await open('Boutique — recette');
  await typeSql(`UPDATE products SET stock = stock + 10 WHERE stock < 20;
SELECT name, price, stock FROM products ORDER BY price DESC;
SELECT * FROM monthly_sales;
SELECT * FROM missing_table;
`);
  await page.keyboard.press('F5');
  await page.waitForTimeout(900);
  await page.locator('.page:not([hidden]) .results-tab', { hasText: 'Console' }).click();
  await shot('04-postgres-console');
  await page.locator('.page:not([hidden]) .results-tab', { hasText: 'Résultats' }).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('SELECT customers.');
  await page.keyboard.press('Control+Space');
  await page.waitForSelector('.cm-tooltip-autocomplete').catch(() => undefined);
  await shot('05-postgres-completion');

  // Réglages : thèmes.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+,');
  await page.waitForSelector('.theme-card');
  await shot('06-reglages-themes');
}

async function fichier({ page, shot }) {
  // Package PL/SQL déposé sur la fenêtre : survol, puis onglet « Fichiers » (sans connexion),
  // coloration PL/SQL devinée par l'extension.
  const dropFile = (type) =>
    page.evaluate((type) => {
      const data = new DataTransfer();
      const text = `CREATE OR REPLACE PACKAGE BODY paie AS
  -- Masse salariale d'un service
  FUNCTION masse(p_service IN NUMBER) RETURN NUMBER IS
    v_total employees.salary%TYPE := 0;
  BEGIN
    SELECT NVL(SUM(salary), 0) INTO v_total
    FROM employees WHERE department_id = p_service;
    RETURN v_total;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN RETURN 0;
  END masse;

  PROCEDURE augmenter(p_pct IN NUMBER) IS
  BEGIN
    UPDATE employees SET salary = salary * (1 + p_pct / 100);
    DBMS_OUTPUT.PUT_LINE(SQL%ROWCOUNT || ' salaires revus');
  END augmenter;
END paie;
/
`;
      data.items.add(new File([text], 'paie.pkb', { type: 'text/plain' }));
      window.dispatchEvent(new DragEvent(type, { dataTransfer: data, cancelable: true }));
    }, type);
  await dropFile('dragover');
  await shot('11-fichier-sql-depot');
  await dropFile('drop');
  await page.locator('.page:not([hidden]) .sheet-tab.active', { hasText: 'paie.pkb' }).waitFor();
  await shot('12-fichier-sql');
}

async function mysql({ page, shot, typeSql, open }) {
  // MySQL : plan réel dans le vocabulaire de MySQL.
  await open('Boutique en ligne');
  await typeSql(`SELECT c.city, COUNT(*) AS commandes, SUM(o.total) AS chiffre
FROM orders o
JOIN customers c ON c.id = o.customer_id
GROUP BY c.city
ORDER BY chiffre DESC;`);
  await page.keyboard.press('Control+Enter');
  await page.locator('.page:not([hidden]) .grid-row').first().waitFor();
  await shot('13-mysql-resultats');
}

async function duckdb({ page, shot, typeSql, open }) {
  // DuckDB : base analytique locale.
  await open('Analyses des ventes');
  await page
    .locator('.page:not([hidden]) .tree-category', { hasText: 'Fonctions' })
    .first()
    .click();
  await page.locator('.page:not([hidden]) .tree-category', { hasText: 'Types' }).first().click();
  await typeSql(`SELECT category_id, COUNT(*) AS produits, ROUND(AVG(price), 2) AS prix_moyen
FROM products
GROUP BY category_id
ORDER BY prix_moyen DESC;`);
  await page.keyboard.press('F6');
  await page.locator('.page:not([hidden]) .plan-row:not(.plan-head)').first().waitFor();
  await shot('14-duckdb-plan');
}

async function conception({ page, shot, open, choose }) {
  // Fenêtres de conception (PostgreSQL) : modification d'une table, exécution d'une fonction.
  await open('Boutique — recette');
  await page
    .locator('.page:not([hidden]) .tree-object', { hasText: /^orders/ })
    .first()
    .click({ button: 'right' });
  await page.getByText('Modifier la table…').click();
  const rows = page.locator('.designer-row:not(.designer-row-head)');
  await rows.nth(2).waitFor();
  await page.getByRole('button', { name: /Ajouter une colonne/ }).click();
  await rows.last().locator('input').nth(0).fill('livree_le');
  await rows.last().locator('input').nth(1).fill('date');
  await shot('15-conception-table');
  await page.locator('.designer .segmented button', { hasText: 'Clés étrangères' }).click();
  await choose(page.locator('.designer .fk-card .select-trigger').first(), 'En cascade');
  await shot('19-conception-cles-etrangeres');
  await page.keyboard.press('Escape');
  await page
    .locator('.page:not([hidden]) .tree-category', { hasText: 'Fonctions' })
    .first()
    .click();
  await page
    .locator('.page:not([hidden]) .tree-object', { hasText: 'order_total' })
    .first()
    .click({ button: 'right' });
  await page.getByText('Exécuter…').click();
  await page.locator('.routine-param input.input').first().fill('12');
  await shot('16-execution-fonction');
  await page.keyboard.press('Escape');
}

async function diagramme({ page, shot, open }) {
  await open('Boutique — recette');
  // Diagramme du schéma, puis modèle Entity Framework.
  await page
    .locator('.page:not([hidden]) .tree-schema', { hasText: 'public' })
    .first()
    .click({ button: 'right' });
  await page.getByText('Nouveau diagramme du schéma').click();
  await page.getByRole('button', { name: 'Créer' }).click();
  await page.locator('.page:not([hidden]) .diagram-node').first().waitFor();
  await page.waitForTimeout(800);
  await shot('17-diagramme');
  await page.getByRole('button', { name: 'Entity Framework' }).click();
  await page.locator('.edmx-dialog .add-tables-item').first().waitFor();
  // Onglet des fonctions et procédures : importées dans le modèle (méthodes du contexte).
  await page
    .locator('.edmx-sections .segmented button', { hasText: 'Fonctions et procédures' })
    .click();
  for (const name of ['customer_orders', 'archive_orders', 'order_total'])
    await page.locator('.edmx-dialog .add-tables-item', { hasText: name }).locator('input').check();
  await shot('18-entity-framework');
  // Même fenêtre, code EF Core (classes, contexte, méthodes des fonctions).
  await page.locator('.edmx-head .segmented button', { hasText: 'EF Core' }).click();
  await shot('21-ef-core');
  await page.keyboard.press('Escape');

  // Table glissée depuis l'arborescence sur le diagramme (relâchée hors de la capture).
  await page.locator('.page:not([hidden]) .dock-tab[data-panel-tab="objects"]').click();
  const row = await page
    .locator('.page:not([hidden]) .tree-object', { hasText: /^audit_log/ })
    .first()
    .boundingBox();
  const canvas = await page
    .locator('.page:not([hidden]) .diagram-canvas >> visible=true')
    .boundingBox();
  await page.mouse.move(row.x + 30, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(row.x + 70, row.y + 20, { steps: 4 });
  await page.mouse.move(canvas.x + canvas.width - 260, canvas.y + 140, { steps: 10 });
  await shot('22-glisser-deposer');
  await page.mouse.up();

  // Nouvelle relation : rond d'une colonne tiré jusqu'à l'en-tête d'une autre table.
  const source = page.locator(
    '.page:not([hidden]) .diagram-node-row[data-link-node="public.audit_log"][data-link-column="id"] >> visible=true',
  );
  await source.hover();
  const handle = await source.locator('.diagram-link-handle').boundingBox();
  const header = await page
    .locator(
      '.page:not([hidden]) .diagram-node-header[data-link-node="public.customers"] >> visible=true',
    )
    .boundingBox();
  await page.mouse.move(handle.x + 4, handle.y + 4);
  await page.mouse.down();
  await page.mouse.move(handle.x + 60, handle.y + 40, { steps: 5 });
  await page.mouse.move(header.x + 80, header.y + 15, { steps: 12 });
  await shot('23-nouvelle-relation');
  await page.mouse.up();
  await page.locator('.designer .fk-card').first().waitFor();
  await shot('24-relation-cle-etrangere');
  // Le concepteur s'ouvre dans une feuille : refermé, le diagramme revient.
  await page.locator('.designer').getByRole('button', { name: 'Fermer' }).click();

  // Relation sélectionnée d'un clic (milieu de sa liaison), puis son menu.
  const middle = await page.evaluate(() => {
    const hit = [...document.querySelectorAll('.page:not([hidden]) .diagram-edge-hit')].find((p) =>
      p.textContent.startsWith('fk_orders_customers'),
    );
    const point = hit.getPointAtLength(hit.getTotalLength() / 2);
    const m = hit.getScreenCTM();
    return { x: point.x * m.a + m.e, y: point.y * m.d + m.f };
  });
  await page.mouse.click(middle.x, middle.y);
  await page.mouse.click(middle.x, middle.y, { button: 'right' });
  await shot('25-relation-menu');
  await page.keyboard.press('Escape');

  // Table supprimée de la base (Maj+Suppr) : confirmation avec le script.
  await page
    .locator(
      '.page:not([hidden]) .diagram-node-header[data-link-node="public.customers"] >> visible=true',
    )
    .click();
  await page.keyboard.press('Shift+Delete');
  await page.locator('.modal .cm-content').waitFor();
  await shot('26-supprimer-table');
  await page.keyboard.press('Escape');
  await page.locator('.modal').waitFor({ state: 'detached' });

  // Sélection multiple : cadre tracé avec Maj sur le fond du diagramme.
  const box = async (name) =>
    page
      .locator(
        `.page:not([hidden]) .diagram-node-header[data-link-node="public.${name}"] >> visible=true`,
      )
      .boundingBox();
  const first = await box('audit_log');
  const last = await box('customers');
  await page.keyboard.down('Shift');
  await page.mouse.move(first.x - 24, first.y - 24);
  await page.mouse.down();
  await page.mouse.move(last.x + 70, last.y + 40, { steps: 10 });
  await shot('27-selection-multiple');
  await page.mouse.up();
  await page.keyboard.up('Shift');
}

async function comparaison({ page, shot, open, choose }) {
  // Comparaison de schémas : recette et production (structure, définitions, données).
  await open('Boutique — production');
  await page.locator('.tab-new').click();
  await page.getByRole('menuitem', { name: 'Comparer des schémas…' }).click();
  const compare = page.locator('.page:not([hidden]) .compare');
  await compare.waitFor();
  const sides = compare.locator('.compare-select.connection');
  await choose(sides.nth(0), 'Boutique — recette');
  await choose(sides.nth(1), 'Boutique — production');
  await compare.locator('.compare-select.schema:not([disabled])').nth(1).waitFor();
  await compare.locator('.compare-head .btn.primary').click();
  await compare.locator('.compare-summary').waitFor({ timeout: 20000 });
  await compare.locator('.compare-row', { hasText: 'order_total' }).click();
  await compare.locator('.cm-mergeView').waitFor();
  await shot('28-comparaison-definitions');
  await compare.locator('.compare-summary button', { hasText: 'Comparer les données' }).click();
  await compare.locator('.compare-data-total').waitFor({ timeout: 20000 });
  await compare.locator('.compare-row', { hasText: 'orders' }).first().click();
  await compare.locator('.compare-object-head .segmented button', { hasText: 'Données' }).click();
  await compare.locator('.compare-rows-item').first().waitFor();
  await shot('29-comparaison-donnees');
  await compare
    .locator('.compare-summary button', { hasText: 'Script de synchronisation' })
    .click();
  await page.locator('.compare-script-editor .cm-content').waitFor();
  await shot('30-script-synchronisation');
  await page.keyboard.press('Escape');
}

/**
 * Thèmes « Saisons » (kit `@bestiaire/seasons`) : une page neuve par occasion, choisie dans les
 * réglages pour que les captures ne dépendent pas de la date ; affichage allégé coupé (Chromium
 * sans carte graphique l'active, et le ciel ne s'anime jamais en affichage allégé).
 */
async function seasonShots() {
  const seasonPage = async (kind, occasion) => {
    const p = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    p.on('pageerror', (e) => console.error('Erreur de la page :', e.message));
    await p.addInitScript(
      ([language, kind, occasion]) => {
        localStorage.clear();
        localStorage.setItem(
          'datanuki.settings',
          JSON.stringify({
            state: {
              language,
              theme: kind,
              darkTheme: 'seasonal-dark',
              lightTheme: 'seasonal-light',
              seasonShown: occasion,
              liteMode: 'off',
            },
            version: 3,
          }),
        );
      },
      [language, kind, occasion],
    );
    await p.goto(url);
    await p.waitForSelector('.connection-card');
    // Le temps que la neige se tasse un peu en bas de la fenêtre.
    await p.waitForTimeout(6000);
    return p;
  };
  const capture = async (p, name) => {
    await p.screenshot({ path: `${out}/${name}.png` });
    console.log(`${out}/${name}.png`);
  };

  const christmas = await seasonPage('dark', 'christmas');
  await capture(christmas, '32-saisons-noel-sombre');
  // Réglages › Apparence : section « Saisons et fêtes ».
  await christmas.keyboard.press('Control+,');
  await christmas.waitForSelector('.theme-card');
  // Toute la section visible, jusqu'au « Logo de saison », sous les cartes des thèmes.
  await christmas
    .locator('.setting', { hasText: 'Logo de saison' })
    .evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await christmas.waitForTimeout(450);
  await capture(christmas, '34-saisons-reglages');
  await christmas.close();

  const spring = await seasonPage('light', 'spring');
  await capture(spring, '33-saisons-printemps-clair');
  await spring.close();
}
