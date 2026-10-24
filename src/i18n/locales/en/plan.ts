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
  },
  summary: {
    cost: 'Total cost',
    planning: 'Planning',
    execution: 'Execution',
    nodes: { one: '{count} operation', other: '{count} operations' },
    issues: { one: '{count} issue', other: '{count} issues' },
    noIssue: 'No issues',
  },
  warnings: {
    'full-scan': 'Full scan',
    hotspot: 'Hotspot',
    misestimate: 'Estimate ×{value}',
    spill: 'Spill to disk',
  },
  advice: {
    'full-scan':
      '{object} is read in full. An index on the filtered or joined columns would avoid this scan.',
    hotspot: '{operation} accounts for {share} of the total: this is where performance is decided.',
    misestimate:
      'Actual rows are far from the estimate (×{value}): the statistics of {object} may need refreshing.',
    spill: '{operation} spills to disk: working memory is insufficient for this sort or hash.',
  },
  loops: '× {count} executions',
  raw: 'Raw plan',
  copyRaw: 'Copy raw plan',
  details: 'Details',
  oracleAnalyze: 'Oracle: actual plans are not supported yet, the plan shown is estimated.',
};
