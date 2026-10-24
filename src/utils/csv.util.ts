// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const generateCsv = <T>(data: T[]): string => {
  if (!data || data.length === 0) return '';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const flattenObject = (obj: any, prefix = ''): Record<string, any> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return Object.keys(obj || {}).reduce((acc: Record<string, any>, k: string) => {
      const pre = prefix.length ? prefix + '.' : '';
      if (
        typeof obj[k] === 'object' &&
        obj[k] !== null &&
        !Array.isArray(obj[k]) &&
        !(obj[k] instanceof Date)
      ) {
        Object.assign(acc, flattenObject(obj[k], pre + k));
      } else {
        acc[pre + k] = obj[k];
      }
      return acc;
    }, {});
  };

  const flattenedData = data.map((item) => flattenObject(item));
  const headers = Array.from(new Set(flattenedData.flatMap((item) => Object.keys(item))));

  const csvRows = [];
  csvRows.push(headers.join(','));

  for (const row of flattenedData) {
    const values = headers.map((header) => {
      const rawVal = row[header];
      let val: string;
      if (rawVal === null || rawVal === undefined) {
        val = '';
      } else if (rawVal instanceof Date) {
        val = rawVal.toISOString();
      } else if (typeof rawVal === 'object') {
        val = JSON.stringify(rawVal);
      } else {
        val = String(rawVal);
      }
      if (/^[=+\-@\t\r]/.test(val) && typeof rawVal === 'string') {
        val = `'${val}`;
      }
      val = val.replace(/"/g, '""');
      if (val.search(/("|,|\n)/g) >= 0) {
        val = `"${val}"`;
      }
      return val;
    });
    csvRows.push(values.join(','));
  }

  return csvRows.join('\n');
};
