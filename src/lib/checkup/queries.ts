// Contrôles par requête du bilan de santé, toutes bases confondues (chaque contrôle dit à
// quelles bases il s'applique : `checksFor`).

import { MYSQL_CHECKS } from './checks/mysql';
import { ORACLE_CHECKS } from './checks/oracle';
import { POSTGRES_CHECKS } from './checks/postgres';
import { SQL_SERVER_CHECKS } from './checks/sqlserver';
import {
  mssqlTopSql,
  mssqlTopWaits,
  mysqlTopSql,
  oraTopSql,
  oraTopWaits,
  pgTopSql,
} from './checks/workload';
import type { QueryCheck } from './model';

export const QUERY_CHECKS: readonly QueryCheck[] = [
  ...POSTGRES_CHECKS,
  pgTopSql,
  ...SQL_SERVER_CHECKS,
  mssqlTopSql,
  mssqlTopWaits,
  ...ORACLE_CHECKS,
  oraTopSql,
  oraTopWaits,
  ...MYSQL_CHECKS,
  mysqlTopSql,
];
