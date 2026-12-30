/** Expression de licence (SPDX, ou l'ancien `MIT/Apache-2.0`) qui ne laisse que la GPL, la LGPL ou l'AGPL, ou inconnue. */
export function imposesCopyleft(license) {
  const strong = (name) =>
    /^(?:A|L)?GPL/i.test(name) || /^(?:inconnue|UNLICENSED|SEE )/i.test(name);
  // Une partie imposée (AND) suffit ; un choix (OR, /) laisse prendre l'autre.
  const [text] = [license.replace(/\s+WITH\s+\S+/gi, '').replaceAll('/', ' OR ')];
  const tokens = text.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const atom = () => {
    if (tokens[at] !== '(') return strong(tokens[at++] ?? 'inconnue');
    at++;
    const value = either();
    at++;
    return value;
  };
  const both = () => {
    let value = atom();
    while (/^AND$/i.test(tokens[at] ?? '')) {
      at++;
      value = atom() || value;
    }
    return value;
  };
  const either = () => {
    let value = both();
    while (/^OR$/i.test(tokens[at] ?? '')) {
      at++;
      value = both() && value;
    }
    return value;
  };
  return either();
}
