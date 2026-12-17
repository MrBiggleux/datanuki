import type { Messages } from '../../index';

export const checkup: Messages['checkup'] = {
  menu: 'Health check…',
  title: 'Health check of {schema}',
  sheetTitle: '{schema} health check',
  oracleNoPack:
    'Oracle: Diagnostics Pack not declared as licensed (connection setting), only the V$ views accumulated since startup are read.',
  oraclePack:
    'Oracle: Diagnostics Pack declared as licensed, the workload is read from the active session history (ASH) of the last hour.',
  hint: 'The health check changes nothing on its own: each fix opens in a sheet to review, and the safest ones can also be applied with “Fix”, after confirmation.',
  reading: 'Reading the structure: {step}…',
  waiting: 'Waiting for the connection…',
  allPassed: 'The checks found nothing in {schema}.',
  failed: 'Check failed:',
  passed: 'No findings.',
  noFindings: 'No findings',
  passedCount: 'Checks without findings: {passed} of {total}',
  unavailable: 'Not checked.',
  notChecked: 'Not checked',
  unavailableCount: { one: '{count} not checked', other: '{count} not checked' },
  minVersion: 'Requires version {version} or later.',
  transactionOpen:
    'A transaction is open in the tab and the health check could not open its own session: commit or roll back, then run it again.',
  at: 'Read at {time} in {elapsed} s',
  rerun: 'Run again',
  cancel: 'Stop',
  cancelled: 'Health check stopped.',
  copy: 'Copy as Markdown',
  copied: 'Report copied',
  export: 'Save as Markdown…',
  fileName: '{schema}-health-check',
  exported: 'Report saved',
  openScript: 'Script',
  openScripts: 'All scripts',
  scriptNote: 'Fixes proposed by the health check: review them before running them.',
  scriptTitle: 'Health check: {check}',
  ignore: 'Ignore',
  ignoreTitle: 'Ignore this finding',
  ignoreReason: 'Reason (optional), kept with the connection',
  restore: 'Restore',
  ai: {
    explain: 'Explain',
    explainHint: 'Explain this finding with AI: risk, fix for this version, how to check it',
    summary: 'AI action plan',
    summaryHint:
      'Summarize the health check with AI: the five actions to take, in order, each with its script to review',
    summaryTitle: 'Action plan of the {schema} health check',
    note: 'Sent to the model: the findings, their scripts and the structure of the tables involved, never data (query values are replaced by ?).',
  },
  since: {
    title: 'Since the health check of {date}:',
    compare: 'Since the health check of',
    findings: { one: '{count} finding', other: '{count} findings' },
    compareWith: 'Compare with an earlier health check of this schema',
    added: { one: '{count} new', other: '{count} new' },
    resolved: { one: '{count} resolved', other: '{count} resolved' },
    worse: { one: '{count} worse', other: '{count} worse' },
    better: { one: '{count} better', other: '{count} better' },
    unchanged: 'no change',
    notCompared: 'no check was read both times, nothing to compare',
    delete: 'Forget this health check',
    deleteHint: 'Remove this earlier health check from the schema’s history',
    resolvedCount: {
      one: '{count} finding resolved since {date}',
      other: '{count} findings resolved since {date}',
    },
    marks: {
      added: 'New',
      worse: 'Worse',
      better: 'Better',
      changed: 'Changed',
    },
    addedHint: 'Not in the health check of {date}',
    before: 'In the health check of {date}: {text}',
  },
  fix: {
    button: 'Fix',
    all: { one: 'Fix', other: 'Fix all {count}' },
    tooltip: 'Apply the fix after confirmation, then run the check again',
    title: 'Fix: {check}',
    confirm: {
      one: 'This statement will run on a separate connection and be committed at once, then the check will run again.',
      other:
        'These {count} statements will run one by one on a separate connection, each committed at once (stopping at the first error), then the check will run again.',
    },
    run: 'Run',
    running: 'Fixing…',
    failed: '{check}: statement {index} of {count} failed',
    done: {
      one: 'Finding fixed: the check no longer reports it.',
      other: '{count} findings fixed: the check no longer reports them.',
    },
    still: {
      one: 'The check still reports this finding.',
      other: 'The check still reports {count} findings.',
    },
    transactionOpen:
      'A transaction is open in the tab and the fix could not open its own session: commit or roll back, then try again.',
    commitPending: 'Fix run in the tab’s session: commit to make it permanent.',
  },
  categories: {
    configuration: 'Configuration',
    storage: 'Storage',
    backup: 'Backups and scheduled jobs',
    security: 'Security',
    performance: 'Performance',
    structure: 'Structure',
  },
  severity: { critical: 'Critical', warning: 'Warning', info: 'Information' },
  counts: {
    critical: { one: '{count} critical', other: '{count} critical' },
    warning: { one: '{count} warning', other: '{count} warnings' },
    info: { one: '{count} information', other: '{count} information' },
  },
  ignored: {
    title: 'Ignored findings',
    count: { one: '{count} ignored finding', other: '{count} ignored findings' },
  },
  checks: {
    pgTopSql: {
      title: 'Most expensive queries',
      why: 'From pg_stat_statements, since its statistics were last reset: a query that takes a large share of the execution time is the first one to tune. The script opens its normalized text under EXPLAIN: replace $1, $2… with real values before running it.',
      requires:
        'Requires the pg_stat_statements extension in this database (see “Query statistics”); seeing other roles’ queries requires pg_read_all_stats.',
      finding:
        'Query {id} ({owner}) takes {percent}% of the execution time: {elapsed} for {executions} executions, {average} on average — {excerpt}',
    },
    mssqlTopSql: {
      title: 'Most expensive queries',
      why: 'From the cached plans (sys.dm_exec_query_stats), grouped by query shape: a query that takes a large share of the time is the first one to tune. The script reads its cached plan.',
      requires:
        'Reading query statistics requires the VIEW SERVER STATE permission (VIEW SERVER PERFORMANCE STATE since SQL Server 2022).',
      finding:
        'Query {id} takes {percent}% of the time of the cached plans: {elapsed} for {executions} executions, {average} on average — {excerpt}',
    },
    mssqlTopWaits: {
      title: 'Dominant waits',
      why: 'What queries have been waiting for since the server started (sys.dm_os_wait_stats, background task waits excluded): the dominant wait family tells where to look. No script: the fix depends on the cause.',
      requires:
        'Reading the server waits requires the VIEW SERVER STATE permission (VIEW SERVER PERFORMANCE STATE since SQL Server 2022).',
      lock: 'Locks ({events}) account for {percent}% of the wait time ({elapsed}): long transactions or queries without an index block the others (see the activity center).',
      commit:
        'Writing the log at commit ({events}) accounts for {percent}% of the wait time ({elapsed}): commits too frequent (one per row) or a slow log disk.',
      io: 'Disk reads ({events}) account for {percent}% of the wait time ({elapsed}): memory too small for the data read, or whole tables scanned for lack of an index.',
      parallelism:
        'Parallelism ({events}) accounts for {percent}% of the wait time ({elapsed}): review the parallelism threshold and MAXDOP, or queries with unevenly split work.',
      cpu: 'Waiting for the processor ({events}) accounts for {percent}% of the wait time ({elapsed}): the server lacks CPU; start with the most expensive queries.',
      latch:
        'In-memory page latches ({events}) account for {percent}% of the wait time ({elapsed}): tempdb contention, or inserts concentrated at the end of an index.',
      network:
        'Sending results to the client ({events}) accounts for {percent}% of the wait time ({elapsed}): the application reads its results slowly, or asks for too many.',
      memory:
        'Waiting for query execution memory ({events}) accounts for {percent}% of the wait time ({elapsed}): greedy sorts and hashes, wrong statistics or not enough memory.',
      threads:
        'Lack of worker threads ({events}) accounts for {percent}% of the wait time ({elapsed}): the server can no longer accept queries (blocking chains, max worker threads).',
    },
    oraTopSql: {
      title: 'Most expensive queries',
      why: 'Without the Diagnostics Pack, from V$SQLAREA (accumulated since the queries were loaded in memory); with it, from the active sessions of the last hour. A query that takes a large share of the time is the first one to tune; the script shows its actual plan (DBMS_XPLAN.DISPLAY_CURSOR).',
      requires: 'Reading the V$ views requires a dictionary privilege (SELECT_CATALOG_ROLE…).',
      finding:
        'Query {id} ({owner}) takes {percent}% of the time of the queries in memory: {elapsed} for {executions} executions, {average} on average — {excerpt}',
      ash: 'Query {id} ({owner}) took {percent}% of the active time of the last hour (about {elapsed}) — {excerpt}',
    },
    oraTopWaits: {
      title: 'Dominant waits',
      why: 'What sessions wait for: without the Diagnostics Pack, since the instance started (V$SYSTEM_EVENT, idle waits excluded); with it, over the last hour (active sessions, CPU included). The dominant family tells where to look; no script.',
      requires: 'Reading the V$ views requires a dictionary privilege (SELECT_CATALOG_ROLE…).',
      io: 'Disk reads ({events}) account for {percent}% of the recorded time ({elapsed}): cache too small for the data read, or whole tables scanned for lack of an index.',
      commit:
        'Writing the log at commit ({events}) accounts for {percent}% of the recorded time ({elapsed}): commits too frequent (one per row) or a slow log disk.',
      lock: 'Application waits, mostly row locks ({events}), account for {percent}% of the recorded time ({elapsed}): transactions left open or the same rows changed at the same time.',
      concurrency:
        'Internal contention ({events}) accounts for {percent}% of the recorded time ({elapsed}): repeated parsing (queries without bind variables) or hot blocks.',
      configuration:
        'Configuration waits ({events}) account for {percent}% of the recorded time ({elapsed}): log files too small, log buffer or space too small.',
      network:
        'The network ({events}) accounts for {percent}% of the recorded time ({elapsed}): too many round trips with the client (rows fetched one by one).',
      cpu: 'The processor ({events}) accounts for {percent}% of the active time ({elapsed}): start with the most expensive queries.',
    },
    pgSettings: {
      title: 'Server settings',
      why: 'A few settings put data or performance at risk: without autovacuum or statistics counting, tables bloat and transaction ID wraparound draws near; without fsync or full_page_writes, a crash can corrupt the database.',
      autovacuumOff: 'The {setting} setting is off: tables are no longer cleaned up automatically.',
      trackCountsOff:
        'The {setting} setting is off: autovacuum no longer knows which tables to clean up.',
      fsyncOff:
        'The {setting} setting is off: a server crash can corrupt the database beyond repair.',
      fullPageWritesOff:
        'The {setting} setting is off: a page half-written during a crash cannot be repaired.',
      sharedBuffersDefault:
        'The {setting} setting kept its installation value ({value}): usually too little for a dedicated server (a quarter of the memory is a common starting point). Set it in postgresql.conf, with a restart.',
    },
    pgWraparound: {
      title: 'Transaction ID wraparound',
      why: 'When the oldest unfrozen transaction ID of a database nears 2 billion, PostgreSQL ends up refusing every write to protect the data. A VACUUM (FREEZE) in that database pushes it back; also find out why autovacuum does not keep up (transaction left open, replication slot, huge table).',
      transactions:
        'The {database} database has {age} unfrozen transactions ({percent}% of the limit).',
      multixact:
        'The {database} database has {age} unfrozen MultiXact IDs ({percent}% of the limit).',
    },
    pgReplicationSlots: {
      title: 'Inactive replication slots',
      why: 'A replication slot without a consumer forces the server to keep all the write-ahead log (WAL) since its last read, until the disk fills up, and holds back table cleanup. Drop the slot if its consumer no longer exists.',
      inactive: 'The {slot} slot ({type}) is inactive.',
      inactiveRetained: 'The {slot} slot ({type}) is inactive and retains {retained} of WAL.',
    },
    pgHbaTrust: {
      title: 'Connections without a password (pg_hba.conf)',
      why: 'The trust method accepts a connection without any password: from the network, anyone can connect as the listed roles. Replace trust with scram-sha-256 in pg_hba.conf, then reload the configuration.',
      requires: 'Reading pg_hba_file_rules requires a superuser (or a grant on the view).',
      local:
        'Line {line} of pg_hba.conf ({type}) accepts the {databases} databases for the {roles} roles without a password.',
      network:
        'Line {line} of pg_hba.conf ({type}, {range}) accepts the {databases} databases for the {roles} roles from the network without a password.',
    },
    pgDeadTuples: {
      title: 'Dead rows',
      why: 'Deleted or updated rows stay in the table until VACUUM runs: when they pile up, reads slow down and space is wasted. Autovacuum does not keep up: run a VACUUM, then tune autovacuum for the table.',
      finding: 'The {table} table holds {dead} dead rows ({percent}% of its rows).',
    },
    pgUnusedIndexes: {
      title: 'Indexes never read',
      why: 'An index that is never read slows down every write and takes up space. Statistics only count this server: make sure a standby or a rare job (month end) does not use it before dropping it.',
      finding: 'The {index} index on {table} ({size}) has never been read.',
      since: 'The {index} index on {table} ({size}) has not been read since {since}.',
    },
    pgStatStatements: {
      title: 'Query statistics (pg_stat_statements)',
      why: 'Without the pg_stat_statements extension, there is no way to know which queries cost the most. It ships with PostgreSQL and must be loaded when the server starts.',
      notCreated:
        'The pg_stat_statements extension is loaded by the server but not created in this database.',
      notLoaded:
        'The pg_stat_statements extension is not loaded: create it after adding the library and restarting the server.',
    },
    mssqlSettings: {
      title: 'Server options',
      why: 'A few options keep their installation value although they almost always need tuning: server memory without a cap, parallelism triggered by the smallest queries.',
      maxMemory:
        'Server memory (max server memory) has no cap: the system and other services can run short. Set it, leaving a few gigabytes to the system.',
      costThreshold:
        'The parallelism threshold (cost threshold for parallelism) is still 5: small queries are parallelized for nothing. 50 is a common starting point.',
      maxdop:
        'The degree of parallelism (max degree of parallelism) is 0: one query can take every processor. Set it from the number of cores per NUMA node.',
    },
    mssqlDatabaseOptions: {
      title: 'Database options',
      why: 'Some database options almost always hurt: auto shrink fragments files and causes stalls, auto close reopens the database on every connection, page verification without CHECKSUM lets corruption through, statistics not kept up to date skew plans.',
      autoShrink: 'The {database} database shrinks automatically (AUTO_SHRINK).',
      autoClose: 'The {database} database closes automatically (AUTO_CLOSE).',
      pageVerify: 'The {database} database verifies its pages with {value}, not CHECKSUM.',
      autoStats: 'The {database} database does not create or update its statistics automatically.',
    },
    mssqlBackups: {
      title: 'Backups',
      why: 'From the msdb history: a database never backed up, or whose last backup is old, is lost with its disk. In the FULL recovery model, the log must be backed up too: otherwise it grows without end and point-in-time restore is impossible.',
      requires: 'Reading the backup history of msdb requires a permission on msdb.dbo.backupset.',
      neverFull: 'The {database} database has never been backed up.',
      oldFull: 'The last backup of the {database} database is {days} days old.',
      neverLog:
        'The {database} database is in FULL recovery, but its log has never been backed up.',
      oldLog:
        'The {database} database is in FULL recovery and the last backup of its log is {hours} h old.',
    },
    mssqlFileGrowth: {
      title: 'Percentage file growth',
      why: 'A file that grows by a percentage grows more and more each time: growths become long and blocking, and the log is split into too many virtual log files. A fixed growth is better.',
      percent: 'The {file} file of the current database grows by {percent}% each time.',
    },
    mssqlSaLogin: {
      title: 'Active sa login',
      why: 'The sa login exists on every server: it is the first target of password attacks. Disable it (or rename it), after making sure another sysadmin login exists.',
      finding: 'The {login} login (sa) is enabled.',
    },
    mssqlUnusedIndexes: {
      title: 'Indexes never read',
      why: 'An index that is never read slows down every write and takes up space. Usage statistics start over when the server restarts: make sure a rare job (month end) does not use it before dropping it.',
      requires: 'Reading index usage requires the VIEW SERVER STATE permission.',
      finding:
        'The {index} index on {table} has not been read in {days} days, for {writes} writes.',
    },
    oraArchiveLog: {
      title: 'Log archiving',
      why: 'In NOARCHIVELOG mode, only a cold backup is possible and everything after the last backup is lost if a disk fails. The change requires stopping the database: no script proposed.',
      requires: 'Reading V$DATABASE requires a dictionary privilege (SELECT_CATALOG_ROLE…).',
      finding: 'The {database} database does not archive its log (NOARCHIVELOG).',
    },
    oraTablespaces: {
      title: 'Nearly full tablespaces',
      why: 'A full tablespace blocks inserts (ORA-01653). The rate accounts for files growing automatically up to their maximum size; the undo tablespace, full by nature, is not counted.',
      requires: 'Reading DBA_TABLESPACE_USAGE_METRICS requires a dictionary privilege.',
      finding: 'The {tablespace} tablespace is {percent}% full.',
    },
    oraResourceLimits: {
      title: 'Process and session limits',
      why: 'At the limit, new connections are refused (ORA-00020, ORA-00018). The peak is the one since the instance started; raising the parameter requires a restart.',
      requires: 'Reading V$RESOURCE_LIMIT requires a dictionary privilege.',
      pluggable:
        'Instance limits cannot be read from a pluggable database (PDB): connect to the root container.',
      finding: 'The {resource} resource reached {peak} for a limit of {limit}.',
    },
    oraDefaultPasswords: {
      title: 'Installation passwords',
      why: 'These open accounts kept the well-known password from the Oracle installation: anyone can connect to them.',
      requires: 'Reading DBA_USERS_WITH_DEFPWD requires a dictionary privilege.',
      finding: 'The {account} account is open with its installation password.',
    },
    oraUnusableIndexes: {
      title: 'Unusable indexes',
      why: 'An unusable index (after a table move or a direct-path load) makes the queries that depend on it fail (ORA-01502) or scan the whole table. Fix: rebuild it.',
      finding: 'The {index} index on {table} is unusable.',
      partition: 'Partition {partition} of the {index} index on {table} is unusable.',
    },
    oraFailedJobs: {
      title: 'Failed scheduler jobs',
      why: 'Scheduler jobs (DBMS_SCHEDULER) that failed in the last seven days, among those this account can see: backups, purges or computations that no longer happen.',
      finding: 'The {job} job failed {failures} times; last failure {hours} h ago.',
    },
    oraBackups: {
      title: 'RMAN backups',
      why: 'From the RMAN history: a database without a recent backup is lost with its disk. Backups made by other means (storage snapshots) are not listed there.',
      requires: 'Reading V$RMAN_BACKUP_JOB_DETAILS requires a dictionary privilege.',
      never: 'No successful full or incremental RMAN backup is known.',
      old: 'The last successful RMAN backup is {days} days old.',
    },
    fkWithoutIndex: {
      title: 'Foreign keys without an index',
      why: 'Without an index on its columns, every delete or key update in the parent table scans the whole child table, and may lock far more than needed (Oracle, SQL Server).',
      finding:
        'Key {key} of {table} ({columns}) to {parent} has no index starting with its columns.',
    },
    redundantIndex: {
      title: 'Redundant indexes',
      why: 'An index already covered by others slows every write and takes space without helping reads. Before dropping it, check that no query names it (optimizer hint); on SQL Server, also compare the included columns.',
      duplicate: 'Index {index} of {table} ({columns}) duplicates index {other}.',
      prefix:
        'Index {index} of {table} ({columns}) is the start of index {other}, which is enough.',
      primaryKey:
        'Index {index} of {table} only holds column {other}, already indexed by the primary key.',
    },
    noPrimaryKey: {
      title: 'Tables without a primary key',
      why: 'Without a primary key, a row cannot be identified reliably: editing in the grid, data comparison, replication and ORMs need one. Choosing the key is a design decision: no script is proposed.',
      finding: 'Table {table} has no primary key.',
      withUnique:
        'Table {table} has no primary key; unique index {index} ({columns}), on required columns, could serve as one.',
    },
  },
};
