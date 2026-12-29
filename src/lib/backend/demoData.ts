// Bases de démonstration (données fictives) : schémas et données générées au chargement,
// dans le dialecte de SQLite (exécutées par sql.js).

import {
  employeeDocuments,
  employeeReviews,
  legacyDocuments,
  officeDocuments,
} from './demoDocuments';
import { TEST_SALARY_SOURCE } from '../utplsqlSamples';
import type {
  ColumnInfo,
  DbObject,
  ParameterMode,
  Provider,
  RoutineParameter,
  SavedConnection,
} from '../types';

/** Générateur pseudo-aléatoire reproductible (mulberry32) : mêmes données à chaque lancement. */
export function random(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = [
  'Camille',
  'Léa',
  'Hugo',
  'Louis',
  'Chloé',
  'Lucas',
  'Emma',
  'Jules',
  'Manon',
  'Nathan',
  'Inès',
  'Arthur',
  'Sarah',
  'Gabriel',
  'Jade',
  'Raphaël',
  'Zoé',
  'Adam',
  'Alice',
  'Tom',
  'Milan',
  'Ana',
  'Luka',
  'Mila',
  'Stefan',
  'Jelena',
  'Nikola',
  'Marija',
];
const LAST = [
  'Martin',
  'Bernard',
  'Dubois',
  'Thomas',
  'Robert',
  'Richard',
  'Petit',
  'Durand',
  'Leroy',
  'Moreau',
  'Simon',
  'Laurent',
  'Lefebvre',
  'Michel',
  'Garcia',
  'David',
  'Bertrand',
  'Roux',
  'Jovanović',
  'Petrović',
  'Nikolić',
  'Marković',
  'Đorđević',
];
const CITIES = [
  ['Paris', 'FR'],
  ['Lyon', 'FR'],
  ['Marseille', 'FR'],
  ['Bordeaux', 'FR'],
  ['Nantes', 'FR'],
  ['Lille', 'FR'],
  ['Rennes', 'FR'],
  ['Beograd', 'RS'],
  ['Novi Sad', 'RS'],
  ['Niš', 'RS'],
  ['London', 'GB'],
  ['Manchester', 'GB'],
  ['Bruxelles', 'BE'],
  ['Genève', 'CH'],
];
const CATEGORIES = ['Thés', 'Cafés', 'Épicerie fine', 'Vaisselle', 'Coffrets', 'Accessoires'];
const PRODUCTS = [
  'Sencha',
  'Matcha',
  'Genmaicha',
  'Hojicha',
  'Earl Grey',
  'Darjeeling',
  'Oolong',
  'Pu-erh',
  'Moka',
  'Arabica',
  'Robusta',
  'Expresso',
  'Miel de lavande',
  'Confiture de figues',
  'Biscuits sablés',
  'Chocolat noir',
  'Théière en fonte',
  'Tasse tanuki',
  'Bol à matcha',
  'Fouet en bambou',
  'Coffret découverte',
  'Coffret prestige',
  'Boule à thé',
  'Filtre inox',
];
const STATUSES = ['livrée', 'livrée', 'livrée', 'expédiée', 'en préparation', 'annulée'];

const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const isoDateTime = (d: Date) =>
  `${isoDate(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;

/** Instructions d'une base « Boutique » : clients, produits, commandes, lignes. */
export function shopScript(): { schema: string; rows: [string, unknown[][]][] } {
  const rand = random(42);
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  const schema = `
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
    CREATE TABLE customers (
      id INTEGER PRIMARY KEY, first_name TEXT NOT NULL, last_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE, city TEXT, country CHAR(2), created_at DATETIME NOT NULL,
      vip BOOLEAN NOT NULL DEFAULT 0);
    CREATE TABLE products (
      id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL REFERENCES categories(id),
      name TEXT NOT NULL, price NUMERIC(10,2) NOT NULL, stock INTEGER NOT NULL DEFAULT 0,
      CONSTRAINT ck_products_price CHECK (price >= 0));
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id),
      ordered_at DATETIME NOT NULL, status TEXT NOT NULL, total NUMERIC(12,2) NOT NULL DEFAULT 0);
    CREATE TABLE order_items (
      order_id INTEGER NOT NULL REFERENCES orders(id), product_id INTEGER NOT NULL REFERENCES products(id),
      quantity INTEGER NOT NULL CONSTRAINT ck_order_items_quantity CHECK (quantity > 0),
      unit_price NUMERIC(10,2) NOT NULL, PRIMARY KEY (order_id, product_id));
    CREATE TABLE audit_log (id INTEGER PRIMARY KEY, at DATETIME NOT NULL, action TEXT, detail JSON);
    CREATE INDEX idx_orders_customer ON orders(customer_id);
    CREATE INDEX idx_orders_date ON orders(ordered_at);
    CREATE INDEX idx_products_category ON products(category_id);
    CREATE VIEW customer_totals AS
      SELECT c.id, c.first_name || ' ' || c.last_name AS customer, c.city, count(o.id) AS orders,
             round(sum(o.total), 2) AS revenue
      FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.status <> 'annulée'
      GROUP BY c.id;
    CREATE VIEW monthly_sales AS
      SELECT strftime('%Y-%m', ordered_at) AS month, count(*) AS orders, round(sum(total), 2) AS revenue
      FROM orders WHERE status <> 'annulée' GROUP BY 1 ORDER BY 1;
    CREATE TRIGGER trg_orders_audit AFTER UPDATE OF status ON orders BEGIN
      INSERT INTO audit_log (at, action, detail)
      VALUES (datetime('now'), 'status', json_object('order', NEW.id, 'from', OLD.status, 'to', NEW.status));
    END;
    CREATE VIEW dual AS SELECT 'X' AS dummy;`;

  const categories = CATEGORIES.map((name, i) => [i + 1, name]);
  const products = PRODUCTS.map((name, i) => [
    i + 1,
    1 + Math.min(CATEGORIES.length - 1, Math.floor(i / 4)),
    name,
    Math.round((4 + rand() * 80) * 100) / 100,
    Math.floor(rand() * 400),
  ]);
  const customers: unknown[][] = [];
  const start = Date.UTC(2023, 0, 1);
  for (let id = 1; id <= 1800; id++) {
    const first = pick(FIRST);
    const last = pick(LAST);
    const [city, country] = pick(CITIES);
    const created = new Date(start + rand() * 3 * 365 * 86400000);
    const email = `${first}.${last}${id}@exemple.fr`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd');
    customers.push([
      id,
      first,
      last,
      email,
      city,
      country,
      isoDateTime(created),
      rand() < 0.08 ? 1 : 0,
    ]);
  }
  const orders: unknown[][] = [];
  const items: unknown[][] = [];
  for (let id = 1; id <= 9000; id++) {
    const customer = 1 + Math.floor(rand() ** 1.6 * customers.length);
    const at = new Date(start + rand() * 1020 * 86400000);
    const lines = 1 + Math.floor(rand() * 4);
    const chosen = new Set<number>();
    let total = 0;
    for (let l = 0; l < lines; l++) {
      const product = products[Math.floor(rand() * products.length)];
      if (chosen.has(product[0] as number)) continue;
      chosen.add(product[0] as number);
      const quantity = 1 + Math.floor(rand() * 3);
      total += quantity * (product[3] as number);
      items.push([id, product[0], quantity, product[3]]);
    }
    orders.push([id, customer, isoDateTime(at), pick(STATUSES), Math.round(total * 100) / 100]);
  }
  return {
    schema,
    rows: [
      ['INSERT INTO categories VALUES (?, ?)', categories],
      ['INSERT INTO products VALUES (?, ?, ?, ?, ?)', products],
      ['INSERT INTO customers VALUES (?, ?, ?, ?, ?, ?, ?, ?)', customers],
      ['INSERT INTO orders VALUES (?, ?, ?, ?, ?)', orders],
      ['INSERT INTO order_items VALUES (?, ?, ?, ?)', items],
    ],
  };
}

/**
 * Base « Boutique » de production : la recette avec quelques écarts, pour la comparaison de
 * schémas (une colonne et une table en plus, un type élargi, un index en moins, une vue
 * modifiée) et de données (prix, statuts, clients et commandes qui diffèrent).
 */
export function shopProductionScript(): { schema: string; rows: [string, unknown[][]][] } {
  const base = shopScript();
  const edits: [string, string][] = [
    ['vip BOOLEAN NOT NULL DEFAULT 0);', 'vip BOOLEAN NOT NULL DEFAULT 0, phone TEXT);'],
    ['price NUMERIC(10,2) NOT NULL, stock', 'price NUMERIC(12,2) NOT NULL, stock'],
    ['    CREATE INDEX idx_orders_date ON orders(ordered_at);\n', ''],
    [
      "FROM orders WHERE status <> 'annulée' GROUP BY 1 ORDER BY 1;",
      "FROM orders WHERE status NOT IN ('annulée', 'en préparation') GROUP BY 1 ORDER BY 1;",
    ],
  ];
  let schema = base.schema;
  for (const [from, to] of edits) schema = schema.replace(from, to);
  schema += `
    CREATE TABLE coupons (
      code TEXT PRIMARY KEY, percent INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 90),
      valid_until DATE);`;
  const rows = base.rows.map(([sql, values]): [string, unknown[][]] => {
    if (sql.startsWith('INSERT INTO customers'))
      return [
        'INSERT INTO customers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        values.map((r, i) => {
          const row = [...r, i % 7 === 0 ? `06 ${String(10000000 + i * 7919).slice(0, 8)}` : null];
          if (i === 11) row[3] = String(row[3]).replace('@exemple.fr', '@exemple.com');
          return row;
        }),
      ];
    if (sql.startsWith('INSERT INTO products'))
      return [
        sql,
        values.map((r) =>
          r[0] === 3
            ? [r[0], r[1], r[2], 24.9, r[4]]
            : r[0] === 5
              ? [r[0], r[1], r[2], r[3], 0]
              : r,
        ),
      ];
    if (sql.startsWith('INSERT INTO orders'))
      return [
        sql,
        values
          .filter((r) => (r[0] as number) < 8998)
          .map((r) =>
            [15, 42, 108, 4200].includes(r[0] as number) ? [...r.slice(0, 3), 'livrée', r[4]] : r,
          ),
      ];
    if (sql.startsWith('INSERT INTO categories'))
      return [sql, [...values, [values.length + 1, 'Thés glacés']]];
    return [sql, values];
  });
  rows.push([
    'INSERT INTO coupons VALUES (?, ?, ?)',
    [
      ['BIENVENUE', 10, '2026-12-31'],
      ['FIDELITE', 15, null],
    ],
  ]);
  return { schema, rows };
}

/** Base « RH » (façon schéma HR d'Oracle). */
export function hrScript(): { schema: string; rows: [string, unknown[][]][] } {
  const rand = random(7);
  const schema = `
    CREATE TABLE regions (region_id INTEGER PRIMARY KEY, region_name TEXT);
    CREATE TABLE locations (location_id INTEGER PRIMARY KEY, city TEXT NOT NULL, country_id CHAR(2),
      region_id INTEGER REFERENCES regions(region_id));
    CREATE TABLE departments (department_id INTEGER PRIMARY KEY, department_name TEXT NOT NULL,
      manager_id INTEGER, location_id INTEGER REFERENCES locations(location_id));
    CREATE TABLE jobs (job_id TEXT PRIMARY KEY, job_title TEXT NOT NULL, min_salary NUMBER(8,2),
      max_salary NUMBER(8,2));
    CREATE TABLE employees (employee_id INTEGER PRIMARY KEY, first_name TEXT, last_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE, hire_date DATE NOT NULL, job_id TEXT REFERENCES jobs(job_id),
      salary NUMBER(8,2), commission_pct NUMBER(2,2), manager_id INTEGER REFERENCES employees(employee_id),
      department_id INTEGER REFERENCES departments(department_id),
      contract_type INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE job_history (employee_id INTEGER NOT NULL REFERENCES employees(employee_id),
      start_date DATE NOT NULL, end_date DATE NOT NULL, job_id TEXT, department_id INTEGER,
      PRIMARY KEY (employee_id, start_date));
    CREATE TABLE employee_documents (document_id INTEGER PRIMARY KEY,
      employee_id INTEGER NOT NULL REFERENCES employees(employee_id), file_name TEXT NOT NULL,
      content BLOB);
    CREATE TABLE employee_reviews (review_id INTEGER PRIMARY KEY,
      employee_id INTEGER NOT NULL REFERENCES employees(employee_id), title TEXT NOT NULL,
      content TEXT, reviewed_at TEXT);
    CREATE INDEX emp_department_ix ON employees(department_id);
    CREATE INDEX emp_manager_ix ON employees(manager_id);
    CREATE INDEX emp_name_ix ON employees(last_name, first_name);
    CREATE VIEW emp_details_view AS
      SELECT e.employee_id, e.first_name, e.last_name, e.salary, j.job_title, d.department_name, l.city
      FROM employees e JOIN jobs j ON j.job_id = e.job_id
      JOIN departments d ON d.department_id = e.department_id
      JOIN locations l ON l.location_id = d.location_id;
    CREATE TRIGGER update_job_history AFTER UPDATE OF job_id ON employees BEGIN
      INSERT INTO job_history VALUES (OLD.employee_id, OLD.hire_date, date('now'), OLD.job_id, OLD.department_id);
    END;
    CREATE VIEW dual AS SELECT 'X' AS dummy;`;
  const regions = [
    [1, 'Europe'],
    [2, 'Americas'],
    [3, 'Asia'],
  ];
  const locations = [
    [1000, 'Paris', 'FR', 1],
    [1100, 'Lyon', 'FR', 1],
    [1200, 'Beograd', 'RS', 1],
    [1300, 'London', 'GB', 1],
    [1400, 'Toronto', 'CA', 2],
    [1500, 'Tokyo', 'JP', 3],
  ];
  const departmentNames = [
    'Administration',
    'Marketing',
    'Achats',
    'Ressources humaines',
    'Logistique',
    'Informatique',
    'Relations publiques',
    'Ventes',
    'Direction',
    'Finance',
    'Comptabilité',
  ];
  const departments = departmentNames.map((name, i) => [
    (i + 1) * 10,
    name,
    null,
    locations[i % locations.length][0],
  ]);
  const jobs = [
    ['AD_PRES', 'Président', 20000, 40000],
    ['AD_VP', 'Vice-président', 15000, 30000],
    ['IT_PROG', 'Développeur', 4000, 10000],
    ['SA_MAN', 'Directeur commercial', 10000, 20000],
    ['SA_REP', 'Commercial', 6000, 12000],
    ['ST_CLERK', 'Magasinier', 2000, 5000],
    ['FI_ACCOUNT', 'Comptable', 4200, 9000],
    ['HR_REP', 'Chargé RH', 4000, 9000],
    ['MK_MAN', 'Responsable marketing', 9000, 15000],
    ['PU_CLERK', 'Acheteur', 2500, 5500],
  ];
  const employees: unknown[][] = [];
  for (let id = 100; id < 420; id++) {
    const job = jobs[id === 100 ? 0 : 1 + Math.floor(rand() * (jobs.length - 1))];
    const salary =
      Math.round(((job[2] as number) + rand() * ((job[3] as number) - (job[2] as number))) / 10) *
      10;
    const hired = new Date(Date.UTC(2005, 0, 1) + rand() * 20 * 365 * 86400000);
    const first = FIRST[Math.floor(rand() * FIRST.length)];
    const last = LAST[Math.floor(rand() * LAST.length)];
    employees.push([
      id,
      first,
      last,
      `${first[0]}${last}${id}`.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, ''),
      isoDate(hired),
      job[0],
      salary,
      job[0] === 'SA_REP' ? Math.round(rand() * 30) / 100 : null,
      id === 100 ? null : 100 + Math.floor(rand() * Math.min(id - 100, 25)),
      departments[Math.floor(rand() * departments.length)][0],
      // Code décrit par le commentaire de la colonne (libellé montré dans la grille).
      id % 7 === 0 ? 2 : id % 11 === 0 ? 3 : id % 13 === 0 ? 4 : 1,
    ]);
  }
  return {
    schema,
    rows: [
      ['INSERT INTO regions VALUES (?, ?)', regions],
      ['INSERT INTO locations VALUES (?, ?, ?, ?)', locations],
      ['INSERT INTO departments VALUES (?, ?, ?, ?)', departments],
      ['INSERT INTO jobs VALUES (?, ?, ?, ?)', jobs],
      ['INSERT INTO employees VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', employees],
      [
        'INSERT INTO employee_documents VALUES (?, ?, ?, ?)',
        [...employeeDocuments(), ...officeDocuments(), ...legacyDocuments()],
      ],
      ['INSERT INTO employee_reviews VALUES (?, ?, ?, ?, ?)', employeeReviews()],
    ],
  };
}

/** Objets simulés (non SQLite) : packages, procédures, séquences… avec leur source. */
export interface DemoObject extends DbObject {
  source: string;
  /** Paramètres d'une fonction ou d'une procédure (fenêtre d'exécution). */
  params?: RoutineParameter[];
  /** Colonnes renvoyées (fonction table, procédure) : modèle Entity Framework. */
  columns?: ColumnInfo[];
  /** Exécution simulée d'une fonction ou d'une procédure (`demoRoutines.ts`). */
  run?: DemoRun;
}

/** Émulation SQLite d'une routine ; `:nom` y est la valeur du paramètre « nom » (sans @). */
export interface DemoRun {
  /**
   * Procédure : instructions exécutées dans l'ordre (la dernière qui renvoie des lignes donne
   * le résultat). Fonction : requête qui renvoie sa valeur, ou ses lignes (fonction table).
   */
  sql: string[];
  /** Message de la console (NOTICE, DBMS_OUTPUT) : expression SQLite. */
  message?: string;
  /** Erreur renvoyée par la base à l'appel. */
  error?: string;
}

const col = (name: string, dataType: string, nullable = true): ColumnInfo => ({
  name,
  dataType,
  nullable,
  primaryKey: false,
  default: null,
});

const p = (name: string, dataType: string, mode: ParameterMode = 'in'): RoutineParameter => ({
  name,
  dataType,
  mode,
});

export interface DemoDatabase {
  connection: SavedConnection;
  version: string;
  /** Schéma où se trouvent les tables de la base sql.js. */
  schema: string;
  /** Autres schémas affichés (vides ou système). */
  otherSchemas: { name: string; isSystem: boolean }[];
  script: () => { schema: string; rows: [string, unknown[][]][] };
  extra: DemoObject[];
  /** Commentaires de départ (« table » ou « table.colonne »), comme le schéma HR d'Oracle. */
  comments?: Record<string, string>;
  /**
   * Serveur Azure SQL derrière son pare-feu : connexion refusée (erreur 40615) tant qu'aucune
   * règle n'a été ajoutée (« Ajouter une règle de pare-feu Azure… », `demo.ts`).
   */
  azureFirewall?: boolean;
}

const connection = (
  id: string,
  name: string,
  provider: Provider,
  rest: Partial<SavedConnection>,
): SavedConnection => ({
  id,
  name,
  provider,
  host: '',
  port: null,
  database: '',
  username: '',
  file: '',
  ssl: 'prefer',
  integrated: false,
  color: null,
  folder: null,
  hasPassword: true,
  ...rest,
});

const oracleExtra: DemoObject[] = [
  // Package de tests utPLSQL (panneau Tests, `demoUtplsql.ts`).
  { schema: 'HR', name: 'TEST_SALARY', kind: 'package', source: TEST_SALARY_SOURCE },
  {
    schema: 'HR',
    name: 'EMP_PKG',
    kind: 'package',
    source: `CREATE OR REPLACE PACKAGE emp_pkg AS
  -- Augmentations et mutations des employés.
  PROCEDURE raise_salary(p_employee_id IN employees.employee_id%TYPE, p_pct IN NUMBER);
  FUNCTION annual_salary(p_employee_id IN employees.employee_id%TYPE) RETURN NUMBER;
  PROCEDURE transfer(p_employee_id IN NUMBER, p_department_id IN NUMBER);
END emp_pkg;
/

CREATE OR REPLACE PACKAGE BODY emp_pkg AS
  PROCEDURE raise_salary(p_employee_id IN employees.employee_id%TYPE, p_pct IN NUMBER) IS
  BEGIN
    UPDATE employees SET salary = salary * (1 + p_pct / 100)
     WHERE employee_id = p_employee_id;
    DBMS_OUTPUT.PUT_LINE('Salaire augmenté de ' || p_pct || ' %');
  END raise_salary;

  FUNCTION annual_salary(p_employee_id IN employees.employee_id%TYPE) RETURN NUMBER IS
    v_salary employees.salary%TYPE;
  BEGIN
    SELECT salary * 12 * (1 + NVL(commission_pct, 0)) INTO v_salary
      FROM employees WHERE employee_id = p_employee_id;
    RETURN v_salary;
  END annual_salary;

  PROCEDURE transfer(p_employee_id IN NUMBER, p_department_id IN NUMBER) IS
  BEGIN
    UPDATE employees SET department_id = p_department_id WHERE employee_id = p_employee_id;
  END transfer;
END emp_pkg;
/
`,
  },
  {
    // Package de constantes wrappé (fictif, produit au format de l'utilitaire wrap) : ses
    // constantes se lisent une fois déchiffré (« Package de constantes » de l'arborescence).
    schema: 'HR',
    name: 'HR_CONSTANTS',
    kind: 'package',
    source: `CREATE OR REPLACE PACKAGE hr_constants wrapped 
a000000
1
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
9
1c7 111
a2fUg7WRBRxDLzOSIHo2jXTLPPgwbhCzs/JqfARAONASlJox6FOzlIk4CI8gHycyLgzxnhwC
ZRWOMv/oh3c08Bl1FF/CspNK5jAZXQfDiSLM1KWD/D2x1J/X6APKiKa3vSVz9C3Oir9VE94t
eYPik/7aC1VvLNRRKpokc2SE6E5bBcmBGdjwkDndC1h98olYDlFw4WejwCbj1Xq3WixaooaT
MPSYEl/AQ0MWGRfxp1knr8Vu1xSthgpECon/lEAqw63qVgsVRMTuZ3OZF31o62bB3PEwrWM0
0dMb1E72oj+nE3zSRFKH6wlJbGRj4gkyo1f93BdK8tROCXZotSgABI+ezHZ8vFeSZFdTzh0c
lRKB
/
`,
  },
  {
    schema: 'HR',
    name: 'PAYROLL_PKG',
    kind: 'package',
    // Corps invalide : la table `payroll_rules` n'existe pas (`demoCompile.ts`).
    source: `CREATE OR REPLACE PACKAGE payroll_pkg AS
  -- Paie : clôture d'un mois.
  PROCEDURE close_month(p_month IN DATE);
  FUNCTION bonus(p_employee_id IN NUMBER) RETURN NUMBER;
END payroll_pkg;
/

CREATE OR REPLACE PACKAGE BODY payroll_pkg AS
  g_last_month DATE;

  FUNCTION bonus(p_employee_id IN NUMBER) RETURN NUMBER IS
    v_rate NUMBER;
  BEGIN
    SELECT r.bonus_rate
      INTO v_rate
      FROM payroll_rules r
      JOIN employees e ON e.job_id = r.job_id
     WHERE e.employee_id = p_employee_id;
    RETURN v_rate;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RETURN 0;
  END bonus;

  PROCEDURE close_month(p_month IN DATE) IS
  BEGIN
    IF p_month > g_last_month OR g_last_month IS NULL THEN
      FOR emp IN (SELECT employee_id, salary FROM employees) LOOP
        DBMS_OUTPUT.PUT_LINE(emp.employee_id || ' : ' || emp.salary * (1 + bonus(emp.employee_id)));
      END LOOP;
      g_last_month := p_month;
    END IF;
  END close_month;
END payroll_pkg;
/
`,
  },
  {
    schema: 'HR',
    name: 'ADD_JOB_HISTORY',
    params: [
      p('P_EMP_ID', 'NUMBER'),
      p('P_START_DATE', 'DATE'),
      p('P_END_DATE', 'DATE'),
      p('P_JOB_ID', 'VARCHAR2'),
      p('P_DEPARTMENT_ID', 'NUMBER'),
    ],
    kind: 'procedure',
    run: {
      sql: [
        'INSERT INTO job_history (employee_id, start_date, end_date, job_id, department_id) VALUES (:p_emp_id, :p_start_date, :p_end_date, :p_job_id, :p_department_id)',
      ],
    },
    source: `CREATE OR REPLACE PROCEDURE add_job_history (
  p_emp_id job_history.employee_id%TYPE, p_start_date job_history.start_date%TYPE,
  p_end_date job_history.end_date%TYPE, p_job_id job_history.job_id%TYPE,
  p_department_id job_history.department_id%TYPE) IS
BEGIN
  INSERT INTO job_history (employee_id, start_date, end_date, job_id, department_id)
  VALUES (p_emp_id, p_start_date, p_end_date, p_job_id, p_department_id);
END add_job_history;
/
`,
  },
  {
    schema: 'HR',
    name: 'SECURE_DML',
    params: [],
    kind: 'procedure',
    run: { sql: [] },
    source: `CREATE OR REPLACE PROCEDURE secure_dml IS
BEGIN
  IF TO_CHAR(SYSDATE, 'HH24:MI') NOT BETWEEN '08:00' AND '18:00'
     OR TO_CHAR(SYSDATE, 'DY') IN ('SAT', 'SUN') THEN
    RAISE_APPLICATION_ERROR(-20205, 'Modifications autorisées aux heures ouvrées seulement');
  END IF;
END secure_dml;
/
`,
  },
  {
    // Désactivé au départ (`disabledTriggers` de `demo.ts`), comme dans le schéma HR d'Oracle.
    schema: 'HR',
    name: 'SECURE_EMPLOYEES',
    kind: 'trigger',
    parent: 'EMPLOYEES',
    source: `CREATE OR REPLACE TRIGGER secure_employees
  BEFORE INSERT OR UPDATE OR DELETE ON employees
BEGIN
  secure_dml;
END secure_employees;
/
`,
  },
  {
    schema: 'HR',
    name: 'GET_SENIORITY',
    params: [p('', 'NUMBER', 'return'), p('P_HIRE_DATE', 'DATE')],
    kind: 'function',
    run: {
      sql: ["SELECT CAST((julianday('now') - julianday(:p_hire_date)) / 365.25 AS INTEGER)"],
    },
    source: `CREATE OR REPLACE FUNCTION get_seniority(p_hire_date DATE) RETURN NUMBER IS
BEGIN
  RETURN TRUNC(MONTHS_BETWEEN(SYSDATE, p_hire_date) / 12);
END get_seniority;
/
`,
  },
  {
    schema: 'HR',
    name: 'EMPLOYEES_SEQ',
    kind: 'sequence',
    source: 'CREATE SEQUENCE employees_seq START WITH 420 INCREMENT BY 1 NOCACHE;\n',
  },
  {
    schema: 'HR',
    name: 'DEPARTMENTS_SEQ',
    kind: 'sequence',
    source: 'CREATE SEQUENCE departments_seq START WITH 280 INCREMENT BY 10;\n',
  },
  {
    schema: 'HR',
    name: 'EMP',
    kind: 'synonym',
    detail: 'HR.EMPLOYEES',
    source: 'CREATE SYNONYM emp FOR hr.employees;\n',
  },
  {
    schema: 'HR',
    name: 'ADDRESS_T',
    kind: 'type',
    source: `CREATE OR REPLACE TYPE address_t AS OBJECT (
  street VARCHAR2(80), city VARCHAR2(40), postal_code VARCHAR2(12));
/
`,
  },
];

const postgresExtra: DemoObject[] = [
  {
    schema: 'public',
    name: 'order_total',
    params: [p('p_order', 'integer'), p('', 'numeric', 'return')],
    kind: 'function',
    detail: '(p_order integer)',
    run: {
      sql: [
        'SELECT coalesce(sum(quantity * unit_price), 0) FROM order_items WHERE order_id = :p_order',
      ],
    },
    source: `CREATE OR REPLACE FUNCTION public.order_total(p_order integer)
 RETURNS numeric
 LANGUAGE sql
 STABLE
AS $function$
  SELECT coalesce(sum(quantity * unit_price), 0) FROM order_items WHERE order_id = p_order
$function$
`,
  },
  {
    schema: 'public',
    name: 'customer_orders',
    params: [p('p_customer', 'integer')],
    columns: [
      col('id', 'integer'),
      col('ordered_at', 'timestamp without time zone'),
      col('status', 'text'),
      col('total', 'numeric(12,2)'),
    ],
    kind: 'function',
    detail: '(p_customer integer)',
    run: {
      sql: ['SELECT id, ordered_at, status, total FROM orders WHERE customer_id = :p_customer'],
    },
    source: `CREATE OR REPLACE FUNCTION public.customer_orders(p_customer integer)
 RETURNS TABLE(id integer, ordered_at timestamp without time zone, status text, total numeric)
 LANGUAGE sql
 STABLE
AS $function$
  SELECT id, ordered_at, status, total FROM orders WHERE customer_id = p_customer
$function$
`,
  },
  {
    schema: 'public',
    name: 'touch_updated_at',
    params: [p('', 'trigger', 'return')],
    kind: 'function',
    detail: '()',
    run: { sql: [], error: 'trigger functions can only be called as triggers' },
    source: `CREATE OR REPLACE FUNCTION public.touch_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$function$
`,
  },
  {
    schema: 'public',
    name: 'archive_orders',
    params: [p('before', 'date')],
    kind: 'procedure',
    detail: '(before date)',
    // Pas de schéma « archive » dans la base sql.js : commandes seulement retirées.
    run: {
      sql: ['DELETE FROM orders WHERE ordered_at < :before'],
      message: "'NOTICE: Commandes archivées avant ' || :before",
    },
    source: `CREATE OR REPLACE PROCEDURE public.archive_orders(IN before date)
 LANGUAGE plpgsql
AS $procedure$
BEGIN
  INSERT INTO archive.orders SELECT * FROM orders WHERE ordered_at < before;
  DELETE FROM orders WHERE ordered_at < before;
  RAISE NOTICE 'Commandes archivées avant %', before;
END
$procedure$
`,
  },
  {
    schema: 'public',
    name: 'orders_id_seq',
    kind: 'sequence',
    source: 'CREATE SEQUENCE public.orders_id_seq;\n',
  },
  {
    schema: 'public',
    name: 'order_status',
    kind: 'type',
    detail: 'enum',
    source:
      "CREATE TYPE public.order_status AS ENUM ('en préparation', 'expédiée', 'livrée', 'annulée');\n",
  },
  {
    schema: 'public',
    name: 'daily_revenue',
    kind: 'materialized-view',
    source:
      'CREATE MATERIALIZED VIEW public.daily_revenue AS\n SELECT date(ordered_at) AS day, sum(total) AS revenue\n   FROM orders\n  GROUP BY 1;\n',
  },
];

/** Objets de la base de production : `order_total` arrondi, pas encore d'`archive_orders`. */
const postgresProductionExtra: DemoObject[] = postgresExtra
  .filter((o) => o.name !== 'archive_orders')
  .map((o) =>
    o.name === 'order_total'
      ? {
          ...o,
          source: o.source.replace(
            'SELECT coalesce(sum(quantity * unit_price), 0)',
            'SELECT round(coalesce(sum(quantity * unit_price), 0), 2)',
          ),
        }
      : o,
  );

const sqlServerExtra: DemoObject[] = [
  {
    schema: 'dbo',
    name: 'usp_MonthlyReport',
    params: [p('@Month', 'char(7)')],
    columns: [
      col('city', 'nvarchar(80)'),
      col('orders', 'int', false),
      col('revenue', 'decimal(38,2)'),
    ],
    kind: 'procedure',
    run: {
      sql: [
        "SELECT c.city, COUNT(*) AS orders, SUM(o.total) AS revenue FROM orders o JOIN customers c ON c.id = o.customer_id WHERE strftime('%Y-%m', o.ordered_at) = :month GROUP BY c.city ORDER BY revenue DESC",
      ],
    },
    source: `CREATE PROCEDURE dbo.usp_MonthlyReport @Month char(7)
AS
BEGIN
  SET NOCOUNT ON;
  SELECT c.city, COUNT(*) AS orders, SUM(o.total) AS revenue
  FROM dbo.orders o JOIN dbo.customers c ON c.id = o.customer_id
  WHERE FORMAT(o.ordered_at, 'yyyy-MM') = @Month
  GROUP BY c.city
  ORDER BY revenue DESC;
END
GO
`,
  },
  {
    schema: 'dbo',
    name: 'usp_CustomerSummary',
    params: [p('@CustomerId', 'int')],
    columns: [
      col('id', 'int', false),
      col('first_name', 'nvarchar(80)'),
      col('last_name', 'nvarchar(80)'),
      col('city', 'nvarchar(80)'),
    ],
    kind: 'procedure',
    run: {
      sql: [
        'SELECT id, first_name, last_name, city FROM customers WHERE id = :customerid',
        'SELECT id, ordered_at, status, total FROM orders WHERE customer_id = :customerid ORDER BY ordered_at DESC',
      ],
    },
    source: `CREATE PROCEDURE dbo.usp_CustomerSummary @CustomerId int
AS
BEGIN
  SET NOCOUNT ON;
  -- Deux jeux de résultats : le client, puis ses commandes.
  SELECT id, first_name, last_name, city FROM dbo.customers WHERE id = @CustomerId;
  SELECT id, ordered_at, status, total FROM dbo.orders
  WHERE customer_id = @CustomerId
  ORDER BY ordered_at DESC;
END
GO
`,
  },
  {
    schema: 'dbo',
    name: 'fn_CustomerLevel',
    params: [p('', 'varchar(10)', 'return'), p('@Revenue', 'decimal(12,2)')],
    kind: 'function',
    detail: 'scalar',
    run: {
      sql: [
        "SELECT CASE WHEN :revenue > 1000 THEN 'gold' WHEN :revenue > 300 THEN 'silver' ELSE 'bronze' END",
      ],
    },
    source: `CREATE FUNCTION dbo.fn_CustomerLevel (@Revenue decimal(12,2))
RETURNS varchar(10)
AS
BEGIN
  RETURN CASE WHEN @Revenue > 1000 THEN 'gold' WHEN @Revenue > 300 THEN 'silver' ELSE 'bronze' END;
END
GO
`,
  },
  {
    schema: 'dbo',
    name: 'InvoiceNumbers',
    kind: 'sequence',
    source: 'CREATE SEQUENCE dbo.InvoiceNumbers AS int START WITH 1000 INCREMENT BY 1;\nGO\n',
  },
  {
    schema: 'dbo',
    name: 'Clients',
    kind: 'synonym',
    detail: 'Ventes.dbo.customers',
    source: 'CREATE SYNONYM dbo.Clients FOR Ventes.dbo.customers;\nGO\n',
  },
];

const mysqlExtra: DemoObject[] = [
  {
    schema: 'boutique',
    name: 'restock',
    params: [p('p_min', 'int')],
    kind: 'procedure',
    run: {
      sql: [
        'UPDATE products SET stock = stock + 50 WHERE stock < :p_min',
        'SELECT changes() AS produits_reapprovisionnes',
      ],
    },
    source: `CREATE DEFINER=\`app\`@\`%\` PROCEDURE \`restock\`(IN p_min INT)
BEGIN
  -- Réapprovisionne les produits sous le seuil.
  UPDATE products SET stock = stock + 50 WHERE stock < p_min;
  SELECT ROW_COUNT() AS produits_reapprovisionnes;
END;
`,
  },
  {
    schema: 'boutique',
    name: 'price_with_vat',
    params: [p('', 'decimal(12,2)', 'return'), p('p_price', 'decimal(12,2)')],
    kind: 'function',
    detail: 'decimal(12,2)',
    run: { sql: ['SELECT round(:p_price * 1.2, 2)'] },
    source: `CREATE DEFINER=\`app\`@\`%\` FUNCTION \`price_with_vat\`(p_price DECIMAL(12,2)) RETURNS decimal(12,2)
    DETERMINISTIC
RETURN ROUND(p_price * 1.2, 2);
`,
  },
  {
    schema: 'boutique',
    name: 'purge_carts',
    kind: 'event',
    detail: 'EVERY 1 DAY',
    source: `CREATE DEFINER=\`app\`@\`%\` EVENT \`purge_carts\` ON SCHEDULE EVERY 1 DAY STARTS '2026-01-01 03:00:00' ON COMPLETION NOT PRESERVE ENABLE DO DELETE FROM audit_log WHERE at < NOW() - INTERVAL 90 DAY;
`,
  },
];

