export const generateCsv = (data: any[]): string => {
  if (!data || data.length === 0) return '';

  const flattenObject = (obj: any, prefix = ''): Record<string, any> => {
    return Object.keys(obj || {}).reduce((acc: Record<string, any>, k: string) => {
      const pre = prefix.length ? prefix + '.' : '';
      if (typeof obj[k] === 'object' && obj[k] !== null && !Array.isArray(obj[k]) && !(obj[k] instanceof Date)) {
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
      let val = row[header];
      if (val === null || val === undefined) {
        return '';
      }
      if (val instanceof Date) {
        val = val.toISOString();
      } else if (typeof val === 'object') {
        val = JSON.stringify(val);
      } else {
        val = String(val);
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
