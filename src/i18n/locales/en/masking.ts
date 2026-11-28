export const masking = {
  title: 'Data masking',
  enabled: 'Mask sensitive data',
  enabledDesc:
    'for a demo or a customer database: Datanuki masks the values before any display, copy, export or sending to the AI',
  forced: 'Masking enforced on this machine (DATANUKI_MASK=force): it cannot be turned off.',
  auto: 'Automatic detection',
  autoDesc:
    'columns whose name denotes personal or secret data (e-mail, phone, IBAN, password, birth, address, name…) or whose values have that shape',
  rules: 'Column rules',
  column: 'Column',
  columnPlaceholder: 'EMAIL, *_PHONE, CUSTOMER.NAME…',
  method: 'Masking',
  methods: {
    hide: 'Hide entirely (••••••)',
    partial: 'Keep the end (••••••1234)',
    hash: 'Stable token (#3fa91c02)',
  },
  addRule: 'Rule',
  removeRule: 'Remove the rule',
  note: 'Masked columns cannot be edited in the grid; a token is the same for the same value during the session (grouping and joins remain possible). An expression computed under another name is only recognized by the shape of its values, and a filter run by the database applies to the real values.',
  column_masked: 'Masked values (data masking of the connection)',
};