const duckdbExtra: DemoObject[] = [
  {
    schema: 'main',
    name: 'marge',
    params: [p('prix', ''), p('cout', '')],
    kind: 'function',
    detail: 'macro',
    run: { sql: ['SELECT (:prix - :cout) * 1.0 / :prix'] },
    source: 'CREATE MACRO marge(prix, cout) AS (prix - cout) / prix;\n',
  },
  {
    schema: 'main',
    name: 'statut_commande',
    kind: 'type',
    detail: "ENUM('nouvelle', 'payée', 'expédiée', 'annulée')",
    source: "CREATE TYPE statut_commande AS ENUM ('nouvelle', 'payée', 'expédiée', 'annulée');\n",
  },
];

export const DEMO_DATABASES: DemoDatabase[] = [
  {
    connection: connection('demo-sqlserver', 'Ventes — production', 'sql-server', {
      tags: ['ventes', 'critique'],
      environment: 'production',
      host: 'sql-prod-01',
      database: 'Ventes',
      username: 'app_ventes',
      color: 'red',
      folder: 'Production',
    }),
    version: 'SQL Server 16.0.4135.4 (Developer Edition (64-bit))',
    schema: 'dbo',
    otherSchemas: [
      { name: 'audit', isSystem: false },
      { name: 'INFORMATION_SCHEMA', isSystem: true },
      { name: 'sys', isSystem: true },
    ],
    script: shopScript,
    extra: sqlServerExtra,
  },
  {
    // Même base que « Ventes », hébergée sur Azure SQL derrière son pare-feu.
    connection: connection('demo-azure', 'Bibliothèque — staging', 'sql-server', {
      tags: ['azure'],
      host: 'az01-demo-sqlsrv-staging.database.windows.net',
      database: 'Bibliotheque',
      username: 'app_biblio',
      color: 'purple',
      folder: 'Cloud',
    }),
    version: 'Microsoft SQL Azure (RTM) - 12.0.2000.8',
    schema: 'dbo',
    otherSchemas: [{ name: 'sys', isSystem: true }],
    script: shopScript,
    extra: sqlServerExtra,
    azureFirewall: true,
  },
  {
    connection: connection('demo-postgres', 'Boutique — recette', 'postgres', {
      tags: ['boutique'],
      environment: 'test',
      host: 'pg-recette.local',
      database: 'boutique',
      username: 'datanuki',
      color: 'green',
      folder: 'Recette',
    }),
    version: 'PostgreSQL 17.2',
    schema: 'public',
    otherSchemas: [
      { name: 'archive', isSystem: false },
      { name: 'information_schema', isSystem: true },
      { name: 'pg_catalog', isSystem: true },
    ],
    script: shopScript,
    extra: postgresExtra,
  },
  {
    connection: connection('demo-postgres-prod', 'Boutique — production', 'postgres', {
      tags: ['boutique', 'lecture seule'],
      environment: 'production',
      readOnly: true,
      // Base joignable seulement depuis le serveur de rebond (tunnel SSH simulé).
      ssh: {
        host: 'bastion.boutique.local',
        port: 22,
        username: 'deploy',
        auth: 'key',
        keyFile: '~/.ssh/id_ed25519',
      },
      host: 'pg-prod.local',
      database: 'boutique',
      username: 'lecture',
      color: 'red',
      folder: 'Production',
    }),
    version: 'PostgreSQL 17.2',
    schema: 'public',
    otherSchemas: [
      { name: 'information_schema', isSystem: true },
      { name: 'pg_catalog', isSystem: true },
    ],
    script: shopProductionScript,
    extra: postgresProductionExtra,
  },
  {
    connection: connection('demo-oracle', 'RH — Oracle 19c', 'oracle', {
      tags: ['rh', 'paie'],
      host: 'ora-rh',
      database: 'RHPDB',
      username: 'HR',
      color: 'orange',
      folder: 'Production/RH',
    }),
    version: 'Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production',
    schema: 'HR',
    otherSchemas: [
      // Comme une vraie base partagée : un compte par application, tous visibles.
      { name: 'APEX_PUBLIC_USER', isSystem: true },
      { name: 'COMPTA', isSystem: false },
      { name: 'MDSYS', isSystem: true },
      { name: 'OE', isSystem: false },
      { name: 'PAIE', isSystem: false },
      { name: 'SH', isSystem: false },
      { name: 'SYS', isSystem: true },
      { name: 'SYSTEM', isSystem: true },
      { name: 'XDB', isSystem: true },
    ],
    script: hrScript,
    extra: oracleExtra,
    comments: {
      employees: 'Employés : identité, poste, salaire, responsable et département de chacun.',
      'employees.salary': 'Salaire mensuel, en euros.',
      'employees.commission_pct':
        'Commission sur les ventes, en pourcentage ; seulement pour les commerciaux.',
      'employees.manager_id': 'Responsable direct (employé) ; vide pour la direction générale.',
      'employees.contract_type': 'Type de contrat : 1 = CDI, 2 = CDD, 3 = Intérim, 4 = Stage.',
      departments: 'Départements de l’entreprise et leur responsable.',
      jobs: 'Postes et fourchette de salaire de chacun.',
      job_history: 'Postes occupés auparavant par les employés.',
    },
  },
  {
    connection: connection('demo-sqlite', 'Boutique locale', 'sqlite', {
      file: '~/Documents/boutique.db',
      hasPassword: false,
      color: 'blue',
    }),
    version: 'SQLite 3.49.1',
    schema: 'main',
    otherSchemas: [],
    script: shopScript,
    extra: [],
  },
  {
    connection: connection('demo-mysql', 'Boutique en ligne', 'mysql', {
      // Démonstration : mot de passe jamais enregistré (vérification des connexions).
      hasPassword: false,
      tags: ['boutique'],
      host: 'mysql.boutique.cloud',
      database: 'boutique',
      username: 'app',
      folder: 'Cloud',
      color: 'purple',
    }),
    version: 'MySQL 8.4.3',
    schema: 'boutique',
    otherSchemas: [
      { name: 'information_schema', isSystem: true },
      { name: 'mysql', isSystem: true },
      { name: 'performance_schema', isSystem: true },
      { name: 'sys', isSystem: true },
    ],
    script: shopScript,
    extra: mysqlExtra,
  },
  {
    connection: connection('demo-mariadb', 'Stock — entrepôt', 'mariadb', {
      tags: ['stock'],
      host: 'mariadb-stock',
      database: 'stock',
      username: 'stock',
      folder: 'Cloud',
    }),
    version: 'MariaDB 11.4.4',
    schema: 'stock',
    otherSchemas: [
      { name: 'information_schema', isSystem: true },
      { name: 'mysql', isSystem: true },
    ],
    script: shopScript,
    extra: [],
  },
  {
    connection: connection('demo-duckdb', 'Analyses des ventes', 'duckdb', {
      tags: ['analyse'],
      file: '~/Documents/ventes.duckdb',
      hasPassword: false,
      color: 'yellow',
    }),
    version: 'DuckDB 1.4.2',
    schema: 'main',
    otherSchemas: [{ name: 'information_schema', isSystem: true }],
    script: shopScript,
    extra: duckdbExtra,
  },
];
