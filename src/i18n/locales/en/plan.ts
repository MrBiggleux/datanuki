import type { Messages } from '../../index';

export const plan: Messages['plan'] = {
  empty: 'Run “Execution plan” ({keys}) on a query to see how the database executes it.',
  loading: 'Computing plan…',
  estimated: 'Estimated plan',
  actual: 'Actual plan',
  analyze: 'Actual plan',
  analyzeHelp: 'Runs the query (then rolls back its effects) to measure actual time and rows.',
  columns: {
    operation: 'Operation',
    object: 'Object',
    cost: 'Cost',
    rows: 'Est. rows',
    actualRows: 'Actual rows',
    time: 'Time',
    share: 'Share',
    buffers: 'Reads',
  },
  summary: {
    cost: 'Total cost',
    planning: 'Planning',
    execution: 'Execution',
    nodes: { one: '{count} operation', other: '{count} operations' },
    issues: { one: '{count} issue', other: '{count} issues' },
    noIssue: 'No issues',
    buffers: 'Reads',
  },
  warnings: {
    'full-scan': 'Full scan',
    hotspot: 'Hotspot',
    misestimate: 'Estimate ×{value}',
    spill: 'Spill to disk',
    'non-selective': 'Not selective ({value})',
  },
  advice: {
    'full-scan':
      '{object} is read in full. An index on the filtered or joined columns would avoid this scan.',
    hotspot: '{operation} accounts for {share} of the total: this is where performance is decided.',
    misestimate:
      'Actual rows are far from the estimate (×{value}): the statistics of {object} may need refreshing.',
    spill: '{operation} spills to disk: working memory is insufficient for this sort or hash.',
    'non-selective':
      'Query is not selective: relative cost {value}, above 1 Salesforce scans the whole {object}. Filter on an indexed field (Id, Name, OwnerId, CreatedDate, SystemModstamp, lookups, External ID or unique field) or narrow the range.',
  },
  loops: '× {count} executions',
  raw: 'Raw plan',
  copyRaw: 'Copy raw plan',
  details: 'Details',
  estimatedOnly:
    'Actual plan not available (database that does not provide it, statement that is not a query, or missing rights — Oracle: read access to V$SESSION and V$SQL_PLAN_STATISTICS_ALL): the plan shown is estimated.',
  chosen: 'Chosen',
  chosenHelp:
    'Plan chosen by the optimizer; the next ones are the other plans it considered, from cheapest to most expensive.',
  buffersHint:
    'Blocks read from memory (logical reads) by the operation and those below it; disk reads are in the tooltip.',
  buffersValue: '{hit} from memory, {read} from disk',
  compare: {
    button: 'Compare',
    hint: 'Compare this plan with a plan computed earlier in this worksheet',
    title: 'Plan comparison',
    close: 'Close the comparison',
    before: 'Before:',
    after: 'After:',
    otherSql: 'Different queries',
    verdict: { better: 'Faster', worse: 'Slower', same: 'Equivalent' },
    costOnly:
      'Without an actual plan on both sides, the comparison relies on the estimated cost, a hint only.',
    scansOnly:
      'With neither time nor cost known, the comparison relies on the operations: fewer or more full scans.',
    operations: 'Operations that change',
    noChange: 'The same operations, without notable difference.',
    status: { added: 'New', removed: 'Gone', changed: 'Changed', same: 'Same' },
    metrics: {
      execution: 'Time',
      cost: 'Cost',
      rows: 'Rows',
      hit: 'Memory reads',
      read: 'Disk reads',
      fullScans: 'Full scans',
      warnings: 'Warnings',
      nodes: 'Operations',
    },
  },
  indexes: {
    title: 'Suggested indexes:',
    database: 'Missing index reported by the database',
    filter: 'Inferred from the filter of a full scan: to check (selectivity, existing indexes)',
    open: 'Index script',
    openHint: 'Open the CREATE INDEX statements in a worksheet, to review before running them',
    sheetTitle: 'Suggested indexes',
    scriptNote:
      'Indexes suggested by the execution plan: check selectivity and existing indexes before creating them.',
  },
};
